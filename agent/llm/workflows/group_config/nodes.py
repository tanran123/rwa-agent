"""LangGraph nodes for the product-group configuration workflow."""

from __future__ import annotations

import json
from copy import deepcopy
from typing import Any, Callable

from langgraph.config import get_stream_writer

from agent.core.product_group.intent import classify_intent
from agent.core.product_group.proposal import merge_proposal
from agent.core.product_group.review import review_proposal
from agent.core.product_group.revision import digest_payload
from agent.llm.agents.capability import capability
from agent.llm.capabilities.jsonx import extract_json
from agent.llm.capabilities.product_group import answer_group_stream, assist_group_stream
from agent.llm.workflows.group_config.state import GroupConfigState


def _messages(payload: dict, text: str) -> list[dict]:
    messages = [dict(item) for item in (payload.get("messages") or []) if isinstance(item, dict)]
    if text and not any(item.get("role") == "user" and str(item.get("text") or "").strip() == text for item in messages):
        messages.append({"role": "user", "text": text})
    return messages


def _payload(state: GroupConfigState) -> dict:
    return state.get("payload") or {}


def _writer() -> Callable[[dict], None]:
    """节点内的自定义流写出器；非流式调用时是空操作。"""
    try:
        return get_stream_writer()
    except Exception:  # noqa: BLE001 - invoke() 里没有 runtime 配置
        return lambda _event: None


# 能力层事件直接转发给前端，顺序就是模型产出的顺序。
_FORWARDED = {"status", "token", "decision", "field", "mapping", "dictionary"}


def _forward(events, writer: Callable[[dict], None], on_token: Callable[[str], None] | None = None) -> dict:
    """把能力层的流式事件转给 LangGraph 自定义流，返回最终的 result 载荷。"""
    result: dict = {}
    for item in events:
        event = str(item.get("event") or "")
        data = item.get("data") if isinstance(item.get("data"), dict) else {}
        if event == "error":
            raise RuntimeError(str(data.get("error") or "分组智能配置失败"))
        if event == "result":
            result = data
            continue
        if event not in _FORWARDED:
            continue
        if event == "token" and on_token is not None:
            on_token(str(data.get("text") or ""))
            continue
        writer({"event": event, "data": data})
    return result


def _token_sink(writer: Callable[[dict], None]) -> Callable[[str], None]:
    """回答模式下逐段显示；模型若把正文包成 JSON 就先不显示，等最终结果。"""
    buffer: list[str] = []
    decided = False
    plain = True

    def write(text: str) -> None:
        nonlocal decided, plain
        if not text:
            return
        if decided:
            if plain:
                writer({"event": "token", "data": {"text": text}})
            return
        buffer.append(text)
        head = "".join(buffer).lstrip()
        if not head:
            return
        decided = True
        plain = not head.startswith("{")
        if plain:
            writer({"event": "token", "data": {"text": "".join(buffer)}})
            buffer.clear()

    return write


def _target_fields(payload: dict) -> list[dict]:
    return [item for item in (payload.get("targetFields") or []) if isinstance(item, dict)]


def _session_messages(previous: dict, payload: dict, text: str) -> list[dict]:
    current = previous.get("conversation") if isinstance(previous.get("conversation"), dict) else {}
    rows = []
    for item in (current.get("messages") or []) + (payload.get("messages") or []):
        if not isinstance(item, dict):
            continue
        role = str(item.get("role") or "").strip()
        value = str(item.get("text") or "").strip()
        if role not in ("user", "assistant") or not value:
            continue
        rows.append({
            "role": role,
            "text": value,
            "groupId": str(item.get("groupId") or ""),
            "groupLabel": str(item.get("groupLabel") or ""),
            "at": item.get("at") or 0,
        })
    if text:
        last_user = next((item for item in reversed(rows) if item["role"] == "user"), None)
        if not last_user or last_user["text"] != text:
            rows.append({"role": "user", "text": text, "groupId": "", "groupLabel": "", "at": 0})
    deduped = []
    seen = set()
    for item in reversed(rows):
        key = (item["role"], item["text"])
        if key in seen:
            continue
        seen.add(key)
        deduped.append(item)
    return list(reversed(deduped))[-8:]


def prepare(state: GroupConfigState) -> dict:
    payload = _payload(state)
    text = str(payload.get("text") or "").strip()
    if not text:
        for item in reversed(payload.get("messages") or []):
            if isinstance(item, dict) and item.get("role") == "user":
                text = str(item.get("text") or "").strip()
                break
    draft_digest = str(payload.get("draftDigest") or "").strip()
    if not draft_digest:
        draft_digest = digest_payload({
            "standardFields": payload.get("draftStandardFields") or [],
            "mappings": payload.get("draftMappings") or [],
            "selection": payload.get("selection") or payload.get("currentSelections") or [],
        })
    approval_status = str(payload.get("approvalStatus") or "")
    previous_session = state.get("session") if isinstance(state.get("session"), dict) else {}
    resume = bool(
        approval_status == "approved"
        and (state.get("requires_approval") or state.get("merged") or state.get("proposed"))
    )
    session_id = str(payload.get("sessionId") or state.get("session_id") or payload.get("threadId") or "")
    focus_targets = [
        str(item) for item in (
            payload.get("focusTargets")
            or payload.get("focusFields")
            or (previous_session.get("focus") or {}).get("lastTargets")
            or []
        ) if str(item)
    ]
    focus_targets = list(dict.fromkeys(focus_targets))[:12]
    intent_hint = str(payload.get("intentHint") or "").strip()
    summary = str(payload.get("sessionSummary") or (previous_session.get("conversation") or {}).get("summary") or "")
    constraints = []
    for item in (previous_session.get("constraints") or []) + (payload.get("constraints") or []):
        if item and item not in constraints:
            constraints.append(item)
    decision_summary = payload.get("decisionSummary") if isinstance(payload.get("decisionSummary"), dict) else (
        previous_session.get("decisionState") or {}
    )
    decision_counts = {}
    decision_items = []
    if isinstance(decision_summary, dict):
        raw_counts = decision_summary.get("counts") or decision_summary.get("decisionCounts") or {}
        decision_counts = raw_counts if isinstance(raw_counts, dict) else {}
        decision_items = decision_summary.get("items") if isinstance(decision_summary.get("items"), list) else []
    session = {
        "id": session_id,
        "scope": {
            "version": str(payload.get("version") or ""),
            "family": str(payload.get("family") or ""),
            "group_id": str((payload.get("group") or {}).get("id") or payload.get("groupId") or ""),
        },
        "conversation": {
            "messages": _session_messages(previous_session, payload, text),
            "summary": summary,
        },
        "constraints": constraints,
        "focus": {
            "lastIntent": intent_hint or (previous_session.get("focus") or {}).get("lastIntent") or "",
            "lastTargets": focus_targets,
            "lastField": focus_targets[0] if focus_targets else (previous_session.get("focus") or {}).get("lastField") or "",
        },
        "decisionState": {
            "draftDigest": draft_digest,
            "counts": decision_counts,
            "items": decision_items,
            "selection": list(payload.get("currentSelections") or [])[:80],
        },
        "execution": {
            "lastRunId": str(payload.get("runId") or ""),
            "lastStatus": "running",
            "lastProposalId": str(payload.get("proposalId") or ""),
        },
    }
    result = {
        "text": text,
        "thread_id": session_id,
        "session_id": session_id,
        "session": session,
        "resume": resume,
        "run_id": str(payload.get("runId") or ""),
        "proposal_id": str(payload.get("proposalId") or ""),
        "draft_digest": draft_digest,
        "base_draft_digest": str(payload.get("baseDraftDigest") or ""),
        "input_fingerprint": str(payload.get("inputFingerprint") or ""),
        "approval_status": approval_status,
        "status": "preparing",
    }
    if not resume:
        result.update({
            "intent": {},
            "plan": [],
            "tasks": [],
            "answer_text": "",
            "proposed": {},
            "merged": {},
            "selection": {},
            "diff": {},
            "conflicts": [],
            "review_findings": [],
            "requires_approval": False,
            "result": {},
            "error": "",
        })
    return result


def _model_intent(payload: dict, text: str) -> dict | None:
    try:
        raw = capability("cap-product-group-intent", "group-config-intent", timeout=60).ask({
            "text": text,
            "targetFields": _target_fields(payload),
            "currentProposal": payload.get("currentProposal") or {},
            "focusFields": payload.get("focusFields") or payload.get("focusTargets") or [],
            "messages": payload.get("messages") or [],
        })
        parsed = extract_json(raw)
        if not isinstance(parsed, dict):
            return None
        intent_type = str(parsed.get("type") or "").strip()
        if intent_type not in {"answer", "local_refine", "global_refine", "propose", "review", "composite"}:
            return None
        return {
            "type": intent_type,
            "confidence": float(parsed.get("confidence") or 0.6),
            "targets": [
                str(item) for item in (parsed.get("targets") or []) if str(item)
            ][:12],
            "tasks": parsed.get("tasks") if isinstance(parsed.get("tasks"), list) else [],
            "constraints": parsed.get("constraints") if isinstance(parsed.get("constraints"), list) else [],
            "reason": str(parsed.get("reason") or ""),
            "source": "model",
            "model": True,
        }
    except Exception:
        return None


def _hint_intent(payload: dict, text: str) -> dict | None:
    hint = str(payload.get("intentHint") or "").strip()
    if hint not in {"answer", "local_refine", "global_refine", "propose", "review"}:
        return None
    rule = classify_intent(text, _target_fields(payload))
    focus = [
        str(item) for item in (
            payload.get("focusTargets")
            or payload.get("focusFields")
            or rule.get("targets")
            or []
        ) if str(item)
    ]
    targets = list(dict.fromkeys(focus))[:12]
    constraints = list(rule.get("constraints") or [])
    for item in payload.get("constraints") or []:
        if item not in constraints:
            constraints.append(item)
    return {
        "type": hint,
        "confidence": 0.95,
        "targets": targets,
        "tasks": [{"type": hint, "targets": targets}],
        "constraints": constraints,
        "source": "hint",
    }


def _rule_intent(text: str, payload: dict) -> dict:
    intent = classify_intent(text, _target_fields(payload))
    if intent.get("type") != "auto":
        intent["source"] = "rule_fallback"
        return intent
    if payload.get("currentProposal"):
        return {
            "type": "local_refine",
            "confidence": 0.5,
            "targets": intent.get("targets") or [],
            "tasks": [{"type": "local_refine"}],
            "constraints": intent.get("constraints") or [],
            "source": "rule_fallback",
        }
    return {
        "type": "answer",
        "confidence": 0.5,
        "targets": [],
        "tasks": [{"type": "answer"}],
        "constraints": [],
        "source": "rule_fallback",
    }


def classify(state: GroupConfigState) -> dict:
    payload = _payload(state)
    text = state.get("text") or ""
    mode = str(payload.get("intentMode") or ("action" if payload.get("intentHint") else "model")).strip()
    if mode in {"model", "text"}:
        # 输入框自由文本先让模型判断意图；规则只作为模型异常时的兜底。
        _writer()({"event": "status", "data": {
            "stage": "intent_running",
            "message": "模型正在识别输入意图…",
            "total": len(_target_fields(payload)),
        }})
        intent = _model_intent(payload, text) or _rule_intent(text, payload)
    else:
        intent = _hint_intent(payload, text)
        if intent is None:
            intent = _rule_intent(text, payload)
    constraints = list(intent.get("constraints") or [])
    for item in payload.get("constraints") or []:
        if item not in constraints:
            constraints.append(item)
    return {"intent": intent, "constraints": constraints, "status": "intent_ready"}


def plan(state: GroupConfigState) -> dict:
    intent = state.get("intent") or {}
    tasks = [item for item in (intent.get("tasks") or []) if isinstance(item, dict)]
    if not tasks:
        if intent.get("type") == "composite":
            tasks = [{"type": "local_refine"}, {"type": "review", "scope": "group"}]
        else:
            tasks = [{"type": intent.get("type") or "answer"}]
    return {"plan": tasks, "tasks": tasks, "status": "planned"}


def answer(state: GroupConfigState) -> dict:
    payload = _payload(state)
    writer = _writer()
    result = _forward(
        answer_group_stream({**payload, "action": "answer", "messages": _messages(payload, state.get("text") or "")}),
        writer,
        on_token=_token_sink(writer),
    )
    return {"answer_text": str(result.get("message") or ""), "status": "answered"}


def _refine_focus(state: GroupConfigState, action: str, previous: dict) -> list[str]:
    """局部调整只重生成点名的字段；没有可对齐的旧提案时退回整组。"""
    if action != "refine" or not previous.get("decisions"):
        return []
    intent = state.get("intent") or {}
    intent_type = str(intent.get("type") or "")
    tasks = [item for item in (intent.get("tasks") or []) if isinstance(item, dict)]
    task_types = {str(item.get("type") or "") for item in tasks}
    if intent_type == "global_refine" or "global_refine" in task_types:
        return []
    if intent_type != "local_refine" and "local_refine" not in task_types:
        return []
    targets = [str(item) for item in (intent.get("targets") or []) if str(item)]
    if not targets:
        for task in tasks:
            if str(task.get("type") or "") == "local_refine":
                targets.extend(str(item) for item in (task.get("targets") or []) if str(item))
    return list(dict.fromkeys(targets))


def _merge_strings(previous: dict, proposed: dict, key: str) -> list[str]:
    values: list[str] = []
    seen: set[str] = set()
    for item in (previous.get(key) or []) + (proposed.get(key) or []):
        text = str(item or "").strip()
        if text and text not in seen:
            seen.add(text)
            values.append(text)
    return values


def _merge_partial_result(previous: dict, proposed: dict, focus: set[str]) -> dict:
    """把只覆盖点名目标的模型结果合并回旧提案，未点名的字段保持原样。"""
    merged = deepcopy(proposed)
    previous_decisions = [
        dict(item) for item in (previous.get("decisions") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "")
    ]
    proposed_decisions = {
        str(item.get("targetField")): dict(item)
        for item in (proposed.get("decisions") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "") in focus
    }
    decisions: list[dict] = []
    seen_targets: set[str] = set()
    for item in previous_decisions:
        target = str(item.get("targetField"))
        decisions.append(proposed_decisions.get(target, item))
        seen_targets.add(target)
    for target, item in proposed_decisions.items():
        if target not in seen_targets:
            decisions.append(item)
            seen_targets.add(target)
    merged["decisions"] = decisions

    referenced_fields: set[str] = set()
    referenced_dicts: set[str] = set()
    for item in decisions:
        field = item.get("standardField")
        if isinstance(field, dict) and str(field.get("name") or ""):
            referenced_fields.add(str(field.get("name")))
        dictionary = item.get("dictionary")
        if isinstance(dictionary, dict) and str(dictionary.get("dict_code") or ""):
            referenced_dicts.add(str(dictionary.get("dict_code")))

    proposed_fields = [dict(item) for item in (proposed.get("standardFields") or []) if isinstance(item, dict)]
    proposed_field_names = {str(item.get("name") or "") for item in proposed_fields if str(item.get("name") or "")}
    fields: list[dict] = []
    seen_fields: set[str] = set()
    for item in (previous.get("standardFields") or []) + proposed_fields:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "")
        if not name or name in seen_fields:
            continue
        if name not in referenced_fields and name not in proposed_field_names:
            continue
        seen_fields.add(name)
        fields.append(dict(item))
    merged["standardFields"] = fields

    previous_mappings = [dict(item) for item in (previous.get("mappings") or []) if isinstance(item, dict)]
    mappings = [item for item in previous_mappings if str(item.get("targetField") or "") not in focus]
    seen_mapping_targets = {str(item.get("targetField") or "") for item in mappings}
    for item in (proposed.get("mappings") or []):
        if not isinstance(item, dict):
            continue
        target = str(item.get("targetField") or "")
        if not target or target in seen_mapping_targets or target not in focus:
            continue
        seen_mapping_targets.add(target)
        mappings.append(dict(item))
    merged["mappings"] = mappings

    proposed_dicts = [dict(item) for item in (proposed.get("newDictionaries") or []) if isinstance(item, dict)]
    proposed_dict_codes = {str(item.get("dict_code") or "") for item in proposed_dicts if str(item.get("dict_code") or "")}
    dictionaries: list[dict] = []
    seen_dicts: set[str] = set()
    for item in (previous.get("newDictionaries") or []) + proposed_dicts:
        if not isinstance(item, dict):
            continue
        code = str(item.get("dict_code") or "")
        if not code or code in seen_dicts:
            continue
        if code not in referenced_dicts and code not in proposed_dict_codes:
            continue
        seen_dicts.add(code)
        dictionaries.append(dict(item))
    merged["newDictionaries"] = dictionaries

    merged["missing"] = [
        item for item in (previous.get("missing") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "") not in focus
    ] + [dict(item) for item in (proposed.get("missing") or []) if isinstance(item, dict)]
    merged["fieldNotes"] = [
        item for item in (previous.get("fieldNotes") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "") not in focus
    ] + [dict(item) for item in (proposed.get("fieldNotes") or []) if isinstance(item, dict)]
    merged["suggestions"] = _merge_strings(previous, proposed, "suggestions")
    merged["warnings"] = _merge_strings(previous, proposed, "warnings")
    if not merged.get("groupPurpose"):
        merged["groupPurpose"] = previous.get("groupPurpose") or ""
    proposed_groups = [dict(item) for item in (proposed.get("newStandardGroups") or []) if isinstance(item, dict)]
    groups: list[dict] = []
    seen_groups: set[str] = set()
    for item in (previous.get("newStandardGroups") or []) + proposed_groups:
        if not isinstance(item, dict):
            continue
        group_id = str(item.get("group_id") or item.get("id") or "")
        if not group_id or group_id in seen_groups:
            continue
        seen_groups.add(group_id)
        groups.append(dict(item))
    merged["newStandardGroups"] = groups
    return merged


def _focus_proposal(proposal: dict, focus: set[str]) -> dict:
    if not isinstance(proposal, dict):
        return {}
    decisions = [
        dict(item) for item in (proposal.get("decisions") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "") in focus
    ]
    field_names: set[str] = set()
    dict_codes: set[str] = set()
    for item in decisions:
        standard = item.get("standardField")
        if isinstance(standard, dict) and str(standard.get("name") or ""):
            field_names.add(str(standard.get("name")))
            if str(standard.get("dictionary") or ""):
                dict_codes.add(str(standard.get("dictionary")))
        dictionary = item.get("dictionary")
        if isinstance(dictionary, dict) and str(dictionary.get("dict_code") or ""):
            dict_codes.add(str(dictionary.get("dict_code")))
    fields = [
        dict(item) for item in (proposal.get("standardFields") or [])
        if isinstance(item, dict) and str(item.get("name") or "") in field_names
    ]
    for item in fields:
        if str(item.get("dictionary") or ""):
            dict_codes.add(str(item.get("dictionary")))
    mappings = [
        dict(item) for item in (proposal.get("mappings") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "") in focus
    ]
    dictionaries = [
        dict(item) for item in (proposal.get("newDictionaries") or [])
        if isinstance(item, dict) and str(item.get("dict_code") or "") in dict_codes
    ]
    return {
        "id": proposal.get("id") or "",
        "summary": proposal.get("summary") or "",
        "groupPurpose": proposal.get("groupPurpose") or "",
        "decisions": decisions,
        "standardFields": fields,
        "mappings": mappings,
        "newDictionaries": dictionaries,
        "newStandardGroups": proposal.get("newStandardGroups") or [],
        "missing": [
            dict(item) for item in (proposal.get("missing") or [])
            if isinstance(item, dict) and str(item.get("targetField") or "") in focus
        ],
        "fieldNotes": [
            dict(item) for item in (proposal.get("fieldNotes") or [])
            if isinstance(item, dict) and str(item.get("targetField") or "") in focus
        ],
        "suggestions": [],
        "warnings": [],
    }


def _focus_model_payload(payload: dict, focus: set[str], mappable: list[dict], previous: dict, text: str) -> dict:
    """局部调整只把点名字段相关的上下文交给模型，减少首包等待。"""
    slim_previous = _focus_proposal(previous, focus)
    dict_codes: set[str] = set()
    for field in mappable:
        profile = field.get("profile") if isinstance(field.get("profile"), dict) else {}
        dictionary = profile.get("dictionary") if isinstance(profile.get("dictionary"), dict) else None
        if dictionary and str(dictionary.get("dict_code") or ""):
            dict_codes.add(str(dictionary.get("dict_code")))
    for item in slim_previous.get("decisions") or []:
        dictionary = item.get("dictionary")
        if isinstance(dictionary, dict) and str(dictionary.get("dict_code") or ""):
            dict_codes.add(str(dictionary.get("dict_code")))
    for item in slim_previous.get("standardFields") or []:
        if str(item.get("dictionary") or ""):
            dict_codes.add(str(item.get("dictionary")))
    for item in slim_previous.get("newDictionaries") or []:
        if str(item.get("dict_code") or ""):
            dict_codes.add(str(item.get("dict_code")))

    text = str(text or "")
    candidate_names: set[str] = set()
    for field in mappable:
        profile = field.get("profile") if isinstance(field.get("profile"), dict) else {}
        for candidate in profile.get("candidates") or []:
            if isinstance(candidate, dict) and candidate.get("name"):
                candidate_names.add(str(candidate.get("name")))
    existing_fields = []
    for item in payload.get("existingStandardFields") or []:
        if not isinstance(item, dict):
            continue
        name = str(item.get("name") or "")
        label = str(item.get("label") or "")
        if name in text or (label and label in text) or name in candidate_names or name in {
            str(field.get("name") or "") for field in slim_previous.get("standardFields") or []
        }:
            existing_fields.append(dict(item))
    existing_mappings = [
        dict(item) for item in (payload.get("existingMappings") or [])
        if isinstance(item, dict) and str(item.get("targetField") or "") in focus
    ]
    dictionaries = [
        dict(item) for item in (payload.get("dictionaries") or [])
        if isinstance(item, dict) and str(item.get("dict_code") or "") in dict_codes
    ]
    payload_messages = [dict(item) for item in (payload.get("messages") or []) if isinstance(item, dict)][-4:]
    model_payload = {
        **payload,
        "targetFields": mappable,
        "group": {**(payload.get("group") or {}), "targetFields": mappable},
        "messages": _messages({**payload, "messages": payload_messages}, text),
        "previousProposal": slim_previous,
        "currentProposal": slim_previous,
        "currentSelections": [
            str(item) for item in (payload.get("currentSelections") or [])
            if str(item) in focus
        ],
        "existingStandardFields": existing_fields,
        "existingMappings": existing_mappings,
        "dictionaries": dictionaries,
        "knownTargetFields": [
            str(item) for item in (payload.get("knownTargetFields") or [])
            if str(item) in focus
        ],
        "focusTargets": list(focus),
    }
    for key in ("draftStandardFields", "draftMappings", "draftDirty"):
        model_payload.pop(key, None)
    return model_payload


def _assist(state: GroupConfigState, action: str) -> dict:
    payload = _payload(state)
    mappable = [item for item in _target_fields(payload) if not item.get("systemCalc")]
    previous = payload.get("currentProposal") or payload.get("previousProposal") or {}
    focus = _refine_focus(state, action, previous)
    focus_set = set(focus)
    intent = state.get("intent") or {}
    if (
        action == "refine"
        and previous.get("decisions")
        and str(intent.get("type") or "") == "local_refine"
        and not focus
    ):
        result = deepcopy(previous)
        result["message"] = "没有识别到要调整的字段，请说明字段编码或中文名后再试。"
        return result
    if focus:
        focused = [item for item in mappable if str(item.get("name") or "") in focus_set]
        if focused:
            mappable = focused
        else:
            result = deepcopy(previous)
            result["message"] = "点名的字段都是系统计算字段或不在本组，没有需要重新生成的决策。"
            return result
    if focus:
        model_payload = _focus_model_payload(payload, focus_set, mappable, previous, state.get("text") or "")
        model_payload["action"] = action
    else:
        model_payload = {
            **payload,
            "action": action,
            "targetFields": mappable,
            "group": {**(payload.get("group") or {}), "targetFields": mappable},
            "messages": _messages(payload, state.get("text") or ""),
            "focusTargets": [],
        }
    result = _forward(assist_group_stream(model_payload), _writer())
    if not result:
        raise RuntimeError("模型没有返回分组建议")
    if focus:
        result["decisions"] = [
            item for item in (result.get("decisions") or [])
            if isinstance(item, dict) and str(item.get("targetField") or "") in focus_set
        ]
        result = _merge_partial_result(previous, result, focus_set)
    return result


def propose(state: GroupConfigState) -> dict:
    return {"proposed": _assist(state, "propose"), "status": "proposed"}


def refine(state: GroupConfigState) -> dict:
    return {"proposed": _assist(state, "refine"), "status": "refined"}


def composite(state: GroupConfigState) -> dict:
    tasks = state.get("tasks") or []
    types = {str(item.get("type") or "") for item in tasks}
    if "propose" in types:
        return propose(state)
    if "refine" in types or "local_refine" in types or "global_refine" in types:
        return refine(state)
    return {"status": "composite_ready"}


def merge(state: GroupConfigState) -> dict:
    payload = _payload(state)
    proposed = state.get("proposed") or {}
    previous = payload.get("currentProposal") or payload.get("previousProposal") or {}
    selection = payload.get("selection")
    if selection is None:
        selection = payload.get("currentSelections")
    merged = merge_proposal(
        previous,
        proposed,
        selection=selection,
        constraints=state.get("constraints") or [],
        edits=payload.get("edits") or [],
        approved=state.get("approval_status") == "approved",
    )
    return {
        "merged": merged.get("proposal") or proposed,
        "selection": merged.get("selection") or {},
        "diff": merged.get("diff") or {},
        "conflicts": merged.get("conflicts") or [],
        "requires_approval": bool(merged.get("requiresApproval")),
        "status": "merged",
    }


def review(state: GroupConfigState) -> dict:
    payload = _payload(state)
    proposal = state.get("merged") or state.get("proposed") or payload.get("currentProposal") or {}
    findings = review_proposal(
        proposal,
        payload,
        constraints=state.get("constraints") or [],
        draft_digest=state.get("draft_digest") or "",
        expected_digest=str(payload.get("baseDraftDigest") or ""),
    )
    return {"review_findings": findings, "status": "reviewed"}


def finalize(state: GroupConfigState) -> dict:
    payload = _payload(state)
    intent = state.get("intent") or {}
    merged = state.get("merged") or {}
    proposal = merged or state.get("proposed") or payload.get("currentProposal") or {}
    is_answer = intent.get("type") == "answer"
    findings = state.get("review_findings") or []
    validation_by_target: dict[str, dict] = {}
    for finding in findings:
        if not isinstance(finding, dict):
            continue
        target = str(finding.get("targetField") or "")
        if not target:
            continue
        entry = validation_by_target.setdefault(target, {"level": "ok", "messages": [], "codes": []})
        if finding.get("severity") == "error":
            entry["level"] = "blocked"
        elif entry["level"] != "blocked":
            entry["level"] = "warning"
        entry["messages"].append(str(finding.get("message") or ""))
        entry["codes"].append(str(finding.get("code") or ""))
    if not is_answer and isinstance(proposal, dict):
        for decision in proposal.get("decisions") or []:
            if isinstance(decision, dict):
                target = str(decision.get("targetField") or "")
                decision["validation"] = validation_by_target.get(target) or {"level": "ok", "messages": [], "codes": []}
        proposal["validationSummary"] = {
            "blocked": sum(1 for item in validation_by_target.values() if item.get("level") == "blocked"),
            "warnings": sum(1 for item in validation_by_target.values() if item.get("level") == "warning"),
            "findings": len(findings),
        }
    result = {
        "threadId": state.get("thread_id") or "",
        "runId": state.get("run_id") or "",
        "proposalId": state.get("proposal_id") or "",
        "baseDraftDigest": state.get("base_draft_digest") or "",
        "inputFingerprint": state.get("input_fingerprint") or "",
        "intent": intent.get("type") or "answer",
        "confidence": intent.get("confidence") or 0,
        "plan": state.get("plan") or [],
        "message": state.get("answer_text") or proposal.get("message") or "",
        "proposal": None if is_answer else proposal,
        "selection": None if is_answer else state.get("selection") or {},
        "diff": {} if is_answer else state.get("diff") or {},
        "reviewFindings": state.get("review_findings") or [],
        "validationSummary": (proposal.get("validationSummary") if isinstance(proposal, dict) else {}) or {},
        "conflicts": state.get("conflicts") or [],
        "requiresApproval": bool(state.get("requires_approval")),
        "changeSummary": {
            "decisions": len(((state.get("selection") or {}).get("decisions")) or []),
            "mappings": len(((state.get("selection") or {}).get("mappings")) or []),
            "fields": len(((state.get("selection") or {}).get("fields")) or []),
        },
        "status": "awaiting_approval" if state.get("requires_approval") else "completed",
    }
    if not str(result["message"] or "").strip() and result["intent"] == "review":
        count = len(result["reviewFindings"]) + len(result["conflicts"])
        if count:
            result["message"] = f"已完成本组配置检查，共发现 {count} 项问题，详见结果里的待处理事项。"
        else:
            result["message"] = "已完成本组配置检查，未发现需要处理的问题。"
    session = deepcopy(state.get("session") or {})
    conversation = session.setdefault("conversation", {})
    messages = [dict(item) for item in (conversation.get("messages") or []) if isinstance(item, dict)]
    reply = str(result["message"] or "").strip()
    if reply:
        messages.append({
            "role": "assistant",
            "text": reply[:4000],
            "groupId": ((session.get("scope") or {}).get("group_id") or ""),
            "groupLabel": "",
            "at": 0,
        })
    conversation["messages"] = messages[-8:]
    session["focus"] = {
        "lastIntent": result["intent"],
        "lastTargets": [str(item) for item in (intent.get("targets") or []) if str(item)][:12],
        "lastField": (
            [str(item) for item in (intent.get("targets") or []) if str(item)][:1] or [""]
        )[0],
    }
    if not is_answer:
        counts = {"reuse": 0, "create": 0, "default": 0, "system": 0, "skip": 0, "missing": 0}
        for item in (proposal.get("decisions") or []):
            if isinstance(item, dict) and item.get("decisionType") in counts:
                counts[item["decisionType"]] += 1
        session["decisionState"] = {
            "draftDigest": state.get("draft_digest") or "",
            "counts": counts,
            "selection": ((state.get("selection") or {}).get("decisions") or [])[:80],
        }
    session["execution"] = {
        "lastRunId": result["runId"],
        "lastStatus": result["status"],
        "lastProposalId": result["proposalId"],
    }
    return {"status": result["status"], "result": result, "session": session}

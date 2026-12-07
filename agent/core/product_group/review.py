"""Deterministic review of a product-group proposal.

Review never mutates the proposal. It returns findings that may later become a
Refine task after user confirmation.
"""

from __future__ import annotations

import hashlib
import json
from typing import Any

from agent.core.product_group.revision import same_digest


def _text(value: Any) -> str:
    return str(value or "").strip()


def _list(value: Any) -> list:
    return value if isinstance(value, list) else []


def _fingerprint(code: str, target: str, message: str, severity: str) -> str:
    raw = json.dumps([code, target, message, severity], ensure_ascii=False, sort_keys=True)
    return "review:" + hashlib.sha1(raw.encode("utf-8")).hexdigest()[:16]


def _finding(
    code: str,
    target: str,
    message: str,
    suggested: str = "",
    severity: str = "warning",
    category: str = "config_error",
    evidence: list | None = None,
) -> dict:
    return {
        "id": code + ":" + (target or "group"),
        "code": code,
        "severity": severity,
        "targetField": target,
        "message": message,
        "suggestedAction": suggested,
        "actionType": "refine",
        "category": category,
        "source": "review",
        "evidence": evidence or [],
        "fingerprint": _fingerprint(code, target, message, severity),
    }


def _profile_of(field: dict) -> dict:
    profile = field.get("profile") if isinstance(field.get("profile"), dict) else {}
    return profile or field


def _type_compatible(target_type: str, source_type: str) -> bool:
    target = _text(target_type) or "string"
    source = _text(source_type) or "string"
    if target == source:
        return True
    if target == "string":
        return True
    if target in ("enum", "list") and source in ("enum", "list", "string"):
        return True
    return False


def _standard_checks(
    decision: dict,
    target: dict,
    standards_by_code: dict,
    mapping_type: str,
) -> list[dict]:
    findings: list[dict] = []
    target_name = _text(decision.get("targetField"))
    profile = _profile_of(target)
    target_code = _text(profile.get("standardCode") or target.get("standardCode"))
    raw_standard = decision.get("standardField")
    standard: dict = raw_standard if isinstance(raw_standard, dict) else {}
    chosen_code = _text(standard.get("standardCode") or standard.get("standard_code"))
    target_standard = standards_by_code.get(target_code) if target_code else None
    chosen_standard = standards_by_code.get(chosen_code) if chosen_code else None

    if target_code and not target_standard:
        findings.append(_finding(
            "STANDARD_MISSING", target_name,
            "目标字段绑定的数据标准不存在：" + target_code,
            "修正数据标准编码或重新绑定",
            "error", "standard_mismatch",
            [{"label": "目标字段", "value": target_name}, {"label": "数据标准", "value": target_code}],
        ))
    if chosen_code and not chosen_standard:
        findings.append(_finding(
            "STANDARD_FIELD_UNBOUND", target_name,
            "所选标准字段引用的数据标准不存在：" + chosen_code,
            "修正标准字段的数据标准绑定",
            "warning", "standard_mismatch",
            [{"label": "标准字段", "value": _text(standard.get("name"))}, {"label": "数据标准", "value": chosen_code}],
        ))

    if decision.get("decisionType") in ("reuse", "create") and standard:
        source_type = _text(standard.get("type"))
        target_type = _text(profile.get("type") or target.get("type"))
        if mapping_type == "direct" and not _type_compatible(target_type, source_type):
            findings.append(_finding(
                "MAPPING_TYPE_INCOMPATIBLE", target_name,
                "直接映射的源字段类型 " + (source_type or "unknown") + " 与目标字段类型 " + (target_type or "unknown") + " 不兼容",
                "改为条件或计算映射，或选择类型兼容的标准字段",
                "error", "standard_mismatch",
                [{"label": "目标类型", "value": target_type}, {"label": "源类型", "value": source_type}, {"label": "映射方式", "value": mapping_type}],
            ))

    if target_standard and chosen_standard:
        target_value_type = _text(target_standard.get("value_type"))
        chosen_value_type = _text(chosen_standard.get("value_type"))
        if target_value_type and chosen_value_type and target_value_type != chosen_value_type:
            severity = "error" if mapping_type == "direct" and not _type_compatible(target_value_type, chosen_value_type) else "warning"
            findings.append(_finding(
                "STANDARD_TYPE_INCOMPATIBLE", target_name,
                "目标数据标准值类型 " + target_value_type + " 与所选标准值类型 " + chosen_value_type + " 不一致",
                "改用类型兼容的标准字段，或配置转换步骤",
                severity, "standard_mismatch",
                [{"label": "目标标准", "value": target_code}, {"label": "标准值类型", "value": target_value_type},
                 {"label": "源标准值类型", "value": chosen_value_type}, {"label": "映射方式", "value": mapping_type}],
            ))
        target_domain = target_standard.get("domain") if isinstance(target_standard.get("domain"), dict) else {}
        chosen_domain = chosen_standard.get("domain") if isinstance(chosen_standard.get("domain"), dict) else {}
        target_dictionary = _text(target_domain.get("dictionary"))
        chosen_dictionary = _text(chosen_domain.get("dictionary"))
        if target_dictionary and chosen_dictionary and target_dictionary != chosen_dictionary:
            findings.append(_finding(
                "STANDARD_DOMAIN_MISMATCH", target_name,
                "目标标准字段与所选标准字段引用的码值字典不同：" + target_dictionary + " / " + chosen_dictionary,
                "核对码值映射或选择同一字典的标准字段",
                "warning", "standard_mismatch",
                [{"label": "目标字典", "value": target_dictionary}, {"label": "源字典", "value": chosen_dictionary}],
            ))

    candidates = profile.get("candidates") if isinstance(profile.get("candidates"), list) else []
    if decision.get("decisionType") == "create" and candidates:
        top = candidates[0] if isinstance(candidates[0], dict) else {}
        if _text(top.get("name")) and top.get("compatible") is not False:
            findings.append(_finding(
                "REUSE_CANDIDATE_EXISTS", target_name,
                "存在可复用的候选标准字段 " + _text(top.get("name")) + "（" + str(top.get("score") or 0) + " 分），当前建议新建",
                "说明不复用候选的原因，或改为复用",
                "warning", "optimization",
                [{"label": "候选字段", "value": _text(top.get("name"))},
                 {"label": "候选类型", "value": _text(top.get("type"))},
                 {"label": "匹配依据", "value": _text(top.get("matchedBy"))}],
            ))
    return findings


def review_proposal(
    proposal: dict,
    context: dict,
    constraints: list | None = None,
    draft_digest: str = "",
    expected_digest: str = "",
) -> list[dict]:
    findings: list[dict] = []
    target_map = {
        _text(item.get("name")): item
        for item in _list(context.get("targetFields"))
        if isinstance(item, dict) and _text(item.get("name"))
    }
    decisions = [item for item in _list(proposal.get("decisions")) if isinstance(item, dict)]
    decision_targets = {_text(item.get("targetField")) for item in decisions}
    constraint_types = {
        _text(item.get("type")) if isinstance(item, dict) else _text(item)
        for item in (constraints or [])
    }
    dictionaries = {
        _text(item.get("dict_code")): item
        for item in _list(context.get("dictionaries"))
        if isinstance(item, dict) and _text(item.get("dict_code"))
    }
    for item in _list(proposal.get("newDictionaries")):
        if isinstance(item, dict) and _text(item.get("dict_code")):
            dictionaries[_text(item.get("dict_code"))] = item
    standards_by_code = {}
    for item in _list(context.get("dataStandards")):
        if not isinstance(item, dict):
            continue
        code = _text(item.get("standard_code") or item.get("standardCode"))
        if code:
            standards_by_code[code] = item

    mapping_targets = []
    for decision in decisions:
        target = _text(decision.get("targetField"))
        target_def = target_map.get(target, {})
        decision_type = _text(decision.get("decisionType"))
        mapping = decision.get("mapping") if isinstance(decision.get("mapping"), dict) else {}
        if target and target not in target_map:
            findings.append(_finding("TARGET_NOT_IN_SCOPE", target, "目标字段不在当前暴露类型范围", "移除该字段决策", "error"))
        if target_def.get("systemCalc") and mapping:
            findings.append(_finding("CALC_MAPPING", target, "系统计算字段不应建立产品映射", "删除该映射", "error"))
        if decision_type == "create" and "NO_NEW_FIELDS" in constraint_types:
            findings.append(_finding("USER_CONSTRAINT", target, "用户约束为不新建标准字段", "改为复用或跳过", "error"))
        if mapping:
            mapping_targets.append(target)
            if _text(mapping.get("mappingType")) == "constant" and not _text(mapping.get("defaultValue")):
                findings.append(_finding("CONSTANT_EMPTY", target, "常量映射缺少默认值", "补充 defaultValue", "error"))
            raw_dictionary = mapping.get("dictionary") or decision.get("dictionary")
            # 决策里的 dictionary 可能是完整字典对象（模型内嵌新字典），
            # 这里只取 dict_code，不能把整个对象转成字符串去和字典编码比较。
            if isinstance(raw_dictionary, dict):
                dictionary = _text(raw_dictionary.get("dict_code") or raw_dictionary.get("code"))
            else:
                dictionary = _text(raw_dictionary)
            if dictionary and dictionary not in dictionaries:
                findings.append(_finding("DICTIONARY_MISSING", target, "引用的字典不存在：" + dictionary, "补充字典或移除引用", "error"))
        if decision_type == "missing":
            findings.append(_finding("DECISION_MISSING", target, "字段仍未确定处理方式", "人工确认或重新生成", "warning", "business_reasonableness"))
        mapping_type = _text(mapping.get("mappingType")) if mapping else ""
        for finding in _standard_checks(decision, target_def, standards_by_code, mapping_type):
            if not any(item.get("code") == finding["code"] and item.get("targetField") == finding["targetField"] for item in findings):
                findings.append(finding)
    duplicates = sorted({target for target in mapping_targets if mapping_targets.count(target) > 1})
    for target in duplicates:
        findings.append(_finding("DUPLICATE_MAPPING", target, "同一目标字段出现多条映射", "只保留一条映射", "error"))
    for target, fixed in target_map.items():
        if fixed.get("required") and target not in decision_targets:
            findings.append(_finding("REQUIRED_UNMAPPED", target, "必填监管字段没有决策", "补充字段决策", "error"))
    if draft_digest and expected_digest and not same_digest(draft_digest, expected_digest):
        findings.append(_finding("DRAFT_STALE", "", "草稿在 Agent 执行期间已变化，当前结果不能直接应用", "重新加载草稿后重试", "error"))
    return findings

/** Product-group Agent workflow: build context, proxy Flask SSE, persist run/proposal. */
import http from "node:http";
import { query } from "./db.js";
import { buildProductAssistContext } from "./productAssist.js";
import { createSSEFrameParser } from "./sse.js";
import {
  createOrGetSession, getSession, readSession, recordRunResult, recordRunStart,
  sessionOwnerMatches, sessionScopeMatches, beginRun, endRun
} from "./productGroupSession.js";

// 上游是模型工作流，单步可能要几分钟；只按空闲时间兜底，不按总时长截断。
// 上游 SSE 空闲超时：模型长时间没有吐出状态/决策/token 时结束请求并释放会话锁。
const UPSTREAM_IDLE_MS = 75 * 1000;

function stamp() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function uid(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

function jsonText(value) {
  try { return JSON.stringify(value == null ? null : value); } catch { return "null"; }
}

function groupContextFor(context, body, action) {
  const plan = context.groupPlan || [];
  const group = plan.find((item) => item.id === String(body.groupId || ""));
  if (!group) throw Object.assign(new Error("没有这个监管字段分组"), { status: 404 });
  // 工作流内部自己决定是否需要系统计算字段：Answer/Review 需要全部字段，
  // Propose/Refine 在节点里再排除 systemCalc。
  const targetFields = group.fields || [];
  return {
    action,
    mode: "group_flow",
    product: context.product,
    exposureClasses: context.exposureClasses,
    group: {
      id: group.id,
      label: group.label,
      description: group.description,
      standardGroup: group.standardGroup,
      suggestedStandardGroup: group.suggestedStandardGroup,
      targetFields
    },
    targetFields,
    existingStandardFields: context.existingStandardFields,
    existingMappings: context.existingMappings,
    dictionaries: context.dictionaries,
    dataStandards: context.dataStandards || [],
    dataStandardIndex: context.dataStandardIndex || [],
    contextVersion: context.contextVersion || {},
    issues: Array.isArray(body.issues) ? body.issues.slice(0, 50) : [],
    messages: Array.isArray(body.messages) ? body.messages.slice(-20) : [],
    currentProposal: body.currentProposal || null,
    previousProposal: body.previousProposal || null,
    currentSelections: Array.isArray(body.currentSelections) ? body.currentSelections : [],
    selection: body.selection || null,
    constraints: Array.isArray(body.constraints) ? body.constraints : [],
    edits: Array.isArray(body.edits) ? body.edits : [],
    standardFieldGroups: context.standardFieldGroups,
    knownTargetFields: context.knownTargetFields,
    text: String(body.text || "").trim(),
    threadId: String(body.threadId || ""),
    runId: String(body.runId || ""),
    proposalId: String(body.proposalId || ""),
    draftDigest: String(body.draftDigest || ""),
    baseDraftDigest: String(body.baseDraftDigest || ""),
    inputFingerprint: String(body.inputFingerprint || ""),
    batchTaskId: String(body.batchTaskId || ""),
    groupTaskId: String(body.groupTaskId || ""),
    approvalStatus: String(body.approvalStatus || ""),
    draftStandardFields: Array.isArray(body.draftStandardFields) ? body.draftStandardFields : [],
    draftMappings: Array.isArray(body.draftMappings) ? body.draftMappings : []
  };
}

async function persistRun(row) {
  try {
    await query(
      `INSERT INTO product_group_run
        (id, session_id, thread_id, run_id, rule_version_id, rule_version, product_family, group_id, action,
         intent, status, proposal_id, draft_digest, error, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE status = VALUES(status), intent = VALUES(intent), proposal_id = VALUES(proposal_id),
         error = VALUES(error), updated_at = VALUES(updated_at)`,
      [
        row.id, row.sessionId || "", row.threadId, row.runId, row.ruleVersionId || "", row.version || "",
        row.family || "", row.groupId || "", row.action || "auto", row.intent || "",
        row.status || "running", row.proposalId || "", row.draftDigest || "", row.error || "",
        row.actor || "", row.createdAt || stamp(), row.updatedAt || stamp()
      ]
    );
  } catch (err) {
    console.error("[product-group-run]", err.message);
  }
}

async function persistProposal(row, result) {
  try {
    const versionRows = await query(
      "SELECT COALESCE(MAX(version_no), 0) + 1 AS next_version FROM product_group_proposal WHERE session_id = ? AND group_id = ?",
      [row.sessionId || "", row.groupId || ""]
    );
    const versionNo = Number(versionRows[0] && versionRows[0].next_version) || 1;
    await query(
      `INSERT INTO product_group_proposal
        (id, proposal_id, session_id, run_id, thread_id, rule_version_id, rule_version, product_family, group_id,
         version_no, proposal_json, diff_json, review_json, conflicts_json, status, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE proposal_json = VALUES(proposal_json), diff_json = VALUES(diff_json),
         review_json = VALUES(review_json), conflicts_json = VALUES(conflicts_json), status = VALUES(status)`,
      [
        row.id, row.proposalId, row.sessionId || "", row.runId, row.threadId, row.ruleVersionId || "", row.version || "",
        row.family || "", row.groupId || "", versionNo, jsonText(result.proposal || null), jsonText(result.diff || null),
        jsonText(result.reviewFindings || []), jsonText(result.conflicts || []),
        result.requiresApproval ? "approval_required" : "ready", row.actor || "", stamp()
      ]
    );
    const decisions = ((result.proposal && result.proposal.decisions) || []).filter((item) => item && item.targetField);
    for (const decision of decisions) {
      try {
        await query(
          `INSERT INTO product_group_decision_audit
            (proposal_id, group_id, target_field, decision_type, action, before_json, after_json, actor, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [row.proposalId, row.groupId || "", String(decision.targetField), String(decision.decisionType || ""),
            result.requiresApproval ? "recommend" : "submit", jsonText(null), jsonText(decision), row.actor || "", stamp()]
        );
      } catch (err) {
        console.error("[product-group-decision-audit]", err.message);
      }
    }
  } catch (err) {
    console.error("[product-group-proposal]", err.message);
  }
}

function abortError(message) {
  return Object.assign(new Error(message || "已中断"), { name: "AbortError" });
}

/** POST 到 Flask 并拿到未缓冲的响应流；客户端断开时同步销毁上游连接。 */
function openUpstream(url, body, signal) {
  return new Promise((resolve, reject) => {
    const req = http.request(url, {
      method: "POST",
      headers: { "content-type": "application/json", "content-length": Buffer.byteLength(body) }
    }, (res) => resolve(res));
    req.on("error", reject);
    req.setTimeout(UPSTREAM_IDLE_MS, () => {
      req.destroy(Object.assign(new Error("模型长时间没有返回内容"), { name: "TimeoutError" }));
    });
    if (signal) signal.addEventListener("abort", () => req.destroy(abortError()), { once: true });
    req.end(body);
  });
}

function readText(stream) {
  return new Promise((resolve) => {
    let text = "";
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => { text += chunk; });
    stream.on("end", () => resolve(text));
    stream.on("error", () => resolve(text));
  });
}

function drain(stream) {
  return new Promise((resolve, reject) => {
    stream.on("end", resolve);
    stream.on("error", reject);
    stream.on("aborted", () => reject(abortError("上游连接中断")));
  });
}

function compactProposal(proposal, focusSet) {
  if (!proposal || typeof proposal !== "object") return proposal || null;
  const all = (proposal.decisions || []).filter((item) => item && item.targetField);
  const decisions = focusSet ? all.filter((item) => focusSet.has(item.targetField)) : all;
  const targets = new Set(decisions.map((item) => item.targetField));
  const fieldNames = new Set();
  const dictCodes = new Set();
  decisions.forEach((item) => {
    if (item.standardField && item.standardField.name) fieldNames.add(item.standardField.name);
    if (item.dictionary && item.dictionary.dict_code) dictCodes.add(item.dictionary.dict_code);
    if (item.standardField && item.standardField.dictionary) dictCodes.add(item.standardField.dictionary);
  });
  const fields = [];
  const seenFields = new Set();
  const pushField = (field) => {
    if (!field || !field.name || seenFields.has(field.name)) return;
    seenFields.add(field.name);
    fields.push(field);
  };
  (proposal.standardFields || []).forEach((field) => { if (fieldNames.has(field.name)) pushField(field); });
  decisions.forEach((item) => pushField(item.standardField));
  const mappings = [];
  const seenMappings = new Set();
  const pushMapping = (mapping) => {
    if (!mapping || !mapping.targetField || seenMappings.has(mapping.targetField)) return;
    seenMappings.add(mapping.targetField);
    mappings.push(mapping);
  };
  (proposal.mappings || []).forEach((mapping) => { if (targets.has(mapping.targetField)) pushMapping(mapping); });
  decisions.forEach((item) => pushMapping(item.mapping));
  const dictionaries = [];
  const seenDicts = new Set();
  (proposal.newDictionaries || []).forEach((dict) => {
    if (!dict || !dict.dict_code || seenDicts.has(dict.dict_code)) return;
    if (!focusSet || dictCodes.has(dict.dict_code)) { seenDicts.add(dict.dict_code); dictionaries.push(dict); }
  });
  decisions.forEach((item) => {
    const dict = item.dictionary;
    if (dict && dict.dict_code && !seenDicts.has(dict.dict_code)) { seenDicts.add(dict.dict_code); dictionaries.push(dict); }
  });
  return {
    id: proposal.id || "",
    summary: proposal.summary || "",
    groupPurpose: proposal.groupPurpose || "",
    decisions,
    standardFields: fields,
    mappings,
    newDictionaries: dictionaries,
    newStandardGroups: proposal.newStandardGroups || [],
    missing: (proposal.missing || []).filter((item) => !focusSet || targets.has(item.targetField)),
    fieldNotes: (proposal.fieldNotes || []).filter((item) => !focusSet || targets.has(item.targetField)),
    suggestions: proposal.suggestions || [],
    warnings: proposal.warnings || []
  };
}

function trimGroupPayload(payload, body) {
  const out = { ...payload };
  const targetFields = payload.targetFields || [];
  const focus = Array.isArray(body.focusFields) ? body.focusFields.map(String).filter(Boolean) : [];
  const focusSet = new Set(focus);
  const intentHint = String(body.intentHint || "");
  const intentMode = String(body.intentMode || (intentHint ? "action" : "model")).trim();
  const focusMode = focusSet.size > 0 && intentMode === "action" && ["answer", "local_refine", "refine"].includes(intentHint);
  out.intentMode = intentMode;
  out.intentHint = intentHint;
  out.focusTargets = Array.from(focusSet);
  out.messages = (payload.messages || []).slice(-4);
  out.currentProposal = compactProposal(payload.currentProposal, null);
  out.previousProposal = compactProposal(payload.previousProposal, null);
  if (focusMode) {
    const focused = targetFields.filter((field) => focusSet.has(field.name));
    if (focused.length) {
      out.targetFields = focused;
      out.group = { ...(payload.group || {}), targetFields: focused };
    }
    out.existingMappings = (payload.existingMappings || []).filter((item) => focusSet.has(item.targetField));
    const names = new Set();
    (out.targetFields || []).forEach((field) => {
      const standard = field.profile && field.profile.standardField;
      if (standard && standard.name) names.add(standard.name);
      const candidates = field.profile && Array.isArray(field.profile.candidates) ? field.profile.candidates : [];
      candidates.forEach((candidate) => { if (candidate && candidate.name) names.add(candidate.name); });
    });
    (out.currentProposal && out.currentProposal.decisions || []).forEach((item) => {
      if (item.standardField && item.standardField.name) names.add(item.standardField.name);
    });
    const existing = (payload.existingStandardFields || []).filter((field) => names.has(field.name));
    out.existingStandardFields = existing;
    const codes = new Set();
    (out.targetFields || []).forEach((field) => {
      const dict = field.profile && field.profile.dictionary;
      if (dict && dict.dict_code) codes.add(dict.dict_code);
    });
    (out.currentProposal && out.currentProposal.decisions || []).forEach((item) => {
      if (item.dictionary && item.dictionary.dict_code) codes.add(item.dictionary.dict_code);
      if (item.standardField && item.standardField.dictionary) codes.add(item.standardField.dictionary);
    });
    out.dictionaries = (payload.dictionaries || []).filter((dict) => codes.has(dict.dict_code));
    out.currentSelections = (payload.currentSelections || []).filter((target) => focusSet.has(target));
    out.knownTargetFields = (payload.knownTargetFields || []).filter((name) => focusSet.has(name));
  }
  delete out.draftStandardFields;
  delete out.draftMappings;
  delete out.draftDirty;
  return out;
}

function resultSummary(result) {
  const proposal = (result && result.proposal) || {};
  const counts = { reuse: 0, create: 0, default: 0, system: 0, skip: 0, missing: 0 };
  (proposal.decisions || []).forEach((item) => {
    const key = item.decisionType === "missing" ? "missing" : item.decisionType;
    if (key in counts) counts[key] += 1;
  });
  return {
    lastIntent: (result && result.intent) || "",
    plan: (result && result.plan) || [],
    decisionCounts: counts,
    lastStatus: (result && result.status) || "",
    focusFields: (proposal.decisions || []).map((item) => item.targetField).slice(0, 20)
  };
}

export async function streamGroupWorkflow(ctx, body, llm, options = {}) {
  const resume = options.resume === true;
  const approvalStatus = resume ? String(body.approvalStatus || "approved") : "";
  const owner = String(ctx.get("x-rwa-user") || body.owner || "").trim();
  let sessionId = String(body.sessionId || "").trim();
  let sessionRow = null;
  if (sessionId) {
    sessionRow = await readSession(sessionId);
    if (!sessionRow) {
      ctx.status = 404;
      ctx.body = { error: "没有这个会话" };
      return;
    }
    if (!sessionScopeMatches(sessionRow, { version: body.version, family: body.family, groupId: body.groupId })) {
      ctx.status = 409;
      ctx.body = { error: "会话作用域不一致" };
      return;
    }
    if (!sessionOwnerMatches(sessionRow, owner)) {
      ctx.status = 403;
      ctx.body = { error: "会话不属于当前账号" };
      return;
    }
    if (sessionRow.status !== "active") {
      ctx.status = 409;
      ctx.body = { error: "会话已关闭" };
      return;
    }
  } else {
    const created = await createOrGetSession({
      version: body.version, family: body.family, groupId: body.groupId, owner
    });
    sessionId = created.sessionId;
    sessionRow = await readSession(sessionId);
  }
  if (!beginRun(sessionId)) {
    ctx.status = 409;
    ctx.body = { error: "SESSION_BUSY", message: "会话正在运行，请先停止当前回答" };
    return;
  }
  let finished = false;
  const finishRun = () => {
    if (finished) return;
    finished = true;
    endRun(sessionId);
  };
  ctx.res.on("finish", finishRun);
  ctx.res.on("close", finishRun);
  body = {
    ...body,
    sessionId,
    threadId: sessionId,
    messages: Array.isArray(body.messages) ? body.messages.slice(-4) : []
  };
  const context = await buildProductAssistContext({
    version: String(body.version || ""),
    family: String(body.family || ""),
    entryIndex: body.entryIndex,
    mode: "group_flow",
    messages: body.messages,
    currentProposal: body.currentProposal,
    draftStandardFields: body.draftStandardFields,
    draftMappings: body.draftMappings,
    draftDirty: body.draftDirty,
    scopeClasses: body.exposureClasses
  });
  let payload = groupContextFor(context, body, "auto");
  payload.approvalStatus = approvalStatus;
  payload.sessionId = sessionId;
  payload.threadId = sessionId;
  payload.runId = payload.runId || uid("RUN");
  payload.proposalId = payload.proposalId || uid("PROP");
  payload = trimGroupPayload(payload, body);
  const actor = owner;
  const row = {
    id: payload.runId,
    sessionId,
    threadId: sessionId,
    runId: payload.runId,
    proposalId: payload.proposalId,
    ruleVersionId: "",
    version: String(body.version || ""),
    family: String(body.family || ""),
    groupId: String(body.groupId || ""),
    action: "auto",
    draftDigest: payload.draftDigest,
    actor,
    status: "running",
    createdAt: stamp(),
    updatedAt: stamp()
  };
  await persistRun(row);

  const controller = new AbortController();
  ctx.res.setTimeout(0);
  ctx.res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no"
  });
  ctx.res.flushHeaders();
  ctx.respond = false;
  ctx.res.on("close", () => controller.abort());
  const write = (name, data) => {
    if (ctx.res.writableEnded) return;
    ctx.res.write("event: " + name + "\n");
    ctx.res.write("data: " + JSON.stringify(data || {}) + "\n\n");
  };
  write("status", { stage: "workflow", message: "正在启动分组智能配置工作流…", total: payload.targetFields.length });
  let sessionSeq = Number(sessionRow && sessionRow.message_cursor) || 0;
  if (!resume) {
    const userText = String(
      body.text
      || (Array.isArray(body.messages) ? [...body.messages].reverse().find((item) => item && item.role === "user") || {} : {}).text
      || ""
    ).trim();
    const seq = await recordRunStart(sessionId, {
      runId: payload.runId,
      groupId: body.groupId,
      text: userText,
      draftDigest: payload.draftDigest
    });
    if (seq) sessionSeq = seq;
  }
  write("session", {
    sessionId,
    cursor: sessionSeq,
    summary: (await getSession(sessionId) || {}).summary || {}
  });
  let finalResult = null;
  let upstreamTimer = null;
  try {
    const url = "http://127.0.0.1:8766/api/product/assist/group/workflow" + (resume ? "/resume" : "");
    const upstream = await openUpstream(
      url,
      JSON.stringify({ ...payload, ...(llm ? { llm } : {}) }),
      controller.signal
    );
    if (upstream.statusCode !== 200) {
      const text = await readText(upstream);
      write("error", { error: text || "分组智能配置失败" });
      row.status = "failed";
      row.error = text || "分组智能配置失败";
      await persistRun({ ...row, updatedAt: stamp() });
      ctx.res.end();
      return;
    }
    const touchUpstream = () => {
      if (upstreamTimer) clearTimeout(upstreamTimer);
      upstreamTimer = setTimeout(() => {
        upstream.destroy(Object.assign(new Error("模型长时间没有返回内容"), { name: "TimeoutError" }));
      }, UPSTREAM_IDLE_MS);
    };
    touchUpstream();
    let upstreamError = "";
    const parser = createSSEFrameParser((parsed) => {
      if (parsed.event === "result") finalResult = parsed.payload;
      if (parsed.event === "error") upstreamError = parsed.payload.error || "分组智能配置失败";
      if (parsed.event === "intent") row.intent = parsed.payload.intent && parsed.payload.intent.type || "";
    });
    upstream.setEncoding("utf8");
    upstream.on("data", (chunk) => {
      touchUpstream();
      if (ctx.res.writableEnded) return;
      ctx.res.write(chunk);
      parser.push(chunk);
    });
    await drain(upstream);
    parser.flush();
    if (finalResult) {
      const proposalMeta = {
        proposalId: finalResult.proposalId || row.proposalId,
        runId: row.runId,
        sessionId,
        batchTaskId: payload.batchTaskId || "",
        groupTaskId: payload.groupTaskId || "",
        baseDraftDigest: payload.baseDraftDigest || payload.draftDigest || "",
        inputFingerprint: payload.inputFingerprint || payload.draftDigest || "",
        generatedAt: stamp(),
        contextVersion: context.contextVersion || {},
        status: finalResult.requiresApproval ? "approval_required" : "ready"
      };
      finalResult.proposalMeta = proposalMeta;
      if (finalResult.proposal && typeof finalResult.proposal === "object") {
        finalResult.proposal.meta = proposalMeta;
      }
      row.status = finalResult.status || "completed";
      row.proposalId = finalResult.proposalId || row.proposalId;
      row.intent = finalResult.intent || row.intent;
      await persistRun({ ...row, updatedAt: stamp() });
      await persistProposal({ ...row, id: row.proposalId, proposalId: row.proposalId }, finalResult);
      const text = String(
        finalResult.message
        || (finalResult.proposal ? "本组建议已生成，等待确认。" : "已完成。")
      ).trim();
      const seq = await recordRunResult(sessionId, {
        runId: row.runId,
        groupId: row.groupId,
        proposalId: row.proposalId,
        status: row.status,
        text,
        draftDigest: payload.draftDigest,
        summary: resultSummary(finalResult)
      });
      if (seq) {
        const info = await getSession(sessionId);
        write("session", { sessionId, cursor: seq, summary: (info || {}).summary || {} });
      }
    } else {
      row.status = "failed";
      row.error = upstreamError || "工作流没有返回结果";
      // 上游已经发过 error 时不要再补一条，否则会盖掉具体原因。
      if (!upstreamError) write("error", { error: row.error });
      await persistRun({ ...row, updatedAt: stamp() });
      const seq = await recordRunResult(sessionId, {
        runId: row.runId,
        groupId: row.groupId,
        status: "failed",
        text: row.error,
        draftDigest: payload.draftDigest,
        summary: { lastStatus: "failed" }
      });
      if (seq) {
        const info = await getSession(sessionId);
        write("session", { sessionId, cursor: seq, summary: (info || {}).summary || {} });
      }
    }
    ctx.res.end();
  } catch (err) {
    if (err && err.name === "AbortError") {
      // 浏览器关掉面板或重新发起时，别把记录永远留在 running。
      row.status = "aborted";
      row.error = "客户端已断开";
      await persistRun({ ...row, updatedAt: stamp() });
      if (!ctx.res.writableEnded) ctx.res.end();
      return;
    }
    console.error(err);
    write("error", { error: err.message || "分组智能配置失败" });
    row.status = "failed";
    row.error = err.message || "分组智能配置失败";
    await persistRun({ ...row, updatedAt: stamp() });
    if (!ctx.res.writableEnded) ctx.res.end();
  } finally {
    if (upstreamTimer) clearTimeout(upstreamTimer);
    finishRun();
  }
}

export async function readGroupRun(runId) {
  const rows = await query("SELECT * FROM product_group_run WHERE run_id = ? OR id = ? LIMIT 1", [runId, runId]);
  return rows[0] || null;
}

function parseJson(value) {
  if (value == null) return null;
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return null; }
}

export async function updateGroupProposalStatus(proposalId, body = {}) {
  const id = String(proposalId || "");
  const rows = await query(
    "SELECT * FROM product_group_proposal WHERE proposal_id = ? OR id = ? LIMIT 1",
    [id, id]
  );
  const row = rows[0];
  if (!row) throw Object.assign(new Error("没有这个分组建议"), { status: 404 });
  const allowed = ["ready", "accepted", "partial", "ignored", "stale", "approval_required"];
  const nextStatus = allowed.includes(String(body.status || "")) ? String(body.status) : "ready";
  const actor = String(body.actor || "").trim();
  const note = String(body.note || "").slice(0, 500);
  const targetFields = Array.isArray(body.targetFields) ? body.targetFields.map(String).filter(Boolean) : [];
  await query(
    "UPDATE product_group_proposal SET status = ? WHERE proposal_id = ? OR id = ?",
    [nextStatus, id, id]
  );
  const proposal = parseJson(row.proposal_json) || {};
  const decisions = Array.isArray(proposal.decisions) ? proposal.decisions : [];
  const targets = targetFields.length
    ? targetFields
    : decisions.map((decision) => String(decision && decision.targetField || "")).filter(Boolean);
  await query(
    "DELETE FROM product_group_decision_audit WHERE proposal_id = ? AND action IN ('accepted','partial','ignored','stale')",
    [row.proposal_id || id]
  );
  for (const target of targets) {
    const decision = decisions.find((item) => String(item && item.targetField || "") === target) || null;
    try {
      await query(
        `INSERT INTO product_group_decision_audit
          (proposal_id, group_id, target_field, decision_type, action, before_json, after_json, actor, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          row.proposal_id || id, row.group_id || "", target,
          String(decision && decision.decisionType || ""), nextStatus,
          jsonText({ status: row.status || "" }),
          jsonText({ status: nextStatus, targetFields: targets, note }),
          actor, stamp()
        ]
      );
    } catch (err) {
      console.error("[product-group-status-audit]", err.message);
    }
  }
  return { proposalId: row.proposal_id || id, status: nextStatus, targetFields: targets, note };
}

export async function readGroupProposal(proposalId) {
  const rows = await query("SELECT * FROM product_group_proposal WHERE proposal_id = ? OR id = ? LIMIT 1", [proposalId, proposalId]);
  return rows[0] || null;
}

export async function readGroupConstraints(version, family, groupId) {
  return query(
    "SELECT * FROM product_group_constraint WHERE rule_version = ? AND product_family = ? AND group_id = ? AND status = 'ACTIVE' ORDER BY created_at",
    [version || "", family || "", groupId || ""]
  );
}

export async function saveGroupConstraints(version, family, groupId, constraints, actor = "") {
  await query(
    "UPDATE product_group_constraint SET status = 'ARCHIVED', updated_at = ? WHERE rule_version = ? AND product_family = ? AND group_id = ? AND status = 'ACTIVE'",
    [stamp(), version || "", family || "", groupId || ""]
  );
  for (const item of constraints || []) {
    await query(
      `INSERT INTO product_group_constraint
        (id, rule_version_id, rule_version, product_family, group_id, constraint_type, constraint_json, status, created_by, created_at, updated_at)
       VALUES (?, '', ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
      [uid("PGC"), version || "", family || "", groupId || "", String(item.type || ""), jsonText(item), actor, stamp(), stamp()]
    );
  }
  return readGroupConstraints(version, family, groupId);
}

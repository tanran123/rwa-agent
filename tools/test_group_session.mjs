// 校验分组会话：sessionId、稳定 LangGraph 线程、跨轮上下文、分组隔离和旧客户端兼容。
// 前提：Koa 8780、Flask 8766、MySQL 已执行 sql/004_product_group_session.sql；admin 有大模型配置。
// 用法：node tools/test_group_session.mjs
import { writeFileSync } from "node:fs";

const BASE = "http://127.0.0.1:8780/api";
const VERSION = "HK-SA-2026.1";
const FAMILY = "LOAN";
const GROUP = "OBLIGOR_PROFILE";
const CLASSES = ["CORPORATE", "RETAIL", "RETAIL_OTHER", "SPECIALISED_LENDING", "SUBORDINATED_DEBT", "BANK", "SOVEREIGN", "PSE", "MDB", "REAL_ESTATE", "DEFAULTED", "OUT_OF_SCOPE", "CAPITAL_DEDUCTION"];
const HEADERS = { "content-type": "application/json", "x-rwa-user": "admin" };

const baseProposal = {
  id: "SESSION-BASE",
  summary: "会话测试基线",
  groupPurpose: "主体属性",
  decisions: [{
    targetField: "bank_licensed_flag",
    targetLabel: "是否银行",
    targetRequired: false,
    decisionType: "reuse",
    standardField: { name: "BANK_LICENSED_FLG", label: "是否银行", group: "OBLIGOR_PROFILE", type: "boolean", inputMode: "manual" },
    dictionary: null,
    mapping: { targetField: "bank_licensed_flag", sourceField: "BANK_LICENSED_FLG", mappingType: "direct", defaultValue: null },
    confidence: 0.9,
    reason: "会话测试基线：复用已有字段"
  }],
  standardFields: [{ name: "BANK_LICENSED_FLG", label: "是否银行", group: "OBLIGOR_PROFILE", type: "boolean", inputMode: "manual" }],
  mappings: [{ targetField: "bank_licensed_flag", sourceField: "BANK_LICENSED_FLG", mappingType: "direct", defaultValue: null }],
  newDictionaries: [],
  newStandardGroups: [],
  missing: [],
  fieldNotes: [],
  suggestions: [],
  warnings: []
};

async function post(path, body) {
  const response = await fetch(BASE + path, { method: "POST", headers: HEADERS, body: JSON.stringify(body) });
  const text = await response.text();
  let payload;
  try { payload = JSON.parse(text); } catch { payload = { error: text }; }
  return { status: response.status, body: payload };
}

async function get(path) {
  const response = await fetch(BASE + path, { headers: HEADERS });
  return { status: response.status, body: await response.json().catch(() => ({})) };
}

function bodyFor(session, text, extra = {}) {
  return {
    action: "auto",
    version: VERSION,
    family: FAMILY,
    entryIndex: 0,
    groupId: groupIdOf(session),
    exposureClasses: CLASSES,
    sessionId: session.sessionId,
    cursor: session.cursor,
    intentMode: extra.intentMode || "model",
    intentHint: extra.intentMode === "action" ? extra.intentHint || "" : "",
    focusFields: extra.intentMode === "action" ? extra.focusFields || [] : [],
    messages: (extra.messages || []).slice(-4),
    draftStandardFields: [],
    draftMappings: [],
    draftDirty: false,
    currentProposal: extra.currentProposal || null,
    previousProposal: extra.previousProposal || null,
    currentSelections: extra.currentSelections || ["bank_licensed_flag"],
    decisionSummary: { counts: { reuse: 1 }, items: baseProposal.decisions.map((item) => ({ target: item.targetField, decisionType: item.decisionType, standardField: item.standardField.name })) },
    text,
    threadId: session.sessionId,
    runId: "RUN-SESSION-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 4).toUpperCase(),
    proposalId: "TEST-SESSION",
    draftDigest: "session-test",
    selection: { decisions: extra.currentSelections || ["bank_licensed_flag"], fields: ["BANK_LICENSED_FLG"], mappings: ["bank_licensed_flag"], dictionaries: [] },
    constraints: [],
    approvalStatus: ""
  };
}

function groupIdOf() { return GROUP; }

async function stream(body, options = {}) {
  const started = Date.now();
  const response = await fetch(BASE + "/product-standard/assist/group/workflow" + (options.resume ? "/resume" : ""), {
    method: "POST", headers: HEADERS, body: JSON.stringify(body)
  });
  if (!response.ok) {
    const text = await response.text();
    return { status: response.status, error: text, events: [], elapsedMs: Date.now() - started };
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const events = [];
  const handle = (frame) => {
    let name = "message";
    const data = [];
    frame.split("\n").forEach((line) => {
      if (line.startsWith("event:")) name = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    });
    if (!data.length) return;
    let payload = {};
    try { payload = JSON.parse(data.join("\n")); } catch { payload = { text: data.join("\n") }; }
    events.push({ name, payload });
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n\n");
    while (index >= 0) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      if (frame.trim()) handle(frame);
      index = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) handle(buffer);
  return { status: 200, events, elapsedMs: Date.now() - started };
}

function sessionOf(events, fallback) {
  const sessionEvents = events.filter((event) => event.name === "session");
  const last = sessionEvents[sessionEvents.length - 1];
  if (!last) return fallback;
  return { sessionId: last.payload.sessionId || fallback.sessionId, cursor: Number(last.payload.cursor) || 0, summary: last.payload.summary || {} };
}

const problems = [];
const report = {};

// RESUME_SESSION_ID 模式：先做一轮局部调整形成提案，再按同一会话提交批准，验证恢复路径。
if (process.env.RESUME_SESSION_ID) {
  const existing = await get("/product-standard/group-sessions/" + encodeURIComponent(process.env.RESUME_SESSION_ID));
  if (!existing.body || !existing.body.sessionId) {
    console.log(JSON.stringify({ report: { existing }, problems: ["读取会话失败"], pass: false }, null, 2));
    process.exit(1);
  }
  const first = await stream(bodyFor(existing.body, "把 bank_licensed_flag 改为待人工", {
    intentHint: "local_refine",
    focusFields: ["bank_licensed_flag"],
    currentProposal: baseProposal,
    messages: [{ role: "user", text: "把 bank_licensed_flag 改为待人工" }]
  }));
  const firstResult = (first.events.find((event) => event.name === "result") || {}).payload || null;
  const afterFirst = sessionOf(first.events, existing.body);
  const resumed = await stream({
    ...bodyFor(afterFirst, "同意", {
      intentHint: "",
      focusFields: [],
      currentProposal: firstResult && firstResult.proposal,
      previousProposal: firstResult && firstResult.proposal,
      messages: [{ role: "user", text: "同意" }]
    }),
    approvalStatus: "approved"
  }, { resume: true });
  const resumedResult = (resumed.events.find((event) => event.name === "result") || {}).payload || null;
  const afterResume = sessionOf(resumed.events, afterFirst);
  report.resume = {
    first: { status: first.status, intent: firstResult && firstResult.intent, proposal: !!(firstResult && firstResult.proposal), cursor: afterFirst.cursor },
    resumed: {
      status: resumed.status,
      resultStatus: resumedResult && resumedResult.status,
      intent: resumedResult && resumedResult.intent,
      proposal: !!(resumedResult && resumedResult.proposal),
      threadId: resumedResult && resumedResult.threadId,
      cursor: afterResume.cursor,
      error: (resumed.events.find((event) => event.name === "error") || {}).payload || null
    }
  };
  if (!firstResult || !firstResult.proposal) problems.push("恢复测试的第一轮没有形成提案");
  if (!resumedResult) problems.push("恢复请求没有返回结果");
  if (resumedResult && resumedResult.threadId !== existing.body.sessionId) problems.push("恢复后 threadId 不一致");
  if (resumedResult && resumedResult.status === "failed") problems.push("恢复请求失败");
  console.log(JSON.stringify({ report, problems, pass: problems.length === 0 }, null, 2));
  writeFileSync("/tmp/group-session-resume-test.json", JSON.stringify({ report, problems }, null, 2));
  process.exit(problems.length ? 1 : 0);
}

// SESSION_ID 模式：进程重启后继续同一个会话，验证线程和会话记录仍然可用。
if (process.env.SESSION_ID) {
  const existing = await get("/product-standard/group-sessions/" + encodeURIComponent(process.env.SESSION_ID));
  if (!existing.body || !existing.body.sessionId) {
    console.log(JSON.stringify({ report: { existing }, problems: ["重启后读取会话失败"], pass: false }, null, 2));
    process.exit(1);
  }
  const turn = await stream(bodyFor(existing.body, "请简要说明当前这个字段的决策依据", {
    intentHint: "answer",
    focusFields: ["bank_licensed_flag"],
    currentProposal: baseProposal,
    messages: [{ role: "user", text: "请简要说明当前这个字段的决策依据" }]
  }));
  const result = (turn.events.find((event) => event.name === "result") || {}).payload || null;
  const after = sessionOf(turn.events, existing.body);
  report.restart = {
    status: turn.status,
    elapsedMs: turn.elapsedMs,
    sessionId: after.sessionId,
    cursor: after.cursor,
    threadId: result && result.threadId,
    intent: result && result.intent,
    messageChars: result && String(result.message || "").length
  };
  if (!result) problems.push("重启后继续会话没有结果");
  if (result && result.threadId !== existing.body.sessionId) problems.push("重启后 threadId 与会话 ID 不一致");
  if (after.sessionId !== existing.body.sessionId) problems.push("重启后会话 ID 发生变化");
  console.log(JSON.stringify({ report, problems, pass: problems.length === 0 }, null, 2));
  writeFileSync("/tmp/group-session-restart-test.json", JSON.stringify({ report, problems }, null, 2));
  process.exit(problems.length ? 1 : 0);
}

const created = await post("/product-standard/group-sessions", { version: VERSION, family: FAMILY, groupId: GROUP });
const session1 = created.body;
report.create = { status: created.status, sessionId: session1.sessionId, cursor: session1.cursor };
if (created.status !== 200) problems.push("创建会话失败");

const turn1 = await stream(bodyFor(session1, "把 bank_licensed_flag 改为待人工", {
  intentHint: "local_refine",
  focusFields: ["bank_licensed_flag"],
  currentProposal: baseProposal,
  messages: [{ role: "user", text: "把 bank_licensed_flag 改为待人工" }]
}));
const result1 = (turn1.events.find((event) => event.name === "result") || {}).payload || null;
const sessionAfter1 = sessionOf(turn1.events, session1);
report.turn1 = {
  status: turn1.status,
  elapsedMs: turn1.elapsedMs,
  intent: result1 && result1.intent,
  decision: result1 && result1.proposal && result1.proposal.decisions && result1.proposal.decisions.map((item) => item.targetField + ":" + item.decisionType),
  threadId: result1 && result1.threadId,
  session: sessionAfter1
};
if (turn1.status !== 200 || !result1) problems.push("第一轮没有结果：" + (turn1.error || ""));
if (result1 && result1.threadId !== session1.sessionId) problems.push("第一轮 threadId 不是 sessionId");
if (result1 && result1.intent !== "local_refine") problems.push("第一轮意图不是 local_refine");

const run1 = result1 ? await get("/product-standard/group-runs/" + encodeURIComponent(result1.runId)) : null;
report.run1 = run1 && run1.body;
if (run1 && run1.body && run1.body.threadId !== session1.sessionId) problems.push("运行记录 threadId 不是 sessionId");
if (run1 && run1.body && run1.body.sessionId !== session1.sessionId) problems.push("运行记录 sessionId 不一致");

const turn2 = await stream(bodyFor(sessionAfter1, "这个字段为什么改为待人工？", {
  intentHint: "answer",
  focusFields: ["bank_licensed_flag"],
  currentProposal: result1 && result1.proposal,
  previousProposal: result1 && result1.proposal,
  messages: [
    { role: "user", text: "把 bank_licensed_flag 改为待人工" },
    { role: "assistant", text: (result1 && result1.message) || "" },
    { role: "user", text: "这个字段为什么改为待人工？" }
  ]
}));
const result2 = (turn2.events.find((event) => event.name === "result") || {}).payload || null;
const sessionAfter2 = sessionOf(turn2.events, sessionAfter1);
report.turn2 = {
  status: turn2.status,
  elapsedMs: turn2.elapsedMs,
  intent: result2 && result2.intent,
  hasProposal: !!(result2 && result2.proposal),
  messageChars: result2 && String(result2.message || "").length,
  threadId: result2 && result2.threadId,
  session: sessionAfter2
};
if (turn2.status !== 200 || !result2) problems.push("第二轮没有结果：" + (turn2.error || ""));
if (result2 && result2.threadId !== session1.sessionId) problems.push("第二轮 threadId 不是同一个 sessionId");
if (result2 && result2.intent !== "answer") problems.push("第二轮意图不是 answer");
if (result2 && result2.proposal) problems.push("第二轮回答问题却返回了上一轮 proposal（状态泄漏）");

const sessionInfo = await get("/product-standard/group-sessions/" + encodeURIComponent(session1.sessionId));
report.session = sessionInfo.body;
if (sessionInfo.body && Number(sessionInfo.body.cursor) < 2) problems.push("会话消息游标没有增加");
const messages = await get("/product-standard/group-sessions/" + encodeURIComponent(session1.sessionId) + "/messages?after=0");
report.messages = messages.body;
if (!messages.body.messages || messages.body.messages.length < 2) problems.push("会话消息没有落库");

const other = await post("/product-standard/group-sessions", { version: VERSION, family: FAMILY, groupId: "PRODUCT_TRANSACTION" });
report.otherSession = other.body;
if (other.body.sessionId === session1.sessionId) problems.push("不同分组复用了同一个 sessionId");

const legacy = await stream({ ...bodyFor({ sessionId: "", cursor: 0 }, "这个字段为什么改为待人工？", {
  intentHint: "answer",
  focusFields: ["bank_licensed_flag"],
  currentProposal: result1 && result1.proposal,
  messages: [{ role: "user", text: "这个字段为什么改为待人工？" }]
}), sessionId: undefined, threadId: undefined });
const legacySession = sessionOf(legacy.events, { sessionId: "", cursor: 0 });
const legacyResult = (legacy.events.find((event) => event.name === "result") || {}).payload || null;
report.legacy = { status: legacy.status, sessionId: legacySession.sessionId, threadId: legacyResult && legacyResult.threadId };
if (!legacySession.sessionId) problems.push("旧客户端请求没有返回会话 ID");
if (legacyResult && legacyResult.threadId !== legacySession.sessionId) problems.push("旧客户端 threadId 与会话 ID 不一致");

console.log(JSON.stringify({ report, problems, pass: problems.length === 0 }, null, 2));
writeFileSync("/tmp/group-session-test.json", JSON.stringify({ report, problems }, null, 2));
process.exit(problems.length ? 1 : 0);

/** 分组生成向导的会话：创建、恢复、消息、同步和单会话运行锁。 */
import { query } from "./db.js";

const activeRuns = new Set();

function stamp() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function uid(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

function json(value, fallback = {}) {
  if (value == null) return fallback;
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed == null ? fallback : parsed;
  } catch {
    return fallback;
  }
}

function format(row) {
  if (!row) return null;
  return {
    sessionId: row.session_id,
    version: row.rule_version,
    family: row.product_family,
    groupId: row.group_id,
    owner: row.owner,
    status: row.status,
    cursor: Number(row.message_cursor) || 0,
    lastRunId: row.last_run_id || "",
    lastProposalId: row.last_proposal_id || "",
    draftDigest: row.draft_digest || "",
    summary: json(row.summary_json),
    createdAt: row.created_at || "",
    updatedAt: row.updated_at || ""
  };
}

export async function readSession(sessionId) {
  if (!sessionId) return null;
  const rows = await query("SELECT * FROM product_group_session WHERE session_id = ? LIMIT 1", [String(sessionId)]);
  return rows[0] || null;
}

export async function getSession(sessionId) {
  return format(await readSession(sessionId));
}

export async function createOrGetSession({ version, family, groupId, owner }) {
  const ruleVersion = String(version || "");
  const productFamily = String(family || "");
  const group = String(groupId || "");
  const who = String(owner || "");
  if (!ruleVersion || !productFamily || !group) {
    throw Object.assign(new Error("缺少会话作用域：version / family / groupId"), { status: 400 });
  }
  const rows = await query(
    `SELECT * FROM product_group_session
     WHERE rule_version = ? AND product_family = ? AND group_id = ? AND owner = ? AND status = 'active'
     ORDER BY updated_at DESC LIMIT 1`,
    [ruleVersion, productFamily, group, who]
  );
  if (rows[0]) return format(rows[0]);

  const sessionId = uid("SESS");
  const at = stamp();
  await query(
    `INSERT INTO product_group_session
      (id, session_id, rule_version, product_family, group_id, owner, status, message_cursor,
       last_run_id, last_proposal_id, draft_digest, summary_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'active', 0, '', '', '', ?, ?, ?)`,
    [sessionId, sessionId, ruleVersion, productFamily, group, who, JSON.stringify({}), at, at]
  );
  return getSession(sessionId);
}

export function sessionScopeMatches(session, { version, family, groupId }) {
  if (!session) return false;
  return String(session.rule_version) === String(version || "")
    && String(session.product_family) === String(family || "")
    && String(session.group_id) === String(groupId || "");
}

// 归属判定抽到纯模块，便于单测直接 import（避免把连接池拉进测试进程）。
// 这里 re-export，保持既有调用方 `import { sessionOwnerMatches }` 不变。
export { sessionOwnerMatches } from "./sessionOwner.js";

export function beginRun(sessionId) {
  const id = String(sessionId || "");
  if (!id || activeRuns.has(id)) return false;
  activeRuns.add(id);
  return true;
}

export function endRun(sessionId) {
  activeRuns.delete(String(sessionId || ""));
}

export async function appendMessage(sessionId, { role, text, kind = "", runId = "", groupId = "" }) {
  const value = String(text || "").trim();
  if (!value) return null;
  const row = await readSession(sessionId);
  if (!row) return null;
  const seq = (Number(row.message_cursor) || 0) + 1;
  const at = stamp();
  await query(
    `INSERT INTO product_group_session_message (session_id, seq, role, text, kind, run_id, group_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [String(sessionId), seq, String(role || "assistant"), value, String(kind || ""), String(runId || ""), String(groupId || ""), at]
  );
  await query(
    "UPDATE product_group_session SET message_cursor = ?, updated_at = ? WHERE session_id = ?",
    [seq, at, String(sessionId)]
  );
  return seq;
}

export async function syncSession(sessionId, body = {}) {
  const row = await readSession(sessionId);
  if (!row) throw Object.assign(new Error("没有这个会话"), { status: 404 });
  if (row.status !== "active") throw Object.assign(new Error("会话已关闭"), { status: 409 });
  const groupId = String(body.groupId || row.group_id);
  const runId = String(body.runId || "");
  const events = Array.isArray(body.events) ? body.events : [];
  let cursor = Number(row.message_cursor) || 0;
  for (const event of events) {
    if (!event || typeof event !== "object") continue;
    const seq = await appendMessage(sessionId, {
      role: event.role || "assistant",
      text: event.text || "",
      kind: event.kind || "",
      runId: event.runId || runId,
      groupId: event.groupId || groupId
    });
    if (seq) cursor = seq;
  }
  const summary = Object.assign({}, json(row.summary_json), body.summary && typeof body.summary === "object" ? body.summary : {});
  if (body.lastIntent) summary.lastIntent = String(body.lastIntent);
  if (Array.isArray(body.focusFields)) summary.focusFields = body.focusFields.slice(0, 12).map(String);
  if (body.decisionCounts && typeof body.decisionCounts === "object") summary.decisionCounts = body.decisionCounts;
  if (Array.isArray(body.userOverridesSummary)) summary.userOverridesSummary = body.userOverridesSummary.slice(0, 30);
  const digest = String(body.draftDigest || row.draft_digest || "");
  await query(
    `UPDATE product_group_session
     SET draft_digest = ?, summary_json = ?, last_run_id = ?, updated_at = ?
     WHERE session_id = ?`,
    [digest, JSON.stringify(summary), runId || row.last_run_id || "", stamp(), String(sessionId)]
  );
  return getSession(sessionId);
}

export async function recordRunStart(sessionId, { runId, groupId, text, draftDigest }) {
  const row = await readSession(sessionId);
  if (!row) return null;
  const seq = await appendMessage(sessionId, {
    role: "user", text, kind: "user_message", runId, groupId
  });
  await query(
    `UPDATE product_group_session
     SET last_run_id = ?, draft_digest = ?, updated_at = ?
     WHERE session_id = ?`,
    [String(runId || ""), String(draftDigest || row.draft_digest || ""), stamp(), String(sessionId)]
  );
  return seq;
}

export async function recordRunResult(sessionId, { runId, groupId, proposalId, status, text, draftDigest, summary }) {
  const row = await readSession(sessionId);
  if (!row) return null;
  const seq = await appendMessage(sessionId, {
    role: "assistant",
    text,
    kind: status || "result",
    runId,
    groupId
  });
  const merged = Object.assign({}, json(row.summary_json), summary && typeof summary === "object" ? summary : {});
  merged.lastStatus = String(status || "");
  await query(
    `UPDATE product_group_session
     SET last_run_id = ?, last_proposal_id = ?, draft_digest = ?, summary_json = ?, updated_at = ?
     WHERE session_id = ?`,
    [
      String(runId || row.last_run_id || ""),
      String(proposalId || row.last_proposal_id || ""),
      String(draftDigest || row.draft_digest || ""),
      JSON.stringify(merged),
      stamp(),
      String(sessionId)
    ]
  );
  return seq;
}

export async function closeSession(sessionId) {
  const row = await readSession(sessionId);
  if (!row) throw Object.assign(new Error("没有这个会话"), { status: 404 });
  await query(
    "UPDATE product_group_session SET status = 'closed', updated_at = ? WHERE session_id = ?",
    [stamp(), String(sessionId)]
  );
  endRun(sessionId);
  return getSession(sessionId);
}

export async function readSessionMessages(sessionId, after = 0) {
  return query(
    `SELECT seq, role, text, kind, run_id AS runId, group_id AS groupId, created_at AS createdAt
     FROM product_group_session_message
     WHERE session_id = ? AND seq > ?
     ORDER BY seq`,
    [String(sessionId), Number(after) || 0]
  );
}

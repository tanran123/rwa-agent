/**
 * Session 权限矩阵：GET / messages / sync / close × owner / 非 owner / 匿名。
 *
 * 期望矩阵（安全目标）：
 *   GET      : owner 200 | 非 owner 403 | 匿名 403
 *   messages : owner 200 | 非 owner 403 | 匿名 403
 *   sync     : owner 200 | 非 owner 403 | 匿名 403 | scope 不匹配 409
 *   close    : owner 200 | 非 owner 403 | 匿名 403
 *
 * 注意"匿名"用例：请求不带 x-rwa-user 且 body 不带 owner。历史实现对空 owner
 * 一律放行（sessionOwnerMatches 的 `if (!owner) return true`），本矩阵专门锁这条。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { env } from "../../fixtures/env.js";
import { gate } from "../../fixtures/guard.js";
import { run, registerSession } from "../../fixtures/run.js";
import {
  apiHeaders, closeGroupSession, createGroupSession, fetchJson, getGroupSessionMessages
} from "../../fixtures/api.js";

const enabled = env.sessionTests;
const OTHER_OWNER = "qa-runner-other-" + run.runId;

const sessionPath = (id) => "/product-standard/group-sessions/" + encodeURIComponent(id);

async function ready(t) {
  if (!enabled) {
    t.skip("BLOCKED: 设置 QA_SESSION_TESTS=1 并准备好独立 QA 库后执行");
    return false;
  }
  const guard = await gate({ requireWriteSafe: true });
  if (!guard.ok) {
    t.skip(guard.skip);
    return false;
  }
  return true;
}

/** 建一个本轮会话并登记，返回 sessionId。 */
async function makeSession() {
  const created = await createGroupSession();
  registerSession(created.sessionId);
  assert.equal(created.owner, run.owner);
  return created.sessionId;
}

function expectStatus(promise, status, label) {
  return promise.then(
    () => assert.fail(label + "：期望 HTTP " + status + "，实际成功"),
    (error) => assert.equal(error.status, status, label + "：期望 " + status + "，实际 " + error.status)
  );
}

test("GET 会话：非 owner 与匿名都被拒绝", async (t) => {
  if (!(await ready(t))) return;
  const id = await makeSession();
  try {
    await expectStatus(
      fetchJson(sessionPath(id), { headers: { "x-rwa-user": OTHER_OWNER } }),
      403, "GET 非 owner"
    );
    await expectStatus(
      fetchJson(sessionPath(id), { headers: { "x-rwa-user": "" } }),
      403, "GET 匿名"
    );
  } finally {
    await closeGroupSession(id).catch(() => {});
  }
});

test("读取消息：非 owner 与匿名都被拒绝", async (t) => {
  if (!(await ready(t))) return;
  const id = await makeSession();
  try {
    await expectStatus(
      fetchJson(sessionPath(id) + "/messages", { headers: { "x-rwa-user": OTHER_OWNER } }),
      403, "messages 非 owner"
    );
    await expectStatus(
      fetchJson(sessionPath(id) + "/messages", { headers: { "x-rwa-user": "" } }),
      403, "messages 匿名"
    );
    // owner 自己应能读
    const own = await getGroupSessionMessages(id);
    assert.equal(own.sessionId, id);
  } finally {
    await closeGroupSession(id).catch(() => {});
  }
});

test("同步会话：非 owner 与匿名都被拒绝，scope 不匹配返回 409", async (t) => {
  if (!(await ready(t))) return;
  const id = await makeSession();
  const body = { version: env.version, family: env.family, groupId: env.group, events: [] };
  try {
    await expectStatus(
      fetchJson(sessionPath(id) + "/sync", {
        method: "POST",
        headers: { "x-rwa-user": OTHER_OWNER },
        body
      }),
      403, "sync 非 owner"
    );
    await expectStatus(
      fetchJson(sessionPath(id) + "/sync", {
        method: "POST",
        headers: { "x-rwa-user": "" },
        body
      }),
      403, "sync 匿名"
    );
    await expectStatus(
      fetchJson(sessionPath(id) + "/sync", {
        method: "POST",
        body: { ...body, groupId: "WRONG_GROUP" }
      }),
      409, "sync scope 不匹配"
    );
  } finally {
    await closeGroupSession(id).catch(() => {});
  }
});

test("关闭会话：非 owner 与匿名都被拒绝", async (t) => {
  if (!(await ready(t))) return;
  const id = await makeSession();
  try {
    await expectStatus(
      fetchJson(sessionPath(id) + "/close", {
        method: "POST",
        headers: { "x-rwa-user": OTHER_OWNER },
        body: {}
      }),
      403, "close 非 owner"
    );
    await expectStatus(
      fetchJson(sessionPath(id) + "/close", {
        method: "POST",
        headers: { "x-rwa-user": "" },
        body: {}
      }),
      403, "close 匿名"
    );
    // 会话仍应处于 active
    const still = await fetchJson(sessionPath(id));
    assert.equal(still.status, "active");
  } finally {
    await closeGroupSession(id).catch(() => {});
  }
});

test("场景6：requester 为空访问【无主】会话，保持兼容放行", async (t) => {
  if (!(await ready(t))) return;

  // 用本轮唯一的 groupId 造一条无主会话，避免与任何既有 owner='' 会话复用。
  const groupId = "QA-OWNERLESS-" + run.runId;
  const created = await fetchJson("/product-standard/group-sessions", {
    method: "POST",
    headers: { "x-rwa-user": "" },
    body: { version: env.version, family: env.family, groupId }
  });
  assert.match(created.sessionId, /^SESS-/);
  assert.equal(created.owner, "", "无主会话的 owner 应为空字符串");
  assert.equal(created.createdAt, created.updatedAt, "应为本轮新建，而非复用既有无主会话");
  registerSession(created.sessionId);

  try {
    // 兼容分支：owner 为空时，空 requester 仍可读。
    const anonymousRead = await fetchJson(sessionPath(created.sessionId), {
      headers: { "x-rwa-user": "" }
    });
    assert.equal(anonymousRead.sessionId, created.sessionId);
    assert.equal(anonymousRead.owner, "");
  } finally {
    // 只有本轮创建的无主会话才关闭（registerSession 已登记）。
    await fetchJson(sessionPath(created.sessionId) + "/close", {
      method: "POST",
      headers: { "x-rwa-user": "" },
      body: {}
    }).catch(() => {});
  }
});

test("场景7：不存在或非法 Session ID 返回 404，不泄露他人会话", async (t) => {
  if (!(await ready(t))) return;

  const missing = "SESS-QA-NOT-EXIST-" + run.runId;
  await expectStatus(fetchJson(sessionPath(missing)), 404, "GET 不存在的会话");
  await expectStatus(fetchJson(sessionPath(missing) + "/messages"), 404, "messages 不存在的会话");
  await expectStatus(fetchJson(sessionPath(missing) + "/sync", {
    method: "POST",
    body: { version: env.version, family: env.family, groupId: env.group, events: [] }
  }), 404, "sync 不存在的会话");
  await expectStatus(fetchJson(sessionPath(missing) + "/close", {
    method: "POST",
    body: {}
  }), 404, "close 不存在的会话");
});

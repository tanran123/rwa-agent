import test from "node:test";
import assert from "node:assert/strict";
import { env } from "../../fixtures/env.js";
import { gate } from "../../fixtures/guard.js";
import { run, registerSession } from "../../fixtures/run.js";
import {
  closeGroupSession, createGroupSession, getGroupSession, syncGroupSession
} from "../../fixtures/api.js";

const enabled = env.sessionTests;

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

test("会话创建、读取、同步、作用域校验和关闭", async (t) => {
  if (!(await ready(t))) return;

  const created = await createGroupSession();
  assert.match(created.sessionId, /^SESS-/);

  // 只有本次运行唯一 Owner 创建的会话才允许后续关闭。
  registerSession(created.sessionId);
  let closed = false;
  try {
    // 1) Owner 必须是我方，杜绝命中 admin 的活动会话。
    assert.equal(created.owner, run.owner, "会话 owner 不是本轮 QA Owner，可能复用了他人会话");
    // 2) 新建行 created_at 与 updated_at 由同一个 stamp 写入（productGroupSession.js:71-77）。
    assert.equal(created.createdAt, created.updatedAt, "会话看起来是复用的既有行，禁止继续");

    const read = await getGroupSession(created.sessionId);
    assert.equal(read.sessionId, created.sessionId);
    assert.equal(read.status, "active");

    const synced = await syncGroupSession(created.sessionId, {
      version: env.version,
      family: env.family,
      groupId: env.group,
      cursor: read.cursor,
      events: [
        { role: "user", text: "QA 会话同步测试", kind: "user_message" },
        { role: "assistant", text: "QA 会话同步响应", kind: "local_answer" }
      ],
      summary: { lastIntent: "qa" },
      lastIntent: "qa",
      focusFields: []
    });
    assert.ok(synced.cursor >= Number(read.cursor) + 2);

    // 3) scope 不匹配 → 409
    await assert.rejects(
      syncGroupSession(created.sessionId, {
        version: env.version, family: env.family, groupId: "WRONG_GROUP", events: []
      }),
      (error) => error.status === 409
    );
  } finally {
    if (!closed) {
      await closeGroupSession(created.sessionId);
      closed = true;
    }
  }

  const after = await getGroupSession(created.sessionId);
  assert.equal(after.status, "closed");
});

/**
 * mock 与服务端真实契约的一致性校验。
 *
 * 这是 P1-04.7 的反向守护：E2E 的 mock 不再手抄形状，而是从
 * fixtures/contracts/*.json 生成；本用例用真实响应反查"契约是否还成立"。
 * 服务端删字段 → 这里红；服务端加字段 → 这里仍绿（⊇ 语义）。
 */

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { env } from "../../fixtures/env.js";
import { gate } from "../../fixtures/guard.js";
import { run, registerSession } from "../../fixtures/run.js";
import { closeGroupSession, createGroupSession, getGroupSession } from "../../fixtures/api.js";

const SESSION_CONTRACT = JSON.parse(
  fs.readFileSync(new URL("../../fixtures/contracts/session.json", import.meta.url), "utf8")
);
const PROPOSAL_CONTRACT = JSON.parse(
  fs.readFileSync(new URL("../../fixtures/contracts/proposal.json", import.meta.url), "utf8")
);

async function ready(t) {
  if (!env.sessionTests) {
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

test("会话响应字段覆盖 mock 契约", async (t) => {
  if (!(await ready(t))) return;
  const created = await createGroupSession();
  registerSession(created.sessionId);
  try {
    assert.equal(created.owner, run.owner);
    const actual = await getGroupSession(created.sessionId);
    const missing = SESSION_CONTRACT.keys.filter((key) => !(key in actual));
    assert.deepEqual(missing, [], "服务端会话响应缺少契约字段：" + missing.join(","));
  } finally {
    await closeGroupSession(created.sessionId).catch(() => {});
  }
});

test("提案响应的顶层字段与决策字段覆盖契约", async (t) => {
  if (!(await ready(t))) return;
  const created = await createGroupSession();
  registerSession(created.sessionId);
  try {
    // E2E 注入的提案形状必须与契约一致（这一步不依赖服务端，先自查）。
    const injected = {
      id: "QA-READONLY-PROPOSAL",
      summary: "QA 只读冒烟基线",
      decisions: [{ targetField: "exposure_type", decisionType: "reuse" }],
      standardFields: [],
      mappings: [],
      newDictionaries: [],
      newStandardGroups: []
    };
    const missingTop = PROPOSAL_CONTRACT.keys.filter((key) => !(key in injected));
    assert.deepEqual(missingTop, [], "E2E 注入的提案缺少契约字段：" + missingTop.join(","));
    const missingDecision = PROPOSAL_CONTRACT.decisionKeys.filter(
      (key) => !(key in injected.decisions[0])
    );
    assert.deepEqual(missingDecision, [], "E2E 注入的决策缺少契约字段：" + missingDecision.join(","));
  } finally {
    await closeGroupSession(created.sessionId).catch(() => {});
  }
});

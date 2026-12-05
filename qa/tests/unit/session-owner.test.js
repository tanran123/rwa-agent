/**
 * 会话归属判定的语义锁定。
 *
 * 这是 P0-02 的核心安全边界：有主会话必须匹配 requester，空 requester 不再放行；
 * 无主会话（旧客户端自动补的）维持兼容。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { sessionOwnerMatches } from "../../../server/src/sessionOwner.js";

test("会话归属：同 owner 放行", () => {
  assert.equal(sessionOwnerMatches({ owner: "qa-runner-A" }, "qa-runner-A"), true);
});

test("会话归属：不同 owner 拒绝", () => {
  assert.equal(sessionOwnerMatches({ owner: "qa-runner-A" }, "qa-runner-B"), false);
});

test("会话归属：空 requester 不再放行有主会话", () => {
  // 历史实现 `if (!owner) return true` 会让任何人读写他人会话，这是被修掉的洞。
  assert.equal(sessionOwnerMatches({ owner: "qa-runner-A" }, ""), false);
  assert.equal(sessionOwnerMatches({ owner: "qa-runner-A" }, undefined), false);
});

test("会话归属：无主会话维持兼容", () => {
  assert.equal(sessionOwnerMatches({ owner: "" }, ""), true);
  assert.equal(sessionOwnerMatches({ owner: "" }, "anyone"), true);
  assert.equal(sessionOwnerMatches({}, "anyone"), true);
});

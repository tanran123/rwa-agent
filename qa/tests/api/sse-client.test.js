/**
 * 对「产品前端 SSE 解析器」的测试（client/src/api/sse.js）。
 *
 * 前端没有浏览器依赖，所以可以在 Node 里直接 import。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createSSEParser, parseSSEFrame } from "../../../client/src/api/sse.js";
import { FRAMES, normalize } from "../../fixtures/sse-frames.js";

function run(chunks) {
  const events = [];
  const parser = createSSEParser((frame) => events.push(frame));
  for (const chunk of chunks) parser.push(chunk);
  parser.flush();
  return events.map(normalize);
}

for (const item of FRAMES) {
  test("前端 SSE：" + item.name, () => {
    assert.deepEqual(run(item.chunks), item.expect);
  });
}

test("前端 SSE：parseSSEFrame 对无 data 帧返回 null", () => {
  assert.equal(parseSSEFrame(": ping"), null);
  assert.equal(parseSSEFrame("event: status"), null);
});

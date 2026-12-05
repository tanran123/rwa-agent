/**
 * 对「产品服务端 SSE 解析器」的测试。
 *
 * 这与 sse.test.js 的区别：sse.test.js 测的是 qa/fixtures/sse.js（测试自己的实现），
 * 本文件测的是 server/src/sse.js —— 也就是真正把上游数据切帧给业务用的那份代码。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createSSEFrameParser, parseSSEFrame } from "../../../server/src/sse.js";
import { FRAMES, normalize } from "../../fixtures/sse-frames.js";

function run(chunks) {
  const events = [];
  const parser = createSSEFrameParser((frame) => events.push(frame));
  for (const chunk of chunks) parser.push(chunk);
  parser.flush();
  return events.map(normalize);
}

for (const item of FRAMES) {
  test("服务端 SSE：" + item.name, () => {
    assert.deepEqual(run(item.chunks), item.expect);
  });
}

test("服务端 SSE：parseSSEFrame 对无 data 帧返回 null", () => {
  assert.equal(parseSSEFrame(": ping"), null);
  assert.equal(parseSSEFrame("event: status"), null);
});

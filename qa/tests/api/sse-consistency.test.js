/**
 * 三方一致性：服务端解析器、前端解析器、QA 夹具解析器对同一组帧必须给出相同结果。
 *
 * 这条用例的价值不在"某一份实现对不对"，而在"三份实现不会悄悄漂移"。
 * 任何一份被改动而另外两份没跟上，这里就会红。
 */

import test from "node:test";
import assert from "node:assert/strict";
import { createSSEFrameParser } from "../../../server/src/sse.js";
import { createSSEParser } from "../../../client/src/api/sse.js";
import { parseSSE } from "../../fixtures/sse.js";
import { FRAMES, normalize } from "../../fixtures/sse-frames.js";

function fromServer(chunks) {
  const events = [];
  const parser = createSSEFrameParser((frame) => events.push(frame));
  for (const chunk of chunks) parser.push(chunk);
  parser.flush();
  return events.map(normalize);
}

function fromClient(chunks) {
  const events = [];
  const parser = createSSEParser((frame) => events.push(frame));
  for (const chunk of chunks) parser.push(chunk);
  parser.flush();
  return events.map(normalize);
}

async function fromHarness(chunks) {
  const encoder = new TextEncoder();
  const response = new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  }), { headers: { "content-type": "text/event-stream" } });
  const events = [];
  for await (const event of parseSSE(response)) events.push(event);
  return events.map(normalize);
}

for (const item of FRAMES) {
  test("三方一致：" + item.name, async () => {
    const server = fromServer(item.chunks);
    const client = fromClient(item.chunks);
    const harness = await fromHarness(item.chunks);

    assert.deepEqual(client, server, "前端与服务端解析结果不一致");
    assert.deepEqual(harness, server, "QA 夹具与产品实现不一致");
    assert.deepEqual(server, item.expect, "与夹具期望不一致");
  });
}

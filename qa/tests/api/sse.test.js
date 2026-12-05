import test from "node:test";
import assert from "node:assert/strict";
import { parseSSE, summarizeEvents } from "../../fixtures/sse.js";

function responseFromChunks(chunks) {
  const encoder = new TextEncoder();
  return new Response(new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    }
  }), { headers: { "content-type": "text/event-stream" } });
}

test("SSE 解析事件顺序与完整性", async () => {
  const frames = [
    "event: status\ndata: {\"stage\":\"preparing\"}\n\n",
    "event: intent\ndata: {\"intent\":{\"type\":\"answer\"}}\n\n",
    "event: token\ndata: {\"text\":\"## 结论\"}\n\n",
    "event: result\ndata: {\"status\":\"completed\",\"message\":\"完成\"}\n\n"
  ];
  const events = [];
  for await (const event of parseSSE(responseFromChunks(frames))) events.push(event);
  assert.deepEqual(events.map((event) => event.event), ["status", "intent", "token", "result"]);
  assert.equal(events[3].data.status, "completed");
  assert.deepEqual(summarizeEvents(events), { status: 1, intent: 1, token: 1, result: 1 });
});

test("SSE 支持跨 chunk 分帧和多行 data", async () => {
  const response = responseFromChunks([
    "event: token\ndata: {\"text\":\"第一",
    "段\"}\n\nevent: status\ndata: {\"stage\":\"answering\"}\n\n"
  ]);
  const events = [];
  for await (const event of parseSSE(response)) events.push(event);
  assert.equal(events.length, 2);
  assert.equal(events[0].data.text, "第一段");
});

test("SSE 错误事件可被识别", async () => {
  const response = responseFromChunks(["event: error\ndata: {\"error\":\"上游超时\"}\n\n"]);
  const events = [];
  for await (const event of parseSSE(response)) events.push(event);
  assert.equal(events[0].event, "error");
  assert.equal(events[0].data.error, "上游超时");
});

test("SSE 注释/心跳不产生业务事件", async () => {
  const response = responseFromChunks([": ping\n\n", "event: status\ndata: {\"stage\":\"preparing\"}\n\n"]);
  const events = [];
  for await (const event of parseSSE(response)) events.push(event);
  assert.equal(events.length, 1);
  assert.equal(events[0].event, "status");
});

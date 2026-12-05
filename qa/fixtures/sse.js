/**
 * SSE 解析与留痕。只处理标准 event/data 帧，保留原始帧用于报告。
 */
export async function* parseSSE(response) {
  if (!response.body) throw new Error("响应没有可读流");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const parseFrame = (frame) => {
    let event = "message";
    const data = [];
    const rawLines = frame.split("\n");
    for (const line of rawLines) {
      if (line.startsWith("event:")) event = line.slice(6).trim();
      else if (line.startsWith("data:")) data.push(line.slice(5).trim());
      // 以 ":" 开头的是 SSE 注释/心跳，不进入事件数据。
    }
    if (!data.length) return null;
    const raw = data.join("\n");
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch { parsed = { text: raw }; }
    return { event, data: parsed, raw, frame };
  };
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let index = buffer.indexOf("\n\n");
    while (index >= 0) {
      const frame = buffer.slice(0, index);
      buffer = buffer.slice(index + 2);
      if (frame.trim()) {
        const event = parseFrame(frame);
        if (event) yield event;
      }
      index = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) {
    const event = parseFrame(buffer);
    if (event) yield event;
  }
}

export async function collectSSE(response, { onEvent } = {}) {
  const events = [];
  for await (const event of parseSSE(response)) {
    events.push(event);
    if (onEvent) onEvent(event);
  }
  return events;
}

export function summarizeEvents(events) {
  const counts = {};
  for (const event of events) counts[event.event] = (counts[event.event] || 0) + 1;
  return counts;
}

export function findFirst(events, name) {
  return events.find((event) => event.event === name) || null;
}

export function findLast(events, name) {
  return [...events].reverse().find((event) => event.event === name) || null;
}

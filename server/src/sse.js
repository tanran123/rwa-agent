/**
 * SSE 帧解析（服务端）。
 *
 * 从 productGroupWorkflow.js 原样抽出，逻辑一字未改，便于：
 *  1. 让 QA 直接对产品实现做测试，而不是测 QA 自己抄的一份；
 *  2. 客户端/服务端/测试三方对同一组帧做一致性校验。
 *
 * 本模块不得 import db.js 或任何带副作用的模块。
 */

/**
 * 解析单个 SSE 帧。
 * @param {string} frame 不含结尾空行的帧文本
 * @returns {{event: string, payload: any}|null} 没有 data 行时返回 null（心跳/注释帧）
 */
export function parseSSEFrame(frame) {
  let event = "message";
  const data = [];
  String(frame || "").split("\n").forEach((line) => {
    if (line.startsWith("event:")) event = line.slice(6).trim();
    else if (line.startsWith("data:")) data.push(line.slice(5).trim());
    // 以 ":" 开头的是 SSE 注释/心跳，不进入业务数据。
  });
  if (!data.length) return null;
  const raw = data.join("\n");
  let payload = null;
  try {
    payload = JSON.parse(raw);
  } catch {
    payload = { text: raw };
  }
  return { event, payload };
}

/**
 * 增量分帧器：push 文本块，按空行切帧并回调。
 * @param {(frame: {event: string, payload: any}) => void} onEvent
 */
export function createSSEFrameParser(onEvent) {
  let buffer = "";
  const emit = (frame) => {
    const parsed = parseSSEFrame(frame);
    if (parsed) onEvent(parsed);
  };
  return {
    push(chunk) {
      buffer += String(chunk || "");
      let index = buffer.indexOf("\n\n");
      while (index >= 0) {
        const frame = buffer.slice(0, index);
        buffer = buffer.slice(index + 2);
        if (frame.trim()) emit(frame);
        index = buffer.indexOf("\n\n");
      }
    },
    flush() {
      if (buffer.trim()) emit(buffer);
      buffer = "";
    }
  };
}

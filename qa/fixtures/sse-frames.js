/**
 * SSE 帧夹具：服务端、前端与测试夹具三方共用同一组输入。
 *
 * 每个用例给出 chunks（模拟网络分块）与期望的事件序列。
 * 期望只写"事件名 + 关键字段"，避免把实现细节抄成预期。
 */

export const FRAMES = [
  {
    name: "基础帧：event + JSON data",
    chunks: ["event: status\ndata: {\"stage\":\"preparing\"}\n\n"],
    expect: [{ event: "status", stage: "preparing" }]
  },
  {
    name: "多行 data 拼成一个 JSON",
    chunks: ["event: token\ndata: {\"text\":\ndata: \"你好\"}\n\n"],
    expect: [{ event: "token", text: "你好" }]
  },
  {
    name: "跨 chunk 分帧",
    chunks: ["event: token\ndata: {\"text\":\"第一", "段\"}\n\nevent: status\ndata: {\"stage\":\"answering\"}\n\n"],
    expect: [{ event: "token", text: "第一段" }, { event: "status", stage: "answering" }]
  },
  {
    name: "注释/心跳不产生业务事件",
    chunks: [": ping\n\n", "event: status\ndata: {\"stage\":\"preparing\"}\n\n"],
    expect: [{ event: "status", stage: "preparing" }]
  },
  {
    name: "非 JSON data 退化为 text",
    chunks: ["event: note\ndata: 纯文本\n\n"],
    expect: [{ event: "note", text: "纯文本" }]
  },
  {
    name: "event 后无空格",
    chunks: ["event:status\ndata:{\"ok\":true}\n\n"],
    expect: [{ event: "status", ok: true }]
  },
  {
    name: "data 前有空格",
    chunks: ["event: status\ndata:   {\"ok\":1}\n\n"],
    expect: [{ event: "status", ok: 1 }]
  },
  {
    name: "多个连续帧",
    chunks: ["event: a\ndata: {\"n\":1}\n\nevent: b\ndata: {\"n\":2}\n\n"],
    expect: [{ event: "a", n: 1 }, { event: "b", n: 2 }]
  },
  {
    name: "结尾没有空行（靠 flush 收尾）",
    chunks: ["event: result\ndata: {\"status\":\"completed\"}"],
    expect: [{ event: "result", status: "completed" }]
  },
  {
    name: "JSON 数组载荷",
    chunks: ["event: list\ndata: [1,2,3]\n\n"],
    expect: [{ event: "list", array: [1, 2, 3] }]
  },
  {
    name: "空 data 行仍算一个帧",
    chunks: ["event: blank\ndata:\n\n"],
    expect: [{ event: "blank", text: "" }]
  },
  {
    name: "CRLF 换行：三方行为一致",
    // 三份实现都按 "\n\n" 切帧，所以 CRLF 帧不会被切成独立帧，而是整体留到 flush。
    // 但每行的 trim() 会去掉行尾 \r，因此 JSON 仍能正常解析。
    // 这里锁定"三方一致"这一事实；注意若上游改发连续 CRLF 帧，多帧会被并成一帧。
    chunks: ["event: crlf\r\ndata: {\"ok\":true}\r\n\r\n"],
    expect: [{ event: "crlf", ok: true }]
  }
];

/** 把 parseSSEFrame 的输出压平成可比较的形状。 */
export function normalize(frame) {
  const payload = frame.payload !== undefined ? frame.payload : frame.data;
  const base = { event: frame.event };
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    if (Array.isArray(payload)) return { ...base, array: payload };
    const copy = { ...payload };
    // 只保留事件名 + 载荷字段，避免实现细节混进预期
    if (copy.text !== undefined && Object.keys(copy).length === 1) return { ...base, text: copy.text };
    return { ...base, ...copy };
  }
  if (Array.isArray(payload)) return { ...base, array: payload };
  if (typeof payload === "string") return { ...base, text: payload };
  return base;
}

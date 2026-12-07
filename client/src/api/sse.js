/**
 * SSE 帧解析（前端）。
 *
 * 从 client/src/api/product.js 的两处重复闭包原样抽出，行为不变，便于：
 *  1. QA 直接对产品实现做测试；
 *  2. 与服务端、测试夹具做三方一致性校验。
 *
 * 本模块不得依赖浏览器 API、request.js、@/utils/auth 或 import.meta，
 * 否则 Node 侧无法直接 import 做测试。
 */

/**
 * @param {string} frame 不含结尾空行的帧文本
 * @returns {{event: string, payload: any}|null}
 */
export function parseSSEFrame(frame) {
  let event = 'message'
  const data = []
  String(frame || '').split('\n').forEach((line) => {
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data.push(line.slice(5).trim())
    // 以 ':' 开头的是注释/心跳，不进入业务数据。
  })
  if (!data.length) return null
  const raw = data.join('\n')
  let payload = null
  try {
    payload = JSON.parse(raw)
  } catch {
    payload = { text: raw }
  }
  return { event, payload }
}

/**
 * @param {(frame: {event: string, payload: any}) => void} onEvent
 */
export function createSSEParser(onEvent) {
  let buffer = ''
  const emit = (frame) => {
    const parsed = parseSSEFrame(frame)
    if (parsed) onEvent(parsed)
  }
  return {
    push(text) {
      buffer += String(text || '')
      let index = buffer.indexOf('\n\n')
      while (index >= 0) {
        const frame = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        if (frame.trim()) emit(frame)
        index = buffer.indexOf('\n\n')
      }
    },
    flush() {
      if (buffer.trim()) emit(buffer)
      buffer = ''
    }
  }
}

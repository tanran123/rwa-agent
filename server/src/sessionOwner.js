/**
 * 会话归属判定（纯函数，无 IO、无数据库依赖）。
 *
 * 单独成文件是为了让 QA 的单测可以直接 import，而不用把 server/src/db.js
 * 的连接池一起拉进来（那会持有事件循环，导致 node:test 无法退出）。
 */

/**
 * @param {{owner?: string}|null} session 会话行或格式化后的会话
 * @param {string} owner 请求方身份（x-rwa-user）
 * @returns {boolean} 是否允许访问
 */
export function sessionOwnerMatches(session, owner) {
  const sessionOwner = String((session && session.owner) || "");
  const requester = String(owner || "");
  // 无主会话（旧客户端自动补的会话）维持兼容；有主会话必须匹配，
  // 空 requester 不再放行，否则任何人都能读写别人的会话。
  if (!sessionOwner) return true;
  return sessionOwner === requester;
}

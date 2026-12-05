#!/usr/bin/env node
/** 只读探针：确认 QA 栈身份正确。 */
const KOA = process.env.QA_API_BASE_URL || 'http://127.0.0.1:8781/api'
const FLASK = process.env.QA_AGENT_BASE_URL || 'http://127.0.0.1:8767'
const SAFE_DB = /(^|_)(qa|test|ci)($|_)/i

async function get(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) })
    const text = await response.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
    return { reachable: true, status: response.status, data }
  } catch (error) {
    return { reachable: false, status: 0, error: error.message }
  }
}

const [koa, flask] = await Promise.all([get(KOA + '/health/qa'), get(FLASK + '/health/qa')])
const problems = []
if (!koa.reachable) problems.push('Koa 不可达：' + koa.error)
else {
  if (koa.data?.app !== 'koa') problems.push('Koa 探针 app 不是 koa')
  const db = String(koa.data?.db || '')
  if (!db) problems.push('Koa 未报告数据库名')
  else if (db === 'rwa' || !SAFE_DB.test(db)) problems.push('Koa 连接的库不是独立测试库：' + db)
}
if (!flask.reachable) problems.push('Flask 不可达：' + flask.error)
else {
  if (flask.data?.app !== 'flask') problems.push('Flask 探针 app 不是 flask')
  for (const key of ['output', 'runtime', 'traces', 'workbooks']) {
    const value = String(flask.data?.[key] || '')
    if (!value.includes('/qa/.runtime/')) problems.push('Flask 的 ' + key + ' 不在 qa/.runtime 内：' + value)
  }
}

console.log(JSON.stringify({ koa, flask, problems }, null, 2))
process.exit(problems.length ? 1 : 0)

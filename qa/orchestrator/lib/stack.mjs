import path from 'node:path'
import { spawn } from 'node:child_process'
import { sleep } from './util.mjs'

const SAFE_DB = /(^|_)(qa|test|ci)($|_)/i

async function getJson(url, timeoutMs = 2500) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
    const text = await response.text()
    let data = null
    try { data = text ? JSON.parse(text) : null } catch { data = { raw: text } }
    return { reachable: true, status: response.status, data }
  } catch (error) {
    return { reachable: false, status: 0, error: error.message }
  }
}

export async function probeStack(env = {}) {
  const api = (env.QA_API_BASE_URL || 'http://127.0.0.1:8781/api').replace(/\/$/, '')
  const agent = (env.QA_AGENT_BASE_URL || 'http://127.0.0.1:8767').replace(/\/$/, '')
  const [koa, flask] = await Promise.all([getJson(api + '/health/qa'), getJson(agent + '/health/qa')])
  return { koa, flask, anyReachable: koa.reachable || flask.reachable }
}

export function stackProblems(probe, worktree) {
  const problems = []
  if (!probe.koa.reachable) problems.push('Koa 不可达')
  else if (probe.koa.data?.app !== 'koa') problems.push('Koa 探针 app 不是 koa')
  else {
    const db = String(probe.koa.data?.db || '')
    if (!db) problems.push('Koa 未报告数据库')
    else if (db === 'rwa' || !SAFE_DB.test(db)) problems.push('Koa 连接的库不是独立测试库：' + db)
  }
  const runtime = path.join(worktree, 'qa', '.runtime')
  if (!probe.flask.reachable) problems.push('Flask 不可达')
  else if (probe.flask.data?.app !== 'flask') problems.push('Flask 探针 app 不是 flask')
  else {
    for (const key of ['output', 'runtime', 'traces', 'workbooks']) {
      const value = String(probe.flask.data?.[key] || '')
      if (!value.startsWith(runtime + path.sep) && value !== runtime) {
        problems.push('Flask 的 ' + key + ' 不属于当前 Worktree：' + value)
      }
    }
  }
  return problems
}

function runScript(script, args, { cwd, env, timeoutMs = 200000, log = () => {} }) {
  return new Promise((resolve) => {
    const child = spawn('bash', [script, ...args], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const timer = setTimeout(() => {
      try { child.kill('SIGTERM') } catch { /* ignore */ }
    }, timeoutMs)
    child.stdout.on('data', (chunk) => { const text = chunk.toString(); output += text; log(text.trimEnd()) })
    child.stderr.on('data', (chunk) => { const text = chunk.toString(); output += text; log(text.trimEnd()) })
    child.on('error', (error) => { clearTimeout(timer); resolve({ code: -1, output, error: error.message }) })
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? -1, output }) })
  })
}

export async function ensureStack({ root, worktree, env, log = () => {} }) {
  const probe = await probeStack(env)
  if (probe.anyReachable) {
    const problems = stackProblems(probe, worktree)
    if (!problems.length) return { started: false, probe, problems }
    throw new Error('QA 栈已被其他实例占用或未隔离：\n- ' + problems.join('\n- ') + '\n请先停止其他 QA 栈。')
  }

  const script = path.join(worktree, 'qa', 'scripts', 'start-qa-stack.sh')
  log('启动 QA 栈：' + script)
  const childEnv = {
    ...process.env,
    ...env,
    QA_ENV_FILE: env.QA_ENV_FILE,
    QA_PYTHON_BIN: env.QA_PYTHON_BIN,
    QA_AGENT_ENV_FILE: env.QA_AGENT_ENV_FILE || path.join(root, '.env'),
  }
  const result = await runScript(script, ['--with-web'], { cwd: path.join(worktree, 'qa'), env: childEnv, log })
  if (result.code !== 0) throw new Error('QA 栈启动失败（exit ' + result.code + '）：\n' + result.output.slice(-2000))

  const after = await probeStack(env)
  const problems = stackProblems(after, worktree)
  if (problems.length) throw new Error('QA 栈启动后身份校验失败：\n- ' + problems.join('\n- '))
  return { started: true, probe: after, problems: [] }
}

export async function stopStack({ worktree, log = () => {} }) {
  const script = path.join(worktree, 'qa', 'scripts', 'stop-qa-stack.sh')
  return runScript(script, [], { cwd: path.join(worktree, 'qa'), env: process.env, log, timeoutMs: 30000 })
}

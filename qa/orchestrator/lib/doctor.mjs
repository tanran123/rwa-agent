import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { qaDir, qaWorktreePath, evidenceRoot, storePath, lockPath } from './paths.mjs'
import { git } from './git.mjs'
import { listWorktrees, worktreeStatus } from './worktree.mjs'
import { lockInfo } from './lock.mjs'

const SAFE_DB = /(^|_)(qa|test|ci)($|_)/i

async function getJson(url, timeoutMs = 3000) {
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

function ok(name, detail) { return { name, status: 'PASS', detail } }
function fail(name, detail) { return { name, status: 'FAIL', detail } }
function warn(name, detail) { return { name, status: 'WARN', detail } }
function skip(name, detail) { return { name, status: 'SKIP', detail } }

export async function runDoctor({ root, repair = false } = {}) {
  const results = []

  const major = Number(process.versions.node.split('.')[0])
  results.push(major >= 18 ? ok('node', process.version) : fail('node', '需要 Node >= 18，当前 ' + process.version))

  let head = ''
  try {
    head = git(['rev-parse', 'HEAD'], { cwd: root }).stdout.trim()
    results.push(ok('git', 'HEAD ' + head.slice(0, 12)))
  } catch (error) {
    results.push(fail('git', error.message))
  }

  const tracked = git(['ls-files', 'qa'], { cwd: root, allowFail: true })
  const trackedCount = tracked.stdout.split('\n').filter(Boolean).length
  results.push(trackedCount > 0 ? ok('qa-tracked', trackedCount + ' 个文件') : fail('qa-tracked', 'qa/ 未纳入 Git'))

  const worktree = qaWorktreePath(root)
  const status = worktreeStatus(root, worktree)
  if (status.exists) results.push(ok('qa-worktree', worktree + ' @ ' + String(status.head || '').slice(0, 12)))
  else if (fs.existsSync(path.dirname(worktree))) results.push(ok('qa-worktree', '未创建；父目录可写：' + path.dirname(worktree)))
  else results.push(fail('qa-worktree', '父目录不存在：' + path.dirname(worktree)))

  const envFile = process.env.QA_ENV_FILE || path.join(qaDir(root), '.env.qa')
  results.push(fs.existsSync(envFile) ? ok('env-file', envFile) : fail('env-file', '缺少 .env.qa（或 QA_ENV_FILE）：' + envFile))

  const koa = await getJson((process.env.QA_API_BASE_URL || 'http://127.0.0.1:8781/api') + '/health/qa')
  if (!koa.reachable) results.push(warn('koa-health', '不可达（先运行 stack start）'))
  else if (!koa.data || koa.data.app !== 'koa') results.push(fail('koa-health', '探针 app 不是 koa'))
  else {
    const db = String(koa.data.db || '')
    if (!db) results.push(fail('koa-health', '未报告数据库名'))
    else if (db === 'rwa' || !SAFE_DB.test(db)) results.push(fail('koa-health', '库名不是独立测试库：' + db))
    else results.push(ok('koa-health', 'db=' + db + ' readOnly=' + koa.data.readOnly))
  }

  const flask = await getJson((process.env.QA_AGENT_BASE_URL || 'http://127.0.0.1:8767') + '/health/qa')
  if (!flask.reachable) results.push(warn('flask-health', '不可达（先运行 stack start）'))
  else if (!flask.data || flask.data.app !== 'flask') results.push(fail('flask-health', '探针 app 不是 flask'))
  else {
    const problems = ['output', 'runtime', 'traces', 'workbooks'].filter((key) => !String(flask.data[key] || '').includes('/qa/.runtime/'))
    results.push(problems.length ? fail('flask-health', '路径不在 qa/.runtime：' + problems.join(',')) : ok('flask-health', 'runtime 已隔离'))
  }

  const claude = spawnSync('claude', ['--version'], { encoding: 'utf8', timeout: 15000 })
  results.push(claude.status === 0 ? ok('claude-cli', String(claude.stdout || '').trim()) : fail('claude-cli', '找不到 claude CLI'))

  const pluginDir = path.join(qaDir(root), 'claude', 'plugin')
  const validate = spawnSync('claude', ['plugin', 'validate', pluginDir], { encoding: 'utf8', timeout: 60000, cwd: root })
  const validateText = String(validate.stdout || '') + String(validate.stderr || '')
  results.push(validate.status === 0 && /Validation passed/.test(validateText)
    ? ok('claude-plugin', 'validate passed')
    : fail('claude-plugin', validateText.split('\n').slice(-3).join(' ').trim() || 'validate failed'))

  const hookFiles = ['guard-paths.mjs', 'audit-tool.mjs', 'session-facts.mjs'].map((name) => path.join(qaDir(root), 'claude', 'hooks', name))
  const missingHooks = hookFiles.filter((file) => !fs.existsSync(file))
  results.push(missingHooks.length ? fail('hooks', '缺少：' + missingHooks.join(', ')) : ok('hooks', hookFiles.length + ' 个'))

  for (const name of ['settings.qa.json', 'settings.interactive.json', 'policy.json', 'agents.json']) {
    const file = path.join(qaDir(root), 'claude', name)
    try {
      JSON.parse(fs.readFileSync(file, 'utf8'))
    } catch (error) {
      results.push(fail('json:' + name, error.message))
    }
  }

  const agentsCheck = spawnSync(process.execPath, [path.join(qaDir(root), 'claude', 'scripts', 'build-agents.mjs'), '--check'], {
    encoding: 'utf8', cwd: root, timeout: 15000,
  })
  results.push(agentsCheck.status === 0 ? ok('agents.json', String(agentsCheck.stdout || '').trim()) : fail('agents.json', String(agentsCheck.stderr || '').trim()))

  const store = storePath(root)
  try {
    const data = JSON.parse(fs.readFileSync(store, 'utf8'))
    results.push(ok('store', 'schema ' + data.schemaVersion + ' @ ' + store))
  } catch (error) {
    results.push(fail('store', error.message))
  }

  const evidence = evidenceRoot(root)
  try {
    fs.mkdirSync(evidence, { recursive: true })
    results.push(ok('evidence-root', evidence))
  } catch (error) {
    results.push(fail('evidence-root', error.message))
  }

  const lock = lockPath(root)
  const currentLock = lockInfo(lock)
  if (!currentLock) results.push(ok('task-lock', '空闲'))
  else if (repair && !isAlive(currentLock.pid)) {
    fs.rmSync(lock, { force: true })
    results.push(ok('task-lock', '已清理残留锁（PID ' + currentLock.pid + '）'))
  } else {
    results.push(warn('task-lock', '被占用：PID ' + currentLock.pid + '（' + currentLock.at + '）'))
  }

  const failed = results.filter((item) => item.status === 'FAIL')
  return { results, ok: failed.length === 0 }
}

function isAlive(pid) {
  try {
    process.kill(Number(pid), 0)
    return true
  } catch {
    return false
  }
}

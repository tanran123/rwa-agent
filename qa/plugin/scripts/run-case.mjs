import fs from 'node:fs'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadStore, mutateStore } from '../src/store.mjs'
import { resolveApprovedCase } from '../src/services/automation/execution-binding.mjs'
import { caseHash } from '../src/domain.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const qaRoot = path.join(root, 'qa')

function args() {
  const out = { caseId: 'M01-TC-02', baselineId: '', checkOnly: false, mode: 'formal', batchId: '' }
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--case') out.caseId = argv[++i]
    else if (argv[i] === '--baseline') out.baselineId = argv[++i]
    else if (argv[i] === '--check-only') out.checkOnly = true
    else if (argv[i] === '--mode') out.mode = argv[++i] === 'daily' ? 'daily' : 'formal'
    else if (argv[i] === '--batch-id') out.batchId = argv[++i] || ''
  }
  return out
}

function gitCommit() {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim()
  } catch {
    return ''
  }
}

async function probe(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(2500) })
    return { ok: response.ok, status: response.status }
  } catch {
    return { ok: false, status: 0 }
  }
}

const options = args()
const store = loadStore(root)
const item = (store.cases || []).find((entry) => entry.id === options.caseId)
if (!item) throw new Error('case not found: ' + options.caseId)
if (!['APPROVED', 'AUTOMATED'].includes(item.status)) throw new Error('case is not approved: ' + item.status)
if (!item.automation) throw new Error('case has no automation script')

const runId = 'RUN-' + new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14) + '-' + options.caseId
function gitDirty() {
  try {
    return execFileSync('git', ['status', '--porcelain', '--', 'client', 'server', 'agent', 'sql', 'knowledge', 'app.py'], {
      cwd: root, encoding: 'utf8',
    }).trim().length > 0
  } catch {
    return false
  }
}

const evidenceBase = process.env.RWA_QA_EVIDENCE_DIR
  ? path.resolve(process.env.RWA_QA_EVIDENCE_DIR)
  : path.join(qaRoot, 'reports', 'runs')
const evidenceDir = path.join(evidenceBase, runId)
fs.mkdirSync(evidenceDir, { recursive: true })
const startedAt = new Date().toISOString()

let binding
try {
  if (options.mode === 'daily') {
    binding = { case: item, baseline: null, item: null, caseHash: caseHash(item) }
  } else {
    binding = resolveApprovedCase(store, item.id, { baselineId: options.baselineId || undefined })
  }
} catch (error) {
  const record = {
    runId,
    planId: null,
    spec: item.automation,
    caseId: item.id,
    caseVersion: item.caseVersion || item.version || 1,
    module: item.module,
    status: 'BLOCKED',
    passed: 0,
    failed: 0,
    blocked: 1,
    evidence: evidenceDir,
    note: error.message,
    baselineId: '',
    baselineSnapshotHash: '',
    baselineItemHash: '',
    caseHash: '',
    batchId: options.batchId || '',
    formal: options.mode !== 'daily',
    mode: options.mode,
    startedAt,
    recordedAt: new Date().toISOString(),
    gitCommit: gitCommit(),
    gitDirty: gitDirty(),
    taskId: process.env.RWA_QA_TASK_ID || '',
  }
  fs.writeFileSync(path.join(evidenceDir, 'case.json'), JSON.stringify(record, null, 2) + '\n')
  fs.writeFileSync(path.join(evidenceDir, 'blocked.json'), JSON.stringify({ runId, reason: error.message, code: error.code || '' }, null, 2) + '\n')
  const result = await mutateStore(root, (storeValue) => {
    if (!Array.isArray(storeValue.runs)) storeValue.runs = []
    storeValue.runs.push(record)
    return { run: record }
  }, { source: 'runner', actor: 'runner', action: 'run_case_baseline_guard' })
  console.log(JSON.stringify({ run: result.run, evidence: evidenceDir, blocked: true }, null, 2))
  process.exit(0)
}

if (options.checkOnly) {
  console.log(JSON.stringify({
    ok: true,
    caseId: item.id,
    caseVersion: item.version,
    caseHash: binding.caseHash,
    mode: options.mode,
    formal: options.mode !== 'daily',
    baselineId: binding.baseline ? binding.baseline.baselineId : '',
    baselineSnapshotHash: binding.baseline ? binding.baseline.snapshotHash : '',
    baselineItemHash: binding.item ? binding.item.hash : '',
  }, null, 2))
  process.exit(0)
}

const webProbe = await probe('http://127.0.0.1:5174/')
const koaProbe = await probe('http://127.0.0.1:8781/api/health/qa')
const flaskProbe = await probe('http://127.0.0.1:8767/health/qa')
const ports = { web: webProbe.ok, koa: koaProbe.status === 200, flask: flaskProbe.ok }

let status = 'BLOCKED'
let blockedReason = ''
let exitCode = null
let stdoutTail = ''
let stderrTail = ''
if (!ports.koa) {
  blockedReason = 'QA Koa /health/qa HTTP ' + koaProbe.status
    + (koaProbe.status === 500 ? '；koa.log 显示 QA 数据库访问被拒绝（ER_ACCESS_DENIED_ERROR）' : '；Koa 不可达')
} else if (!ports.web || !ports.flask) {
  blockedReason = 'QA 栈不完整：web=' + ports.web + ' flask=' + ports.flask
} else {
  const script = String(item.automation).replace(/^qa\//, '')
  const grep = item.automationSelector && item.automationSelector.value ? item.automationSelector.value : (item.sourceId || item.id)
  const bin = path.join(qaRoot, 'node_modules', '.bin', 'playwright')
  const executable = fs.existsSync(bin) ? bin : 'npx'
  const argv = executable === 'npx'
    ? ['playwright', 'test', script, '--grep', grep]
    : ['test', script, '--grep', grep]
  const run = spawnSync(executable, argv, {
    cwd: qaRoot,
    encoding: 'utf8',
    timeout: 180000,
    env: {
      ...process.env,
      QA_REPORT_DIR: evidenceDir,
      QA_CASE_ID: item.id,
      QA_RUN_ID: runId,
    },
  })
  exitCode = run.status
  stdoutTail = String(run.stdout || '').slice(-4000)
  stderrTail = String(run.stderr || '').slice(-4000)
  status = run.status === 0 ? 'PASS' : 'FAIL'
  if (run.error) blockedReason = String(run.error.message || run.error)
  fs.writeFileSync(path.join(evidenceDir, 'playwright.stdout.txt'), String(run.stdout || ''))
  fs.writeFileSync(path.join(evidenceDir, 'playwright.stderr.txt'), String(run.stderr || ''))
}

const logFiles = []
for (const name of ['koa.log', 'flask.log', 'vite.log']) {
  const source = path.join(qaRoot, '.runtime', name)
  if (fs.existsSync(source)) {
    const target = path.join(evidenceDir, name)
    fs.copyFileSync(source, target)
    logFiles.push(name)
  }
}

const record = {
  runId,
  planId: null,
  spec: item.automation,
  caseId: item.id,
  caseVersion: item.caseVersion || item.version || 1,
  module: item.module,
  status,
  baselineId: binding.baseline ? binding.baseline.baselineId : '',
  baselineSnapshotHash: binding.baseline ? binding.baseline.snapshotHash : '',
  baselineItemHash: binding.item ? binding.item.hash : '',
  caseHash: binding.caseHash,
  batchId: options.batchId || '',
  formal: options.mode !== 'daily',
  mode: options.mode,
  passed: status === 'PASS' ? 1 : 0,
  failed: status === 'FAIL' ? 1 : 0,
  blocked: status === 'BLOCKED' ? 1 : 0,
  evidence: evidenceDir,
  note: blockedReason,
  startedAt,
  recordedAt: new Date().toISOString(),
  gitCommit: gitCommit(),
  gitDirty: gitDirty(),
  taskId: process.env.RWA_QA_TASK_ID || '',
}
fs.writeFileSync(path.join(evidenceDir, 'case.json'), JSON.stringify({
  ...record,
  ports,
  logs: logFiles,
  automationSelector: item.automationSelector || null,
  exitCode,
  stdoutTail,
  stderrTail,
}, null, 2) + '\n')
if (status === 'BLOCKED') {
  fs.writeFileSync(path.join(evidenceDir, 'blocked.json'), JSON.stringify({ runId, reason: blockedReason, ports, logs: logFiles }, null, 2) + '\n')
} else {
  fs.rmSync(path.join(evidenceDir, 'blocked.json'), { force: true })
}

const result = await mutateStore(root, (storeValue) => {
  if (!Array.isArray(storeValue.runs)) storeValue.runs = []
  storeValue.runs.push(record)
  return { run: record }
}, { source: 'runner', actor: 'runner', action: 'run_case_m01_slice' })

console.log(JSON.stringify({ run: result.run, evidence: evidenceDir, ports, logs: logFiles }, null, 2))

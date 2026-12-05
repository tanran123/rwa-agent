import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  backupStore,
  listBackups as listMaintenanceBackups,
  readRawStore,
  restoreBackup as restoreMaintenanceBackup,
  sha256,
  verifyStore as verifyMaintenanceStore,
} from './store-maintenance.mjs'

export const SCHEMA_VERSION = 4
export const STORE_RELATIVE = path.join('qa', 'manager', 'data', 'store.json')

export class QaError extends Error {
  constructor(code, message, details = {}) {
    super(message)
    this.name = 'QaError'
    this.code = code
    this.details = details
  }
}

export function now() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19)
}

export function emptyStore() {
  return {
    schemaVersion: SCHEMA_VERSION,
    project: null,
    modules: [],
    requirements: [],
    requirementVersions: [],
    testpoints: [],
    cases: [],
    caseVersions: [],
    testpointVersions: [],
    approvals: [],
    confirmations: [],
    operations: [],
    proposals: [],
    events: [],
    agentTasks: [],
    agentRuns: [],
    qualityGates: [],
    baselines: [],
    baselineItems: [],
    governanceTasks: [],
    testRequests: [],
    auditEvents: [],
    autonomyPolicies: [],
    runs: [],
    changes: [],
    qaTasks: [],
    qaTaskEvents: [],
    defects: [],
    counters: {},
  }
}

const ARRAY_KEYS = [
  'modules',
  'requirements',
  'requirementVersions',
  'testpoints',
  'cases',
  'caseVersions',
  'testpointVersions',
  'approvals',
  'confirmations',
  'operations',
  'proposals',
  'events',
  'agentTasks',
  'agentRuns',
  'qualityGates',
  'baselines',
  'baselineItems',
  'governanceTasks',
  'testRequests',
  'auditEvents',
  'autonomyPolicies',
  'runs',
  'changes',
  'qaTasks',
  'qaTaskEvents',
  'defects',
]

/** Normalize a store read from disk without dropping unknown fields. */
export function ensureStore(input) {
  const store = input && typeof input === 'object' && !Array.isArray(input) ? input : emptyStore()
  store.schemaVersion = SCHEMA_VERSION
  for (const key of ARRAY_KEYS) {
    if (!Array.isArray(store[key])) store[key] = []
  }
  if (!store.counters || typeof store.counters !== 'object' || Array.isArray(store.counters)) {
    store.counters = {}
  }
  return store
}

/** Walk up from cwd to find the repository's manager store. */
export function findStorePath(cwd = process.cwd()) {
  const override = process.env.RWA_QA_STORE
  if (override) {
    const file = path.resolve(override)
    if (fs.existsSync(file)) return file
    throw new QaError('QA_STORE_MISSING', 'RWA_QA_STORE 指向的 store 不存在：' + file)
  }
  let dir = path.resolve(cwd)
  for (let depth = 0; depth < 6; depth += 1) {
    const candidate = path.join(dir, STORE_RELATIVE)
    if (fs.existsSync(candidate)) return candidate
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new QaError(
    'QA_STORE_MISSING',
    '找不到 qa/manager/data/store.json。请从 RWA 仓库根目录运行，或先执行 node qa/manager/cli.mjs init。',
  )
}

export function loadStore(cwd = process.cwd()) {
  const file = findStorePath(cwd)
  let data
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    throw new QaError('QA_STORE_INVALID', 'store.json 不是合法 JSON：' + error.message)
  }
  return ensureStore(data)
}

function rootOfStore(cwd) {
  return path.resolve(path.dirname(findStorePath(cwd)), '..', '..', '..')
}

export function saveStore(cwd, store, options = {}) {
  const file = findStorePath(cwd)
  if (options.backup !== false) {
    backupStore(rootOfStore(cwd), { reason: options.reason || 'write' })
  }
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(ensureStore(store), null, 2) + '\n', 'utf8')
  fs.renameSync(tmp, file)
  return file
}

/** Report the on-disk schema without letting ensureStore mask it. */
export function readDiskSchemaVersion(cwd = process.cwd()) {
  return Number(readRawStore(rootOfStore(cwd)).data.schemaVersion) || 0
}

export function createBackup(cwd = process.cwd(), reason = 'manual') {
  return backupStore(rootOfStore(cwd), { reason })
}

export function listBackups(cwd = process.cwd()) {
  return listMaintenanceBackups(rootOfStore(cwd))
}

export function restoreBackup(cwd = process.cwd(), backupId, options = {}) {
  return restoreMaintenanceBackup(rootOfStore(cwd), backupId, options)
}

export function verifyStore(cwd = process.cwd()) {
  return verifyMaintenanceStore(rootOfStore(cwd))
}

/**
 * Serialize writes inside this plugin process. The store is a single JSON file,
 * so two tool calls must not read-modify-write it concurrently.
 */
let writeQueue = Promise.resolve()
export function withStoreLock(fn) {
  const run = writeQueue.then(fn, fn)
  writeQueue = run.catch(() => undefined)
  return run
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Cross-process lock. A write from the CLI, the plugin or a future API must not
 * interleave with another process. The lock is a small JSON file created with
 * O_EXCL and removed only by its owner.
 */
export async function withStoreFileLock(fn, {
  cwd = process.cwd(),
  timeoutMs = 10000,
  staleMs = 60000,
} = {}) {
  const file = findStorePath(cwd)
  const lock = path.join(path.dirname(file), '.store.lock')
  const token = process.pid + '-' + Date.now() + '-' + Math.random().toString(16).slice(2)
  const started = Date.now()
  for (;;) {
    try {
      const fd = fs.openSync(lock, 'wx')
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString(), token }))
      fs.closeSync(fd)
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        const stat = fs.statSync(lock)
        if (Date.now() - stat.mtimeMs > staleMs) {
          fs.unlinkSync(lock)
          continue
        }
      } catch {
        // The lock disappeared between stat/open; retry.
      }
      if (Date.now() - started > timeoutMs) {
        throw new QaError('QA_STORE_LOCKED', 'Store 被另一个进程锁定，请稍后重试', { lock })
      }
      await sleep(50)
    }
  }
  try {
    return await fn()
  } finally {
    try {
      const data = JSON.parse(fs.readFileSync(lock, 'utf8'))
      if (data.token === token) fs.unlinkSync(lock)
    } catch {
      // The lock was already removed or replaced; never delete another owner's lock.
    }
  }
}

let operationCounter = 0

function typeFromId(id) {
  const value = String(id || '')
  if (/-TC-|-\SC-/.test(value)) return 'case'
  if (/-TP-/.test(value)) return 'testpoint'
  if (/-BR-|-FR-|-TR-|-NFR-/.test(value)) return 'requirement'
  if (value.startsWith('PROP-')) return 'proposal'
  return ''
}

function operationTarget(result) {
  if (!result || typeof result !== 'object') return { targetType: 'store', targetId: '', action: 'write' }
  if (result.proposal && result.entity) {
    return {
      targetType: result.proposal.targetType || typeFromId(result.entity.id) || 'store',
      targetId: String(result.entity.id || ''),
      action: 'apply_proposal',
    }
  }
  if (result.proposal && typeof result.proposal === 'object') {
    return {
      targetType: 'proposal',
      targetId: String(result.proposal.proposalId || ''),
      action: 'proposal',
    }
  }
  if (result.entity && typeof result.entity === 'object') {
    return {
      targetType: typeFromId(result.entity.id) || 'store',
      targetId: String(result.entity.id || ''),
      action: 'write_' + (typeFromId(result.entity.id) || 'store'),
    }
  }
  for (const [key, type] of [['case', 'case'], ['testpoint', 'testpoint'], ['requirement', 'requirement'], ['run', 'run']]) {
    if (result[key] && typeof result[key] === 'object') {
      return {
        targetType: type,
        targetId: String(result[key].id || result[key].runId || ''),
        action: 'write_' + type,
      }
    }
  }
  return { targetType: 'store', targetId: '', action: 'write' }
}

function findEntity(store, type, id) {
  const list = type === 'case' ? store.cases
    : type === 'testpoint' ? store.testpoints
      : type === 'requirement' ? store.requirements
        : type === 'proposal' ? store.proposals
          : store.runs
  return (list || []).find((item) => (item.id || item.runId || item.proposalId) === id)
}

/**
 * Single write path: in-process queue -> cross-process lock -> backup -> mutate
 * -> operation audit -> atomic write. Domain code stays synchronous.
 */
export async function mutateStore(cwd, fn, {
  source = 'agent',
  actor = 'agent',
  action = '',
  note = '',
} = {}) {
  checkStoreExists(cwd)
  return withStoreLock(() => withStoreFileLock(async () => {
    const store = loadStore(cwd)
    const beforeSnapshot = structuredClone(store)
    const beforeHash = sha256(JSON.stringify(beforeSnapshot))
    const result = await fn(store, cwd)
    const inferred = operationTarget(result)
    const targetType = inferred.targetType
    const targetId = inferred.targetId
    const beforeEntity = targetId ? findEntity(beforeSnapshot, targetType, targetId) : null
    const afterEntity = targetId ? findEntity(store, targetType, targetId) : null
    const afterHash = sha256(JSON.stringify(store))
    if (!Array.isArray(store.operations)) store.operations = []
    operationCounter += 1
    store.operations.push({
      operationId: 'OP-' + Date.now().toString(36) + '-' + String(operationCounter).padStart(4, '0'),
      action: action || inferred.action,
      targetType,
      targetId,
      source,
      actor,
      at: now(),
      beforeVersion: beforeEntity ? (beforeEntity.version || beforeEntity.caseVersion || null) : null,
      afterVersion: afterEntity ? (afterEntity.version || afterEntity.caseVersion || null) : null,
      beforeHash,
      afterHash,
      note: textOf(note),
    })
    saveStore(cwd, store, { reason: action || inferred.action })
    return result
  }, { cwd }))
}

function textOf(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function checkStoreExists(cwd) {
  return findStorePath(cwd)
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Generate the next module-scoped ID by scanning existing IDs.
 * Examples: M01-TP-01, M01-TC-01, M01-BR-001.
 */
export function nextId(store, module, prefix, width = 2) {
  const list = prefix === 'TP'
    ? store.testpoints
    : prefix === 'TC'
      ? store.cases
      : store.requirements
  const pattern = new RegExp('^' + escapeRegExp(module) + '-' + escapeRegExp(prefix) + '-(\\d+)$')
  let max = 0
  for (const item of list || []) {
    const match = pattern.exec(String(item && item.id || ''))
    if (match) max = Math.max(max, Number(match[1]))
  }
  return module + '-' + prefix + '-' + String(max + 1).padStart(width, '0')
}

export function gitInfo(cwd = process.cwd()) {
  const run = (args) => {
    try {
      return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
    } catch {
      return ''
    }
  }
  const porcelain = run(['status', '--porcelain'])
  return {
    commit: run(['rev-parse', '--short', 'HEAD']),
    branch: run(['rev-parse', '--abbrev-ref', 'HEAD']),
    dirty: Boolean(porcelain),
    dirtyFiles: porcelain ? porcelain.split('\n').filter(Boolean).length : 0,
  }
}

/** Find qa/.env.qa from cwd or any parent, so subdirectory sessions still work. */
function findQaEnvFile(cwd = process.cwd()) {
  let dir = path.resolve(cwd)
  for (let depth = 0; depth < 6; depth += 1) {
    for (const rel of ['.env.qa', path.join('qa', '.env.qa')]) {
      const candidate = path.join(dir, rel)
      if (fs.existsSync(candidate)) return candidate
    }
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return ''
}

/** Only expose non-secret QA environment facts. Never return passwords or tokens. */
export function readSafeQaEnv(cwd = process.cwd()) {
  const safeKeys = [
    'QA_WEB_BASE_URL',
    'QA_API_BASE_URL',
    'QA_AGENT_BASE_URL',
    'QA_VERSION',
    'QA_FAMILY',
    'QA_JURISDICTION',
    'QA_MYSQL_DATABASE',
  ]
  const out = {}
  const file = findQaEnvFile(cwd)
  if (!file) return out
  const lines = fs.readFileSync(file, 'utf8').split('\n')
  for (const line of lines) {
    const text = line.trim()
    if (!text || text.startsWith('#') || !text.includes('=')) continue
    const index = text.indexOf('=')
    const key = text.slice(0, index).trim()
    if (!safeKeys.includes(key)) continue
    out[key] = text.slice(index + 1).trim().replace(/^"|"$/g, '')
  }
  return out
}

/** True only when rel resolves to an existing file inside cwd. */
export function fileExistsInside(cwd, rel) {
  if (typeof rel !== 'string' || !rel.trim()) return false
  const root = path.resolve(cwd)
  const abs = path.resolve(root, rel)
  const offset = path.relative(root, abs)
  if (!offset || offset.startsWith('..') || path.isAbsolute(offset)) return false
  try {
    return fs.statSync(abs).isFile()
  } catch {
    return false
  }
}

export function storeSummary(store) {
  const countBy = (list, key) => (list || []).reduce((acc, item) => {
    const value = item && item[key] ? String(item[key]) : 'UNKNOWN'
    acc[value] = (acc[value] || 0) + 1
    return acc
  }, {})
  return {
    modules: (store.modules || []).length,
    requirements: (store.requirements || []).length,
    requirementsByStatus: countBy(store.requirements, 'status'),
    testpoints: (store.testpoints || []).length,
    testpointsByStatus: countBy(store.testpoints, 'status'),
    cases: (store.cases || []).length,
    casesByStatus: countBy(store.cases, 'status'),
    approvals: (store.approvals || []).length,
    runs: (store.runs || []).length,
  }
}

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export const TARGET_SCHEMA_VERSION = 3
export const MIGRATION_FIELDS = ['version', 'updatedAt', 'confirmationStatus', 'legacyApproved']

const TOP_LEVEL_ARRAYS = [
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
  'runs',
  'changes',
]

const MIGRATION_TOP_LEVEL = [
  'caseVersions',
  'testpointVersions',
  'approvals',
  'confirmations',
  'operations',
  'proposals',
]

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex')
}

export function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, '-')
}

export function storePath(root = process.cwd()) {
  return path.join(root, 'qa', 'manager', 'data', 'store.json')
}

export function backupDir(root = process.cwd()) {
  return path.join(root, 'qa', 'manager', 'data', 'backups')
}

export function readRawStore(root = process.cwd()) {
  const file = storePath(root)
  if (!fs.existsSync(file)) throw new Error('store not found: ' + file)
  const text = fs.readFileSync(file, 'utf8')
  let data
  try {
    data = JSON.parse(text)
  } catch (error) {
    throw new Error('store is not valid JSON: ' + error.message)
  }
  const stat = fs.statSync(file)
  return {
    file,
    text,
    data,
    bytes: stat.size,
    mtime: stat.mtime.toISOString(),
    sha256: sha256(text),
  }
}

export function stableStringify(value) {
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
  }
  return JSON.stringify(value)
}

function countOf(store) {
  return {
    modules: (store.modules || []).length,
    requirements: (store.requirements || []).length,
    requirementVersions: (store.requirementVersions || []).length,
    testpoints: (store.testpoints || []).length,
    cases: (store.cases || []).length,
    caseVersions: (store.caseVersions || []).length,
    testpointVersions: (store.testpointVersions || []).length,
    approvals: (store.approvals || []).length,
    confirmations: (store.confirmations || []).length,
    operations: (store.operations || []).length,
    proposals: (store.proposals || []).length,
    runs: (store.runs || []).length,
    changes: (store.changes || []).length,
  }
}

function isApproved(entity) {
  return entity && (entity.status === 'APPROVED' || entity.status === 'AUTOMATED')
}

/**
 * Fingerprint business fields only. Migration-added metadata is removed so the
 * dry-run can prove that no case/requirement/testpoint content changed.
 */
export function businessFingerprint(store) {
  const clone = structuredClone(store)
  delete clone.schemaVersion
  for (const key of MIGRATION_TOP_LEVEL) delete clone[key]
  for (const list of ['requirements', 'testpoints', 'cases']) {
    for (const entity of clone[list] || []) {
      for (const field of MIGRATION_FIELDS) delete entity[field]
      delete entity.caseVersion
    }
  }
  return sha256(stableStringify(clone))
}

/**
 * Build a schema v3 plan without writing anything. The returned `nextStore` is
 * a clone; callers must not persist it during a dry-run.
 */
export function planMigration(data, { at = new Date().toISOString() } = {}) {
  const before = structuredClone(data)
  const next = structuredClone(data)
  const addedTopLevel = []
  const addedArrays = []
  const versionAdded = { requirements: 0, testpoints: 0, cases: 0 }
  const updatedAtAdded = { requirements: 0, testpoints: 0, cases: 0 }
  const legacy = { requirements: [], testpoints: [], cases: [] }
  const confirmationAdded = []

  for (const key of TOP_LEVEL_ARRAYS) {
    if (!Array.isArray(next[key])) {
      next[key] = []
      addedArrays.push(key)
    }
  }
  if (!next.counters || typeof next.counters !== 'object' || Array.isArray(next.counters)) {
    next.counters = {}
  }

  const beforeSchema = Number(before.schemaVersion) || 0
  if (beforeSchema !== TARGET_SCHEMA_VERSION) addedTopLevel.push('schemaVersion')
  next.schemaVersion = TARGET_SCHEMA_VERSION

  for (const key of ['requirements', 'testpoints', 'cases']) {
    for (const entity of next[key] || []) {
      if (!Number.isFinite(Number(entity.version)) || Number(entity.version) < 1) {
        entity.version = 1
        versionAdded[key] += 1
      }
      if (!entity.updatedAt) {
        entity.updatedAt = entity.createdAt || at
        updatedAtAdded[key] += 1
      }
      if (isApproved(entity)) {
        if (!entity.confirmationStatus) {
          entity.confirmationStatus = 'LEGACY_UNVERIFIED'
          confirmationAdded.push(entity.id)
        }
        if (entity.legacyApproved !== true) entity.legacyApproved = true
        legacy[key].push(entity.id)
      }
    }
  }

  const beforeBusiness = businessFingerprint(before)
  const afterBusiness = businessFingerprint(next)
  const warnings = []
  const approvedWithoutLedger = legacy.requirements.length + legacy.testpoints.length + legacy.cases.length
  if (approvedWithoutLedger) {
    warnings.push(`${approvedWithoutLedger} 个已批准实体没有审批记录；将标记 LEGACY_UNVERIFIED，不伪造审批`)
  }
  if (!(before.approvals || []).length && !(next.approvals || []).length) {
    warnings.push('approvals 为空；历史批准无法补齐审批人/时间/哈希')
  }
  if (!(before.caseVersions || []).length) warnings.push('caseVersions 为空；已批准案例没有版本历史')
  const casesWithoutTp = (next.cases || []).filter((item) => !(item.testpointIds || []).length).length
  if (casesWithoutTp) warnings.push(`${casesWithoutTp} 个案例没有测试点关联；本次迁移不修改关联`)

  return {
    at,
    fromSchemaVersion: beforeSchema,
    toSchemaVersion: TARGET_SCHEMA_VERSION,
    addedTopLevel,
    addedArrays,
    countsBefore: countOf(before),
    countsAfter: countOf(next),
    versionAdded,
    updatedAtAdded,
    legacy,
    confirmationAdded,
    businessFingerprintBefore: beforeBusiness,
    businessFingerprintAfter: afterBusiness,
    businessChanged: beforeBusiness !== afterBusiness,
    warnings,
    changed: addedTopLevel.length > 0 || addedArrays.length > 0
      || Object.values(versionAdded).some(Boolean)
      || Object.values(updatedAtAdded).some(Boolean)
      || confirmationAdded.length > 0,
    nextStore: next,
  }
}

/** Copy the current store into a timestamped backup and write metadata. */
export function backupStore(root = process.cwd(), { reason = 'manual', dir = backupDir(root) } = {}) {
  const raw = readRawStore(root)
  fs.mkdirSync(dir, { recursive: true })
  const id = timestamp() + '-' + String(reason).replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 40)
  const file = path.join(dir, id + '.json')
  const metaFile = path.join(dir, id + '.meta.json')
  fs.copyFileSync(raw.file, file)
  const copied = fs.readFileSync(file, 'utf8')
  if (sha256(copied) !== raw.sha256) throw new Error('backup checksum mismatch')
  const meta = {
    backupId: id,
    reason,
    source: raw.file,
    file,
    sha256: raw.sha256,
    bytes: raw.bytes,
    schemaVersion: raw.data.schemaVersion || 0,
    counts: countOf(raw.data),
    createdAt: new Date().toISOString(),
  }
  fs.writeFileSync(metaFile, JSON.stringify(meta, null, 2) + '\n', 'utf8')
  return { ...meta, metaFile }
}

export function listBackups(root = process.cwd(), dir = backupDir(root)) {
  if (!fs.existsSync(dir)) return []
  return fs.readdirSync(dir)
    .filter((name) => name.endsWith('.meta.json'))
    .map((name) => {
      try {
        return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'))
      } catch {
        return null
      }
    })
    .filter(Boolean)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

/**
 * Apply a plan with an expected-hash guard. Kept for 0.6.0-A2; not used by the
 * dry-run script.
 */
export function applyMigration(root, plan, { expectedSha256, backup } = {}) {
  const raw = readRawStore(root)
  if (expectedSha256 && raw.sha256 !== expectedSha256) {
    throw new Error('store changed since the plan was built')
  }
  const backupInfo = backup || backupStore(root, { reason: 'pre-migration' })
  const nextText = JSON.stringify(plan.nextStore, null, 2) + '\n'
  const file = raw.file
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, nextText, 'utf8')
  const check = JSON.parse(fs.readFileSync(tmp, 'utf8'))
  if (Number(check.schemaVersion) !== TARGET_SCHEMA_VERSION) throw new Error('migration schema check failed')
  fs.renameSync(tmp, file)
  return {
    file,
    backup: backupInfo,
    sha256: sha256(nextText),
    bytes: Buffer.byteLength(nextText),
    schemaVersion: check.schemaVersion,
    counts: countOf(check),
  }
}

/** Verify the current store: JSON, checksum, schema and counts. */
export function verifyStore(root = process.cwd(), { schemas = [3, 4] } = {}) {
  const raw = readRawStore(root)
  const data = raw.data
  const issues = []
  if (!data || typeof data !== 'object') issues.push('store is not an object')
  if (!schemas.includes(Number(data.schemaVersion))) {
    issues.push('schemaVersion is ' + data.schemaVersion + ', expected one of ' + schemas.join('/'))
  }
  for (const key of TOP_LEVEL_ARRAYS) {
    if (!Array.isArray(data[key])) issues.push('missing array: ' + key)
  }
  return {
    ok: issues.length === 0,
    file: raw.file,
    sha256: raw.sha256,
    bytes: raw.bytes,
    schemaVersion: Number(data.schemaVersion) || 0,
    counts: countOf(data),
    issues,
  }
}

/**
 * Restore a backup. With `targetFile`, write a copy for a restore drill; without
 * it, replace the live store after backing up the current file.
 */
export function restoreBackup(root = process.cwd(), backupId, { targetFile = '' } = {}) {
  const backups = listBackups(root)
  const meta = backups.find((item) => item.backupId === backupId || String(item.file).endsWith('/' + backupId + '.json'))
  if (!meta) throw new Error('backup not found: ' + backupId)
  const text = fs.readFileSync(meta.file, 'utf8')
  if (sha256(text) !== meta.sha256) throw new Error('backup checksum mismatch: ' + meta.backupId)
  JSON.parse(text)
  if (targetFile) {
    fs.mkdirSync(path.dirname(targetFile), { recursive: true })
    fs.writeFileSync(targetFile, text, 'utf8')
    const check = fs.readFileSync(targetFile, 'utf8')
    if (sha256(check) !== meta.sha256) throw new Error('restored copy checksum mismatch')
    return { targetFile, sha256: meta.sha256, bytes: Buffer.byteLength(text), backupId: meta.backupId }
  }
  const current = readRawStore(root)
  const currentBackup = backupStore(root, { reason: 'pre-restore' })
  const file = storePath(root)
  const tmp = file + '.restore.tmp'
  fs.writeFileSync(tmp, text, 'utf8')
  const check = fs.readFileSync(tmp, 'utf8')
  if (sha256(check) !== meta.sha256) throw new Error('restored store checksum mismatch')
  fs.renameSync(tmp, file)
  return {
    file,
    sha256: meta.sha256,
    bytes: Buffer.byteLength(text),
    backupId: meta.backupId,
    previousSha256: current.sha256,
    preRestoreBackup: currentBackup,
  }
}

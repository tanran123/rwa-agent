import fs from 'node:fs'
import path from 'node:path'
import { sha256, stableStringify, backupStore, readRawStore } from './store-maintenance.mjs'
import { withStoreFileLock } from './store.mjs'

export const V4_SCHEMA_VERSION = 4

/** Additive P1 collections. They are indexes/metadata, not asset content. */
export const V4_ARRAYS = [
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
]

function countOf(store) {
  return {
    modules: (store.modules || []).length,
    requirements: (store.requirements || []).length,
    testpoints: (store.testpoints || []).length,
    cases: (store.cases || []).length,
    events: (store.events || []).length,
    agentTasks: (store.agentTasks || []).length,
    agentRuns: (store.agentRuns || []).length,
    qualityGates: (store.qualityGates || []).length,
    baselines: (store.baselines || []).length,
    baselineItems: (store.baselineItems || []).length,
    auditEvents: (store.auditEvents || []).length,
    autonomyPolicies: (store.autonomyPolicies || []).length,
  }
}

/**
 * Business fingerprint for v4: removes schemaVersion and the additive P1
 * collections, so a dry-run can prove that no asset content changed.
 */
export function businessFingerprintV4(store) {
  const clone = structuredClone(store)
  delete clone.schemaVersion
  for (const key of V4_ARRAYS) delete clone[key]
  return sha256(stableStringify(clone))
}

/**
 * Plan an additive v3 -> v4 migration. No asset/entity fields are changed.
 */
export function planV4Migration(data, { at = new Date().toISOString() } = {}) {
  const before = structuredClone(data)
  const next = structuredClone(data)
  const addedArrays = []
  for (const key of V4_ARRAYS) {
    if (!Array.isArray(next[key])) {
      next[key] = []
      addedArrays.push(key)
    }
  }
  const from = Number(before.schemaVersion) || 0
  next.schemaVersion = V4_SCHEMA_VERSION
  const beforeFingerprint = businessFingerprintV4(before)
  const afterFingerprint = businessFingerprintV4(next)
  const warnings = []
  if (from !== 3) warnings.push('预期从 schema 3 迁移，实际为 ' + from)
  if (!(before.auditEvents || []).length) warnings.push('auditEvents 为空；历史操作审计仍在 operations 中，本迁移不搬移')
  if (!(before.autonomyPolicies || []).length) warnings.push('autonomyPolicies 为空；P1 需要录入第一版策略')
  return {
    at,
    fromSchemaVersion: from,
    toSchemaVersion: V4_SCHEMA_VERSION,
    addedArrays,
    countsBefore: countOf(before),
    countsAfter: countOf(next),
    businessFingerprintBefore: beforeFingerprint,
    businessFingerprintAfter: afterFingerprint,
    businessChanged: beforeFingerprint !== afterFingerprint,
    changed: from !== V4_SCHEMA_VERSION || addedArrays.length > 0,
    warnings,
    nextStore: next,
  }
}

/**
 * Apply v3 -> v4 with expected-hash guard, backup, atomic write and fingerprint
 * verification. This must not be called while an older Host can still write.
 */
export async function applyV4Migration(root, { expectedSha256 } = {}) {
  const raw = readRawStore(root)
  if (expectedSha256 && raw.sha256 !== expectedSha256) {
    throw new Error('store changed since the dry-run')
  }
  if (Number(raw.data.schemaVersion) === V4_SCHEMA_VERSION) {
    return { skipped: true, file: raw.file, sha256: raw.sha256, schemaVersion: V4_SCHEMA_VERSION, counts: countOf(raw.data) }
  }
  const plan = planV4Migration(raw.data)
  if (plan.businessChanged) throw new Error('business fingerprint changed; refusing migration')
  return withStoreFileLock(async () => {
    const current = readRawStore(root)
    if (current.sha256 !== raw.sha256) throw new Error('store changed before write')
    const backup = backupStore(root, { reason: 'pre-schema-v4' })
    const text = JSON.stringify(plan.nextStore, null, 2) + '\n'
    const file = current.file
    const tmp = file + '.v4.tmp'
    fs.writeFileSync(tmp, text, 'utf8')
    const check = JSON.parse(fs.readFileSync(tmp, 'utf8'))
    if (Number(check.schemaVersion) !== V4_SCHEMA_VERSION) throw new Error('v4 schema check failed')
    fs.renameSync(tmp, file)
    const after = readRawStore(root)
    if (businessFingerprintV4(after.data) !== plan.businessFingerprintBefore) {
      throw new Error('business fingerprint changed after write')
    }
    return {
      file,
      backup,
      sha256: after.sha256,
      schemaVersion: V4_SCHEMA_VERSION,
      counts: countOf(after.data),
      addedArrays: plan.addedArrays,
      businessFingerprint: plan.businessFingerprintBefore,
    }
  }, { cwd: root })
}

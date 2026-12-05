import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  applyMigration,
  backupStore,
  businessFingerprint,
  listBackups,
  planMigration,
  readRawStore,
  sha256,
} from '../src/store-maintenance.mjs'

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rwa-qa-store-'))
  fs.mkdirSync(path.join(root, 'qa', 'manager', 'data'), { recursive: true })
  return root
}

function writeStore(root, data) {
  const file = path.join(root, 'qa', 'manager', 'data', 'store.json')
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
  return file
}

function baseStore() {
  return {
    schemaVersion: 1,
    project: { id: 'RWA', name: 'test' },
    modules: [{ id: 'M01', name: 'M01' }],
    requirements: [{ id: 'M01-BR-001', title: '需求', status: 'APPROVED', createdAt: '2026-12-03 00:00:00' }],
    requirementVersions: [],
    testpoints: [{ id: 'M01-TP-01', title: '测试点', status: 'APPROVED', requirementIds: ['M01-BR-001'], createdAt: '2026-12-03 00:00:00' }],
    cases: [{ id: 'M01-TC-01', title: '案例', status: 'APPROVED', requirementIds: ['M01-BR-001'], createdAt: '2026-12-03 00:00:00' }],
    runs: [],
    changes: [],
    counters: {},
  }
}

test('store migration：dry-run 只加元数据，不改业务字段', () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const raw = readRawStore(root)
  const plan = planMigration(raw.data)
  assert.equal(plan.fromSchemaVersion, 1)
  assert.equal(plan.toSchemaVersion, 3)
  assert.equal(plan.businessChanged, false)
  assert.equal(plan.countsBefore.cases, 1)
  assert.equal(plan.countsAfter.cases, 1)
  assert.deepEqual(plan.versionAdded, { requirements: 1, testpoints: 1, cases: 1 })
  assert.equal(plan.updatedAtAdded.testpoints, 1)
  assert.equal(plan.updatedAtAdded.cases, 1)
  assert.deepEqual(plan.legacy.requirements, ['M01-BR-001'])
  assert.deepEqual(plan.legacy.testpoints, ['M01-TP-01'])
  assert.deepEqual(plan.legacy.cases, ['M01-TC-01'])
  assert.equal(plan.nextStore.cases[0].title, '案例')
  assert.equal(plan.nextStore.cases[0].status, 'APPROVED')
  assert.equal(plan.nextStore.cases[0].confirmationStatus, 'LEGACY_UNVERIFIED')
  assert.equal(plan.nextStore.cases[0].legacyApproved, true)
  assert.ok(Array.isArray(plan.nextStore.confirmations))
  assert.ok(Array.isArray(plan.nextStore.operations))
  assert.equal(businessFingerprint(raw.data), businessFingerprint(plan.nextStore))
  // The real store must not be written by planning.
  assert.equal(readRawStore(root).sha256, raw.sha256)
})

test('store migration：v3 再次规划是幂等的', () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const plan = planMigration(readRawStore(root).data)
  const second = planMigration(plan.nextStore)
  assert.equal(second.changed, false)
  assert.equal(second.fromSchemaVersion, 3)
  assert.deepEqual(second.addedArrays, [])
  assert.deepEqual(second.versionAdded, { requirements: 0, testpoints: 0, cases: 0 })
  assert.deepEqual(second.updatedAtAdded, { requirements: 0, testpoints: 0, cases: 0 })
  assert.equal(second.businessChanged, false)
})

test('store backup：复制文件并写 sha256 metadata', () => {
  const root = tempRoot()
  const file = writeStore(root, baseStore())
  const original = fs.readFileSync(file)
  const backup = backupStore(root, { reason: 'test' })
  assert.equal(backup.sha256, sha256(original))
  assert.equal(backup.schemaVersion, 1)
  assert.equal(fs.readFileSync(backup.file).equals(original), true)
  const meta = JSON.parse(fs.readFileSync(backup.metaFile, 'utf8'))
  assert.equal(meta.sha256, backup.sha256)
  assert.equal(meta.counts.cases, 1)
  assert.equal(listBackups(root).length, 1)
})

test('store migration：apply 写入 v3 并保留备份', () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const raw = readRawStore(root)
  const plan = planMigration(raw.data)
  const backup = backupStore(root, { reason: 'before-apply' })
  const applied = applyMigration(root, plan, { expectedSha256: raw.sha256, backup })
  assert.equal(applied.schemaVersion, 3)
  const after = readRawStore(root)
  assert.equal(after.data.schemaVersion, 3)
  assert.equal(after.data.cases[0].title, '案例')
  assert.equal(after.data.cases[0].confirmationStatus, 'LEGACY_UNVERIFIED')
  assert.equal(fs.existsSync(backup.file), true)
  assert.notEqual(after.sha256, raw.sha256)
})

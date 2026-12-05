import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import {
  createBackup,
  mutateStore,
  restoreBackup,
  verifyStore,
  withStoreFileLock,
} from '../src/store.mjs'
import { updateCase, approveRequirement } from '../src/domain.mjs'

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rwa-qa-safety-'))
  fs.mkdirSync(path.join(root, 'qa', 'manager', 'data'), { recursive: true })
  return root
}

function writeStore(root, data) {
  return fs.writeFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), JSON.stringify(data, null, 2) + '\n')
}

function baseStore() {
  return {
    schemaVersion: 1,
    project: { id: 'RWA', name: 'before' },
    modules: [],
    requirements: [{ id: 'M01-BR-001', title: '需求', status: 'APPROVED', version: 2 }],
    requirementVersions: [],
    testpoints: [],
    cases: [{ id: 'M01-TC-01', title: 'before', version: 2 }],
    runs: [],
    changes: [],
    counters: {},
  }
}

test('domain：expectedVersion 不匹配时返回 QA_VERSION_CONFLICT', () => {
  const store = baseStore()
  assert.throws(
    () => updateCase(store, { caseId: 'M01-TC-01', patch: { title: 'after' }, expectedVersion: 1 }),
    (error) => error.code === 'QA_VERSION_CONFLICT' && error.details.currentVersion === 2,
  )
  const updated = updateCase(store, { caseId: 'M01-TC-01', patch: { title: 'after' }, expectedVersion: 2 })
  assert.equal(updated.title, 'after')
  assert.equal(updated.version, 3)
  assert.throws(
    () => approveRequirement(store, { requirementId: 'M01-BR-001', approvedBy: 'user', approvalRef: 'x', expectedVersion: 1 }),
    (error) => error.code === 'QA_VERSION_CONFLICT',
  )
})

test('store：mutateStore 写前备份、写后审计、schema v3', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const result = await mutateStore(root, (store) => {
    store.project.name = 'after'
    return { case: store.cases[0] }
  }, { source: 'workbench', actor: 'user', action: 'update_case' })
  assert.equal(result.case.id, 'M01-TC-01')
  const after = JSON.parse(fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8'))
  assert.equal(after.schemaVersion, 4)
  assert.equal(after.project.name, 'after')
  assert.equal(after.operations.length, 1)
  assert.equal(after.operations[0].source, 'workbench')
  assert.equal(after.operations[0].targetType, 'case')
  assert.equal(after.operations[0].targetId, 'M01-TC-01')
  assert.equal(after.operations[0].action, 'update_case')
  const backups = fs.readdirSync(path.join(root, 'qa', 'manager', 'data', 'backups')).filter((name) => name.endsWith('.json') && !name.endsWith('.meta.json'))
  assert.ok(backups.length >= 1)
  assert.equal(verifyStore(root).ok, true)
})

test('store：restoreBackup 可恢复并保留恢复前备份', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const backup = createBackup(root, 'before-change')
  const original = fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8')
  await mutateStore(root, (store) => { store.project.name = 'changed'; return { case: store.cases[0] } }, { action: 'test' })
  const restored = restoreBackup(root, backup.backupId)
  assert.equal(restored.previousSha256.length, 64)
  const current = fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8')
  assert.equal(current, original)
})

test('store：文件锁互斥，超时返回 QA_STORE_LOCKED', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  let release
  const held = withStoreFileLock(async () => {
    await new Promise((resolve) => { release = resolve })
  }, { cwd: root, timeoutMs: 2000 })
  await new Promise((resolve) => setTimeout(resolve, 30))
  await assert.rejects(
    withStoreFileLock(async () => {}, { cwd: root, timeoutMs: 80 }),
    (error) => error.code === 'QA_STORE_LOCKED',
  )
  release()
  await held
})


test('store：从子目录写入也能找到根并备份', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const subdir = path.join(root, 'qa', 'plugin')
  fs.mkdirSync(subdir, { recursive: true })
  await mutateStore(subdir, (store) => {
    store.project.name = 'from-subdir'
    return { case: store.cases[0] }
  }, { action: 'subdir_write' })
  const after = JSON.parse(fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8'))
  assert.equal(after.project.name, 'from-subdir')
  const backups = fs.readdirSync(path.join(root, 'qa', 'manager', 'data', 'backups')).filter((name) => name.endsWith('.json') && !name.endsWith('.meta.json'))
  assert.ok(backups.length >= 1)
})

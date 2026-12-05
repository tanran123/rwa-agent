import assert from 'node:assert/strict'
import test from 'node:test'
import { planV4Migration, V4_ARRAYS, businessFingerprintV4 } from '../src/schema-v4.mjs'
import { assetTierOf, canPromote, riskClassOf } from '../src/domain/asset-tier.mjs'
import { createEvent, eventKey, listEvents } from '../src/services/events/event-store.mjs'
import { createTask, updateTask } from '../src/services/workflow/task-store.mjs'
import { buildContextPack } from '../src/services/workflow/context-pack.mjs'

function baseStore() {
  return {
    schemaVersion: 3,
    modules: [{ id: 'M01', name: 'M01' }],
    requirements: [{ id: 'M01-BR-001', module: 'M01', title: 'req' }],
    testpoints: [{ id: 'M01-TP-02', module: 'M01', title: 'tp' }],
    cases: [{ id: 'M01-TC-02', module: 'M01', title: 'tc' }],
    changes: [{ changeId: 'CHG-1', commit: 'df15c29' }],
    counters: {},
  }
}

test('schema v4：只加 P1 集合，业务指纹不变', () => {
  const store = baseStore()
  const plan = planV4Migration(store)
  assert.equal(plan.fromSchemaVersion, 3)
  assert.equal(plan.toSchemaVersion, 4)
  assert.deepEqual(plan.addedArrays, V4_ARRAYS)
  assert.equal(plan.businessChanged, false)
  assert.equal(businessFingerprintV4(store), businessFingerprintV4(plan.nextStore))
  assert.equal(plan.nextStore.requirements[0].title, 'req')
  assert.equal(plan.countsAfter.cases, 1)
  const second = planV4Migration(plan.nextStore)
  assert.equal(second.changed, false)
  assert.deepEqual(second.addedArrays, [])
})

test('asset tier：DRAFT → CANDIDATE 需质量门禁，CANDIDATE → BASELINE 需本人确认', () => {
  const draft = { status: 'PROPOSED', riskLevel: 'HIGH' }
  assert.equal(assetTierOf(draft), 'DRAFT')
  assert.equal(riskClassOf(draft), 'R3')
  assert.equal(canPromote(draft, 'CANDIDATE').ok, false)
  assert.equal(canPromote(draft, 'CANDIDATE', { qualityGatePassed: true }).ok, true)
  const candidate = { status: 'REVIEWED' }
  assert.equal(assetTierOf(candidate), 'CANDIDATE')
  assert.equal(canPromote(candidate, 'APPROVED_BASELINE').ok, false)
  assert.equal(canPromote(candidate, 'APPROVED_BASELINE', { confirmed: true }).ok, true)
  assert.equal(canPromote({ status: 'APPROVED', confirmationStatus: 'CONFIRMED' }, 'CANDIDATE').ok, false)
})

test('event store：同一事件幂等，不同 commit 生成新事件', () => {
  const store = baseStore()
  const input = { type: 'CODE_CHANGED', source: 'git', commit: 'df15c29', files: ['client/src/view/config/ExposureOverviewPage.vue'], module: 'M01' }
  const first = createEvent(store, input)
  const second = createEvent(store, input)
  assert.equal(first.eventId, second.eventId)
  assert.equal(store.events.length, 1)
  const other = createEvent(store, { ...input, commit: 'abc1234' })
  assert.notEqual(first.eventId, other.eventId)
  assert.equal(listEvents(store, { type: 'CODE_CHANGED' }).length, 2)
  assert.equal(eventKey(input), eventKey(input))
})

test('task store 与 context pack：任务/上下文可追溯', () => {
  const store = baseStore()
  const event = createEvent(store, { type: 'CODE_CHANGED', source: 'git', commit: 'df15c29', module: 'M01' })
  const context = buildContextPack(store, event, { maxCases: 1 })
  assert.equal(context.event.eventId, event.eventId)
  assert.equal(context.module, 'M01')
  assert.equal(context.cases.length, 1)
  assert.ok(context.sourceRefs.includes('case:M01-TC-02'))
  assert.equal(context.contextHash.length, 64)
  const task = createTask(store, {
    agentType: 'asset-governance',
    eventId: event.eventId,
    contextHash: context.contextHash,
    inputContextRef: 'ctx:' + context.contextId,
  })
  assert.equal(task.status, 'AUTO')
  const done = updateTask(store, task.taskId, { status: 'COMPLETED', qualityStatus: 'PASS' })
  assert.equal(done.status, 'COMPLETED')
  assert.ok(done.completedAt)
})

test('schema v4 apply：临时 store 可迁移并保留业务内容', async () => {
  const fs = await import('node:fs')
  const os = await import('node:os')
  const path = await import('node:path')
  const { applyV4Migration } = await import('../src/schema-v4.mjs')
  const { readRawStore } = await import('../src/store-maintenance.mjs')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rwa-qa-v4-'))
  fs.mkdirSync(path.join(root, 'qa', 'manager', 'data'), { recursive: true })
  fs.writeFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), JSON.stringify(baseStore(), null, 2) + '\n')
  const before = readRawStore(root)
  const applied = await applyV4Migration(root, { expectedSha256: before.sha256 })
  assert.equal(applied.schemaVersion, 4)
  const after = readRawStore(root)
  assert.equal(after.data.schemaVersion, 4)
  assert.equal(after.data.cases[0].title, 'tc')
  assert.ok(Array.isArray(after.data.events))
  assert.ok(Array.isArray(after.data.agentTasks))
  assert.equal(businessFingerprintV4(before.data), businessFingerprintV4(after.data))
  assert.ok(fs.existsSync(applied.backup.file))
})


import assert from 'node:assert/strict'
import test from 'node:test'
import {
  closeGovernanceTask,
  listGovernanceTasks,
  rescanGovernanceTask,
  syncGovernanceTasks,
  transferGovernanceTask,
} from '../src/services/governance/governance-task-service.mjs'
import { createCandidateBaseline } from '../src/services/governance/baseline-service.mjs'
import { updateCase } from '../src/domain.mjs'

function complete(overrides = {}) {
  return {
    id: 'M01-TC-02', module: 'M01', title: 'complete', status: 'PROPOSED', version: 1,
    objective: 'obj', priority: 'P0', riskLevel: 'HIGH', requirementIds: ['M01-BR-001'],
    testpointIds: ['M01-TP-02'], preconditions: ['pre'], testData: [{ a: 1 }],
    steps: [{ n: 1, action: '打开', expected: '显示' }], expectedResults: ['显示'],
    assertions: [{ type: 'text' }], testLayers: ['UI'], evidenceRequirements: ['截图'],
    businessReferences: ['qa/test-cases/example.md'], ...overrides,
  }
}

function store() {
  return {
    schemaVersion: 4,
    modules: [{ id: 'M01', name: 'M01' }],
    requirements: [{ id: 'M01-BR-001', module: 'M01', title: 'req' }],
    testpoints: [{ id: 'M01-TP-02', module: 'M01', title: 'tp', status: 'PROPOSED', version: 1, requirementIds: ['M01-BR-001'] }],
    cases: [complete(), { id: 'M01-TC-03', module: 'M01', title: 'incomplete', status: 'PROPOSED', version: 1, requirementIds: ['M01-BR-001'], testpointIds: [] }],
    qualityGates: [], governanceTasks: [], baselines: [], baselineItems: [], counters: {},
  }
}

function gateFor(targetType, targetId, decision, failed = []) {
  return {
    gateId: 'G-' + targetType + '-' + targetId + '-' + Math.random().toString(16).slice(2),
    targetType, targetId, module: 'M01', decision,
    summary: { mandatoryFailed: decision === 'CANDIDATE' ? 0 : failed.length },
    checks: failed.map((id) => ({ id, status: 'FAIL' })),
    createdAt: new Date().toISOString(),
  }
}

test('治理任务：REVIEW 对象生成任务，含原因/动作/优先级', () => {
  const s = store()
  s.qualityGates.push(gateFor('case', 'M01-TC-03', 'REVIEW', ['completeness', 'traceability']))
  const result = syncGovernanceTasks(s, { module: 'M01' })
  assert.equal(result.created, 1)
  const task = listGovernanceTasks(s, { module: 'M01' })[0]
  assert.equal(task.targetId, 'M01-TC-03')
  assert.ok(task.reason.includes('completeness'))
  assert.equal(task.suggestedAction, 'COMPLETE_FIELDS')
  assert.ok(['P0', 'P1', 'P2', 'P3'].includes(task.priority))
  assert.equal(task.status, 'OPEN')
})

test('治理任务：重扫未改善保持 REVIEW，改善后自动关闭', () => {
  const s = store()
  s.qualityGates.push(gateFor('case', 'M01-TC-03', 'REVIEW', ['completeness']))
  syncGovernanceTasks(s, { module: 'M01' })
  const task = listGovernanceTasks(s)[0]
  const still = rescanGovernanceTask(s, task.taskId, { expectedVersion: 1 })
  assert.equal(still.task.status, 'REVIEW')
  assert.equal(still.gate.decision, 'REVIEW')

  Object.assign(s.cases[1], complete({ id: 'M01-TC-03', version: 2 }))
  const closed = rescanGovernanceTask(s, task.taskId, { expectedVersion: 2 })
  assert.equal(closed.gate.decision, 'CANDIDATE')
  assert.equal(closed.task.status, 'CLOSED')
})

test('治理任务：关闭前必须通过门禁；转人工不需要门禁', () => {
  const s = store()
  s.qualityGates.push(gateFor('case', 'M01-TC-03', 'REVIEW', ['completeness']))
  syncGovernanceTasks(s, { module: 'M01' })
  const task = listGovernanceTasks(s)[0]
  assert.throws(
    () => closeGovernanceTask(s, task.taskId, { expectedVersion: 1 }),
    (error) => error.code === 'QA_GOVERNANCE_GATE_FAILED',
  )
  const transferred = transferGovernanceTask(s, task.taskId, { expectedVersion: 1, note: '需要业务确认' })
  assert.equal(transferred.task.status, 'TRANSFERRED')
  assert.equal(transferred.task.owner, 'user')
})

test('治理任务：通过门禁后才可进入 Candidate Baseline', () => {
  const s = store()
  s.qualityGates.push(gateFor('case', 'M01-TC-03', 'REVIEW', ['completeness']))
  syncGovernanceTasks(s, { module: 'M01' })
  const task = listGovernanceTasks(s)[0]
  Object.assign(s.cases[1], complete({ id: 'M01-TC-03', version: 2 }))
  const closed = closeGovernanceTask(s, task.taskId, { expectedVersion: 1 })
  assert.equal(closed.task.status, 'CLOSED')
  const { baseline, items } = createCandidateBaseline(s, { module: 'M01', label: 'after close' })
  assert.equal(baseline.status, 'CANDIDATE')
  assert.ok(items.some((item) => item.targetId === 'M01-TC-03'))
})

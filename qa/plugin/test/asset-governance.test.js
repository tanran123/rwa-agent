import assert from 'node:assert/strict'
import test from 'node:test'
import { runAssetGovernance } from '../src/services/governance/asset-governance-agent.mjs'
import { createCandidateBaseline } from '../src/services/governance/baseline-service.mjs'
import { evaluateCaseGate } from '../src/domain/quality-gates.mjs'

function completeCase(overrides = {}) {
  return {
    id: 'M01-TC-02', module: 'M01', title: 'complete', status: 'AUTOMATED', version: 3,
    objective: 'obj', priority: 'P0', riskLevel: 'HIGH', requirementIds: ['M01-BR-001'],
    testpointIds: ['M01-TP-02'], preconditions: ['pre'], testData: [{ a: 1 }],
    steps: [{ n: 1, action: '打开页面', expected: '显示' }], expectedResults: ['显示'],
    assertions: [{ type: 'text' }], testLayers: ['UI'], evidenceRequirements: ['截图'],
    businessReferences: ['qa/test-cases/module-01-exposure-test-points-v2.md#TP-02'],
    automation: 'qa/tests/e2e/module01-exposure.spec.js', ...overrides,
  }
}

function store() {
  return {
    schemaVersion: 4,
    modules: [{ id: 'M01', name: 'M01' }],
    requirements: [{ id: 'M01-BR-001', module: 'M01', title: 'req' }],
    testpoints: [
      { id: 'M01-TP-02', module: 'M01', title: 'tp2', status: 'APPROVED', version: 2, objective: 'o', scenario: 's', dimension: 'D03', riskLevel: 'HIGH', sourceEvidence: ['doc'], expectedCoverage: 'c', requirementIds: ['M01-BR-001'] },
      { id: 'M01-TP-03', module: 'M01', title: 'tp3', status: 'PROPOSED', version: 1, requirementIds: ['M01-BR-001'] },
    ],
    cases: [completeCase(), { id: 'M01-TC-03', module: 'M01', title: 'incomplete', status: 'PROPOSED', version: 1, requirementIds: ['M01-BR-001'], testpointIds: [] }],
    events: [], agentTasks: [], agentRuns: [], qualityGates: [], baselines: [], baselineItems: [],
    changes: [], counters: {},
  }
}

test('quality gate：完整案例 CANDIDATE，不完整案例 REVIEW', () => {
  const s = store()
  assert.equal(evaluateCaseGate(s, s.cases[0]).decision, 'CANDIDATE')
  assert.equal(evaluateCaseGate(s, s.cases[1]).decision, 'REVIEW')
})

test('asset governance：写任务/门禁，但不改资产内容', () => {
  const s = store()
  const before = JSON.stringify(s.cases)
  const report = runAssetGovernance(s, { module: 'M01' })
  assert.equal(report.counts.cases, 2)
  assert.equal(report.counts.candidate, 2)
  assert.equal(report.counts.review, 2)
  assert.equal(s.events.length, 1)
  assert.equal(s.agentTasks.length, 1)
  assert.equal(s.agentRuns.length, 1)
  assert.equal(s.qualityGates.length, 4)
  assert.equal(report.task.status, 'REVIEW')
  assert.equal(JSON.stringify(s.cases), before)
})

test('candidate baseline：只包含通过门禁的资产，不产生 APPROVED', () => {
  const s = store()
  const report = runAssetGovernance(s, { module: 'M01' })
  assert.ok(report.gates.some((gate) => gate.decision === 'CANDIDATE'))
  const { baseline, items } = createCandidateBaseline(s, { module: 'M01', label: 'M01 slice' })
  assert.equal(baseline.status, 'CANDIDATE')
  assert.equal(baseline.confirmationId, '')
  assert.equal(items.length, 2)
  assert.deepEqual(items.map((item) => item.targetId).sort(), ['M01-TC-02', 'M01-TP-02'])
  assert.equal(s.baselines.length, 1)
  assert.equal(s.baselines[0].snapshotHash.length, 64)
})

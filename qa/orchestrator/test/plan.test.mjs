import test from 'node:test'
import assert from 'node:assert/strict'
import { buildPlan, filterPlanToCases } from '../lib/plan.mjs'
import { compareFingerprints } from '../lib/fingerprint.mjs'

function store() {
  return {
    baselines: [{ baselineId: 'B1', module: 'M01', status: 'APPROVED_BASELINE', immutable: true, approvedAt: '2026-01-01' }],
    baselineItems: [{ baselineId: 'B1', targetType: 'case', targetId: 'M01-TC-01' }],
    testpoints: [
      { id: 'M01-TP-01', module: 'M01' },
      { id: 'M01-TP-02', module: 'M01' },
    ],
    cases: [
      { id: 'M01-TC-01', module: 'M01', title: 'a', status: 'AUTOMATED', automation: 'qa/tests/e2e/a.spec.js', riskLevel: 'CRITICAL', caseVersion: 1, testpointIds: ['M01-TP-01'] },
      { id: 'M01-TC-02', module: 'M01', title: 'b', status: 'APPROVED', automation: 'qa/tests/e2e/b.spec.js', riskLevel: 'HIGH', caseVersion: 2, testpointIds: ['M01-TP-02'] },
      { id: 'M01-TC-03', module: 'M01', title: 'c', status: 'PROPOSED', automation: 'qa/tests/e2e/c.spec.js', riskLevel: 'LOW', caseVersion: 1, testpointIds: [] },
    ],
  }
}

test('formal 只选正式基线内已确认案例', () => {
  const plan = buildPlan(store(), { module: 'M01', level: 'A3', formal: true })
  assert.deepEqual(plan.selected.map((item) => item.caseId), ['M01-TC-01'])
  assert.equal(plan.excluded.find((item) => item.caseId === 'M01-TC-02').reason, '不在正式版本内')
  assert.equal(plan.excluded.find((item) => item.caseId === 'M01-TC-03').reason, '尚未确认')
})

test('daily 只选正式基线外的已确认案例', () => {
  const plan = buildPlan(store(), { module: 'M01', level: 'A1', formal: false })
  assert.deepEqual(plan.selected.map((item) => item.caseId), ['M01-TC-02'])
  assert.equal(plan.excluded.find((item) => item.caseId === 'M01-TC-01').reason, '已进入正式版本，应由正式批次执行')
})

test('排除项必须有原因，覆盖按选中案例计算', () => {
  const plan = buildPlan(store(), { module: 'M01', level: 'A0', formal: false })
  assert.ok(plan.excluded.every((item) => item.reason))
  assert.equal(plan.coverage.testpoints, 2)
  assert.equal(plan.coverage.covered, 1)
  assert.equal(plan.coverage.missing, 1)
})

test('回归只保留指定案例，其余标记为回归范围外', () => {
  const plan = {
    module: 'M01', mode: 'daily', level: 'A0', baselineId: '', generatedAt: '',
    selected: [{ caseId: 'M01-TC-01', title: 'a' }, { caseId: 'M01-TC-02', title: 'b' }],
    excluded: [],
    coverage: { testpoints: 2, covered: 2, missing: 0 },
  }
  const filtered = filterPlanToCases(plan, ['M01-TC-02'])
  assert.deepEqual(filtered.selected.map((item) => item.caseId), ['M01-TC-02'])
  assert.ok(filtered.excluded.some((item) => item.reason === '回归范围外'))
})

test('指纹比较：相同/不同', () => {
  const a = { appSha: 'a'.repeat(40), businessTreeHash: 'x', dirty: false, dirtyPaths: [] }
  assert.equal(compareFingerprints(a, { ...a }).same, true)
  assert.equal(compareFingerprints(a, { ...a, appSha: 'b'.repeat(40) }).same, false)
  assert.equal(compareFingerprints(a, { ...a, dirty: true, dirtyPaths: ['server/src/index.js'] }).same, false)
})

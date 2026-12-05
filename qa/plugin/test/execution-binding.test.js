import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveApprovedCase } from '../src/services/automation/execution-binding.mjs'
import { caseHash } from '../src/domain.mjs'

function store() {
  const item = { id: 'M01-TC-02', module: 'M01', title: 'case', status: 'AUTOMATED', version: 3 }
  return {
    cases: [item],
    baselines: [{ baselineId: 'BASE-APR-1', status: 'APPROVED_BASELINE', immutable: true, approvedAt: '2026-12-04T00:00:00.000Z', module: 'M01', snapshotHash: 's' }],
    baselineItems: [{ baselineId: 'BASE-APR-1', targetType: 'case', targetId: 'M01-TC-02', version: 3, hash: caseHash(item) }],
  }
}

test('execution binding：案例在 Approved Baseline 中且版本/hash 一致才可执行', () => {
  const s = store()
  const result = resolveApprovedCase(s, 'M01-TC-02')
  assert.equal(result.baseline.baselineId, 'BASE-APR-1')
  assert.equal(result.caseHash, caseHash(s.cases[0]))
})

test('execution binding：未进入 Approved Baseline 的案例拒绝执行', () => {
  const s = store()
  s.baselineItems = []
  assert.throws(
    () => resolveApprovedCase(s, 'M01-TC-02'),
    (error) => error.code === 'QA_EXECUTION_BASELINE_NOT_FOUND',
  )
})

test('execution binding：案例版本或内容变化后旧基线失效', () => {
  const s = store()
  s.cases[0].version = 4
  assert.throws(
    () => resolveApprovedCase(s, 'M01-TC-02'),
    (error) => error.code === 'QA_EXECUTION_BASELINE_STALE',
  )
  s.cases[0].version = 3
  s.cases[0].steps = [{ n: 1, action: 'changed' }]
  assert.throws(
    () => resolveApprovedCase(s, 'M01-TC-02'),
    (error) => error.code === 'QA_EXECUTION_BASELINE_STALE',
  )
})

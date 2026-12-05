import assert from 'node:assert/strict'
import test from 'node:test'
import { createTestBatch, getTestBatch } from '../src/services/assistant/test-batch-service.mjs'

function store() {
  return {
    cases: [
      { id: 'M01-TC-01', module: 'M01', title: 'daily', status: 'APPROVED', automation: 'qa/tests/e2e/a.spec.js' },
      { id: 'M01-TC-02', module: 'M01', title: 'formal', status: 'AUTOMATED', automation: 'qa/tests/e2e/a.spec.js' },
      { id: 'M01-TC-03', module: 'M01', title: 'draft', status: 'PROPOSED', automation: 'qa/tests/e2e/a.spec.js' },
      { id: 'M01-TC-04', module: 'M01', title: 'manual', status: 'APPROVED' },
    ],
    baselines: [{ baselineId: 'BASE-A', module: 'M01', status: 'APPROVED_BASELINE', approvedAt: '2026-12-05T00:00:00.000Z' }],
    baselineItems: [{ baselineId: 'BASE-A', targetType: 'case', targetId: 'M01-TC-02', version: 1, hash: 'h' }],
    testRequests: [],
  }
}

test('批次规划：正式批次只选正式版本内已确认且可自动化的案例', () => {
  const s = store()
  const batch = createTestBatch(s, { module: 'M01', mode: 'FORMAL_BATCH' })
  assert.equal(batch.plan.selected.length, 1)
  assert.equal(batch.plan.selected[0].caseId, 'M01-TC-02')
  assert.equal(batch.plan.counts.total, 4)
  assert.equal(batch.plan.counts.confirmed, 3)
  assert.equal(batch.plan.counts.automated, 2)
  assert.equal(batch.plan.counts.formalCoverage, 1)
  assert.equal(batch.plan.counts.excluded, 3)
  assert.equal(batch.mode, 'FORMAL_BATCH')
  assert.equal(batch.status, 'PLANNED')
})

test('批次规划：日常批次只选正式版本外已确认且可自动化的案例', () => {
  const s = store()
  const batch = createTestBatch(s, { module: 'M01', mode: 'DAILY_BATCH' })
  assert.equal(batch.plan.selected.length, 1)
  assert.equal(batch.plan.selected[0].caseId, 'M01-TC-01')
  assert.equal(batch.plan.selected[0].formal, false)
  assert.ok(batch.plan.excluded.some((item) => item.caseId === 'M01-TC-02' && item.reason.includes('正式版本')))
  assert.ok(batch.plan.excluded.some((item) => item.caseId === 'M01-TC-04' && item.reason.includes('自动化')))
})

test('批次可持久化并按 ID 读取', () => {
  const s = store()
  const batch = createTestBatch(s, { module: 'M01', mode: 'FORMAL_BATCH' })
  assert.equal(getTestBatch(s, batch.requestId).requestId, batch.requestId)
  assert.equal(s.testRequests.length, 1)
})

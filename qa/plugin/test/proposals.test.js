import assert from 'node:assert/strict'
import test from 'node:test'
import { applyProposal, createProposal, proposalDiff, rejectProposal } from '../src/proposals.mjs'
import { updateCase } from '../src/domain.mjs'

function store() {
  return {
    schemaVersion: 3,
    modules: [{ id: 'M01', name: 'M01' }],
    requirements: [{ id: 'M01-BR-001', title: 'req', version: 1 }],
    testpoints: [{ id: 'M01-TP-01', title: 'tp', version: 1 }],
    cases: [{ id: 'M01-TC-01', module: 'M01', title: 'old', status: 'PROPOSED', version: 1 }],
    proposals: [],
  }
}

test('proposal：创建不修改正式对象，apply 后才写入', () => {
  const s = store()
  const proposal = createProposal(s, {
    targetType: 'case', targetId: 'M01-TC-01', patch: { title: 'new' }, rationale: 'test', confidence: 'CONFIRMED',
  })
  assert.equal(proposal.status, 'PROPOSED')
  assert.equal(s.cases[0].title, 'old')
  assert.equal(proposal.after.title, 'new')
  assert.deepEqual(proposalDiff(proposal).map((row) => row.field), ['title'])
  const snake = createProposal(s, { targetType: 'case', targetId: 'M01-TC-01', patch: { risk_level: 'HIGH' } })
  assert.equal(snake.after.riskLevel, 'HIGH')
  const applied = applyProposal(s, { proposalId: proposal.proposalId })
  assert.equal(s.cases[0].title, 'new')
  assert.equal(applied.proposal.status, 'APPLIED')
  assert.notEqual(applied.entity.status, 'APPROVED')
})

test('proposal：baseVersion 过期后不能应用', () => {
  const s = store()
  const proposal = createProposal(s, { targetType: 'case', targetId: 'M01-TC-01', patch: { title: 'new' } })
  updateCase(s, { caseId: 'M01-TC-01', patch: { title: 'changed' }, expectedVersion: 1 })
  assert.throws(
    () => applyProposal(s, { proposalId: proposal.proposalId }),
    (error) => error.code === 'QA_VERSION_CONFLICT',
  )
})

test('proposal：可以拒绝，不能对已批准对象创建', () => {
  const s = store()
  const proposal = createProposal(s, { targetType: 'case', targetId: 'M01-TC-01', patch: { title: 'new' } })
  const rejected = rejectProposal(s, { proposalId: proposal.proposalId, note: 'no' })
  assert.equal(rejected.status, 'REJECTED')
  s.cases[0].status = 'APPROVED'
  assert.throws(
    () => createProposal(s, { targetType: 'case', targetId: 'M01-TC-01', patch: { title: 'x' } }),
    (error) => error.code === 'QA_PROPOSAL_APPROVED_TARGET',
  )
})

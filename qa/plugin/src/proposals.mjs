import crypto from 'node:crypto'
import { QaError } from './store.mjs'
import {
  updateCase,
  updateRequirement,
  updateTestpoint,
} from './domain.mjs'

export const PROPOSAL_STATUSES = ['PROPOSED', 'APPLIED', 'REJECTED', 'SUPERSEDED']
export const PROPOSAL_CONFIDENCE = ['CONFIRMED', 'INFERRED', 'UNKNOWN']

const TARGETS = {
  requirement: { list: 'requirements', update: updateRequirement, idKey: 'requirementId' },
  testpoint: { list: 'testpoints', update: updateTestpoint, idKey: 'testpointId' },
  case: { list: 'cases', update: updateCase, idKey: 'caseId' },
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function proposalId() {
  return 'PROP-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase()
}

function targetDef(type) {
  const def = TARGETS[type]
  if (!def) throw new QaError('QA_PROPOSAL_TARGET', 'target_type 只能是 requirement / testpoint / case')
  return def
}

function findTarget(store, type, id) {
  const def = targetDef(type)
  const item = (store[def.list] || []).find((entry) => entry.id === id)
  if (!item) throw new QaError('QA_PROPOSAL_TARGET_NOT_FOUND', '目标不存在：' + type + '/' + id)
  return item
}

function assertNotApproved(entity) {
  if (entity.status === 'APPROVED' || entity.status === 'AUTOMATED') {
    throw new QaError('QA_PROPOSAL_APPROVED_TARGET', '不能对已批准对象直接生成修改提案；请先走复核/降级流程')
  }
}

const PATCH_KEYS = {
  requirement: {
    business_reason: 'businessReason',
    acceptance_criteria: 'acceptanceCriteria',
    parent_requirement_id: 'parentRequirementId',
    related_code: 'relatedCode',
  },
  testpoint: {
    risk_level: 'riskLevel',
    requirement_ids: 'requirementIds',
    source_evidence: 'sourceEvidence',
    expected_coverage: 'expectedCoverage',
  },
  case: {
    risk_level: 'riskLevel',
    test_data: 'testData',
    expected_results: 'expectedResults',
    test_layers: 'testLayers',
    requirement_ids: 'requirementIds',
    testpoint_ids: 'testpointIds',
    business_references: 'businessReferences',
    evidence_requirements: 'evidenceRequirements',
    source_change_id: 'sourceChangeId',
    blocked_reason: 'blockedReason',
    data_strategy: 'dataStrategy',
    known_issues: 'knownIssues',
  },
}

function normalizePatch(type, value) {
  const map = PATCH_KEYS[type] || {}
  const out = {}
  for (const [key, item] of Object.entries(safePatch(value))) {
    out[map[key] || key] = item
  }
  return out
}

function safePatch(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new QaError('QA_PROPOSAL_PATCH', 'patch 必须是对象')
  }
  return value
}

/**
 * Create an Agent/manual proposal without mutating the live store. Validation
 * runs against a clone through the same domain update functions used by writes.
 */
export function createProposal(store, input = {}) {
  const type = text(input.targetType)
  const def = targetDef(type)
  const id = text(input.targetId)
  const target = findTarget(store, type, id)
  assertNotApproved(target)
  const patch = normalizePatch(type, input.patch)
  const baseVersion = input.baseVersion == null ? (Number(target.version) || 1) : Number(input.baseVersion)
  if (!Number.isFinite(baseVersion) || baseVersion < 1) {
    throw new QaError('QA_PROPOSAL_VERSION', 'base_version 必须是正整数')
  }
  if (baseVersion !== (Number(target.version) || 1)) {
    throw new QaError('QA_VERSION_CONFLICT', '目标版本已变化，请重新生成建议', {
      currentVersion: Number(target.version) || 1,
      expectedVersion: baseVersion,
    })
  }
  const clone = structuredClone(store)
  const updated = def.update(clone, {
    [def.idKey]: id,
    patch,
    expectedVersion: baseVersion,
    note: text(input.rationale) || 'AI 修改建议',
    updatedBy: text(input.createdBy) || 'agent',
  })
  assertNotApproved(updated)
  const proposal = {
    proposalId: proposalId(),
    targetType: type,
    targetId: id,
    module: target.module || '',
    baseVersion,
    beforeVersion: baseVersion,
    afterVersion: Number(updated.version) || baseVersion,
    before: structuredClone(target),
    after: structuredClone(updated),
    patch: structuredClone(patch),
    rationale: text(input.rationale),
    confidence: PROPOSAL_CONFIDENCE.includes(input.confidence) ? input.confidence : 'INFERRED',
    source: text(input.source) || 'agent',
    createdBy: text(input.createdBy) || 'agent',
    createdAt: new Date().toISOString(),
    status: 'PROPOSED',
    reviewedAt: '',
    appliedVersion: null,
  }
  if (!Array.isArray(store.proposals)) store.proposals = []
  store.proposals.push(proposal)
  return proposal
}

export function listProposals(store, { status, targetType, targetId, module } = {}) {
  return (store.proposals || []).filter((item) => (
    (!status || item.status === status)
    && (!targetType || item.targetType === targetType)
    && (!targetId || item.targetId === targetId)
    && (!module || item.module === module)
  )).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

/**
 * Apply a proposal as an edit. It never writes APPROVED: updateX will return
 * REVIEWED for a previously approved target, and PROPOSED otherwise.
 */
export function applyProposal(store, input = {}) {
  const proposal = (store.proposals || []).find((item) => item.proposalId === input.proposalId)
  if (!proposal) throw new QaError('QA_PROPOSAL_NOT_FOUND', '建议不存在：' + input.proposalId)
  if (proposal.status !== 'PROPOSED') {
    throw new QaError('QA_PROPOSAL_STATUS', '建议当前状态不允许应用：' + proposal.status)
  }
  const def = targetDef(proposal.targetType)
  const target = findTarget(store, proposal.targetType, proposal.targetId)
  assertNotApproved(target)
  if ((Number(target.version) || 1) !== proposal.baseVersion) {
    throw new QaError('QA_VERSION_CONFLICT', '目标版本已变化，建议已过期', {
      currentVersion: Number(target.version) || 1,
      expectedVersion: proposal.baseVersion,
    })
  }
  const updated = def.update(store, {
    [def.idKey]: proposal.targetId,
    patch: proposal.patch,
    expectedVersion: proposal.baseVersion,
    note: text(input.note) || ('应用建议 ' + proposal.proposalId),
    updatedBy: text(input.updatedBy) || 'user',
  })
  assertNotApproved(updated)
  proposal.status = 'APPLIED'
  proposal.reviewedAt = new Date().toISOString()
  proposal.appliedVersion = Number(updated.version) || null
  return { proposal, entity: updated }
}

export function rejectProposal(store, input = {}) {
  const proposal = (store.proposals || []).find((item) => item.proposalId === input.proposalId)
  if (!proposal) throw new QaError('QA_PROPOSAL_NOT_FOUND', '建议不存在：' + input.proposalId)
  if (proposal.status !== 'PROPOSED') {
    throw new QaError('QA_PROPOSAL_STATUS', '建议当前状态不允许拒绝：' + proposal.status)
  }
  proposal.status = 'REJECTED'
  proposal.reviewedAt = new Date().toISOString()
  proposal.reviewNote = text(input.note)
  return proposal
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b)
}

const DIFF_IGNORED = new Set([
  'version', 'caseVersion', 'updatedAt', 'createdAt', 'lastOperationId',
  'statusHistory', 'legacyApproved', 'confirmationStatus',
])

export function proposalDiff(proposal) {
  const before = proposal.before || {}
  const after = proposal.after || {}
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).sort()
  return keys
    .filter((key) => !DIFF_IGNORED.has(key))
    .filter((key) => !same(before[key], after[key]))
    .map((key) => ({ field: key, before: before[key], after: after[key] }))
}

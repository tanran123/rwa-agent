import crypto from 'node:crypto'
import { caseHash, requirementHash, testpointHash } from '../../domain.mjs'
import { QaError } from '../../store.mjs'

function hashFor(type, item) {
  if (type === 'case') return caseHash(item)
  if (type === 'testpoint') return testpointHash(item)
  return requirementHash(item)
}

/**
 * Create an immutable CANDIDATE baseline from passed quality gates. This never
 * creates an APPROVED baseline; that requires the user's confirmation token.
 */
export function createCandidateBaseline(store, { module = 'M01', label = '', gateIds = [] } = {}) {
  const gates = (store.qualityGates || []).filter((gate) => (
    gate.module === module
    && gate.decision === 'CANDIDATE'
    && (!gateIds.length || gateIds.includes(gate.gateId))
  ))
  const latest = new Map()
  for (const gate of gates) latest.set(gate.targetType + ':' + gate.targetId, gate)
  if (!latest.size) throw new Error('没有可用的 CANDIDATE 质量门禁；请先运行 asset governance scan')
  const items = []
  for (const gate of latest.values()) {
    const list = gate.targetType === 'case' ? store.cases : gate.targetType === 'testpoint' ? store.testpoints : store.requirements
    const item = (list || []).find((entry) => entry.id === gate.targetId)
    if (!item) continue
    items.push({
      targetType: gate.targetType,
      targetId: item.id,
      version: item.version || item.caseVersion || 1,
      hash: hashFor(gate.targetType, item),
      gateId: gate.gateId,
      module: item.module || module,
    })
  }
  if (!items.length) throw new Error('质量门禁未匹配到资产')
  const baselineId = 'BASE-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex')
  const snapshotHash = computeSnapshotHash(items)
  const baseline = {
    baselineId,
    module,
    label: label || (module + ' candidate baseline'),
    status: 'CANDIDATE',
    version: 1,
    itemIds: items.map((item) => item.targetType + ':' + item.targetId),
    snapshotHash,
    createdAt: new Date().toISOString(),
    approvedAt: '',
    approvedBy: '',
    confirmationId: '',
    approvedBaselineId: '',
    immutable: false,
  }
  if (!Array.isArray(store.baselines)) store.baselines = []
  if (!Array.isArray(store.baselineItems)) store.baselineItems = []
  store.baselines.push(baseline)
  for (const item of items) {
    store.baselineItems.push({ baselineId, ...item })
  }
  return { baseline, items }
}

function snapshotItems(items) {
  return (items || []).map((item) => {
    const copy = { ...item }
    delete copy.baselineId
    delete copy.sourceBaselineId
    delete copy.immutable
    return copy
  })
}

export function computeSnapshotHash(items) {
  return crypto.createHash('sha256').update(JSON.stringify(snapshotItems(items))).digest('hex')
}

function itemHash(type, item) {
  if (type === 'case') return caseHash(item)
  if (type === 'testpoint') return testpointHash(item)
  return requirementHash(item)
}

function baselineItems(store, baselineId) {
  return (store.baselineItems || []).filter((item) => item.baselineId === baselineId)
}

export function baselineItemsOf(store, baselineId) {
  return baselineItems(store, baselineId)
}

/**
 * Human-only baseline approval. It verifies every item version/hash against the
 * candidate snapshot, creates a new immutable APPROVED_BASELINE row, and never
 * mutates the source candidate or the assets themselves.
 */
export function approveBaseline(store, { baselineId, confirmationId, note = '', confirmedBy = 'user' } = {}) {
  const candidate = (store.baselines || []).find((item) => item.baselineId === baselineId)
  if (!candidate) throw new QaError('QA_BASELINE_NOT_FOUND', '基线不存在：' + baselineId)
  if (candidate.status !== 'CANDIDATE') {
    throw new QaError('QA_BASELINE_STATUS', '只有 CANDIDATE 基线可以批准，当前：' + candidate.status)
  }
  if (candidate.approvedBaselineId) {
    throw new QaError('QA_BASELINE_ALREADY_APPROVED', '该候选基线已经批准：' + candidate.approvedBaselineId)
  }
  const items = baselineItems(store, baselineId)
  if (!items.length) throw new QaError('QA_BASELINE_EMPTY', '候选基线没有条目')
  if (computeSnapshotHash(items) !== candidate.snapshotHash) {
    throw new QaError('QA_BASELINE_STALE', '候选基线快照与条目不一致，请重新生成候选基线')
  }
  for (const item of items) {
    const list = item.targetType === 'case' ? store.cases : item.targetType === 'testpoint' ? store.testpoints : store.requirements
    const target = (list || []).find((entry) => entry.id === item.targetId)
    if (!target) throw new QaError('QA_BASELINE_TARGET_MISSING', '基线条目目标不存在：' + item.targetId)
    if ((Number(target.version) || 1) !== Number(item.version)) {
      throw new QaError('QA_BASELINE_STALE', '资产版本已变化，不能批准旧候选基线：' + item.targetId, {
        targetId: item.targetId,
        currentVersion: Number(target.version) || 1,
        baselineVersion: item.version,
      })
    }
    if (itemHash(item.targetType, target) !== item.hash) {
      throw new QaError('QA_BASELINE_STALE', '资产内容已变化，不能批准旧候选基线：' + item.targetId, { targetId: item.targetId })
    }
  }

  const approved = {
    baselineId: 'BASE-APR-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    module: candidate.module,
    label: candidate.label + ' · approved',
    status: 'APPROVED_BASELINE',
    version: 1,
    sourceBaselineId: candidate.baselineId,
    itemIds: candidate.itemIds.slice(),
    snapshotHash: candidate.snapshotHash,
    createdAt: new Date().toISOString(),
    approvedAt: new Date().toISOString(),
    approvedBy: confirmedBy,
    confirmationId: confirmationId || '',
    immutable: true,
  }
  if (!Array.isArray(store.baselines)) store.baselines = []
  if (!Array.isArray(store.baselineItems)) store.baselineItems = []
  store.baselines.push(approved)
  for (const item of items) {
    store.baselineItems.push({
      ...item,
      baselineId: approved.baselineId,
      sourceBaselineId: candidate.baselineId,
      immutable: true,
    })
  }
  candidate.approvedBaselineId = approved.baselineId
  candidate.approvedAt = approved.approvedAt
  candidate.approvedBy = confirmedBy
  candidate.confirmationId = confirmationId || ''
  if (!Array.isArray(store.auditEvents)) store.auditEvents = []
  store.auditEvents.push({
    eventId: 'AUD-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    actorType: 'user',
    actorId: 'user',
    action: 'approve_baseline',
    targetType: 'baseline',
    targetId: approved.baselineId,
    sourceBaselineId: candidate.baselineId,
    beforeHash: candidate.snapshotHash,
    afterHash: approved.snapshotHash,
    sourceTaskId: '',
    policyDecision: 'HUMAN_CONFIRMATION',
    note,
    createdAt: approved.approvedAt,
  })
  return { candidate, baseline: approved, items: items.map((item) => ({ ...item, baselineId: approved.baselineId })) }
}

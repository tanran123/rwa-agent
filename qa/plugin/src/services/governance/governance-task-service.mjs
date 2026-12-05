import crypto from 'node:crypto'
import { riskClassOf } from '../../domain/asset-tier.mjs'
import { evaluateCaseGate, evaluateTestpointGate } from '../../domain/quality-gates.mjs'
import { QaError } from '../../store.mjs'

export const GOVERNANCE_TASK_STATUSES = ['OPEN', 'REVIEW', 'CLOSED', 'TRANSFERRED']

const ACTION_BY_CHECK = {
  completeness: 'COMPLETE_FIELDS',
  accuracy: 'ADD_BUSINESS_REFERENCE',
  executability: 'ADD_STEPS',
  verifiability: 'ADD_EXPECTED_AND_ASSERTIONS',
  traceability: 'LINK_REQUIREMENT_OR_TESTPOINT',
  independence: 'ADD_INDEPENDENT_REFERENCE',
  deduplication: 'CHECK_DUPLICATE',
  'risk-coverage': 'ADD_RISK_COVERAGE',
  'data-validity': 'ADD_TEST_DATA',
  'automation-feasibility': 'ADD_TEST_LAYER',
  evidence: 'ADD_SOURCE_EVIDENCE',
  dimension: 'ADD_DIMENSION',
  coverage: 'ADD_EXPECTED_COVERAGE',
}

const PRIORITY_BY_RISK = { R4: 'P0', R3: 'P1', R2: 'P2', R1: 'P3' }

function targetOf(store, type, id) {
  const list = type === 'case' ? store.cases : type === 'testpoint' ? store.testpoints : type === 'requirement' ? store.requirements : null
  return (list || []).find((item) => item.id === id) || null
}

function evaluate(store, type, target) {
  if (type === 'case') return evaluateCaseGate(store, target)
  if (type === 'testpoint') return evaluateTestpointGate(store, target)
  throw new QaError('QA_GOVERNANCE_TARGET', '治理任务只支持 case/testpoint')
}

function failedChecks(gate) {
  return (gate.checks || []).filter((check) => check.status !== 'PASS').map((check) => check.id)
}

function suggestedAction(gate) {
  const failed = failedChecks(gate)
  for (const key of failed) if (ACTION_BY_CHECK[key]) return ACTION_BY_CHECK[key]
  return 'MANUAL_REVIEW'
}

function priorityOf(target, gate) {
  if (target) return PRIORITY_BY_RISK[riskClassOf(target)] || 'P2'
  return gate.summary && gate.summary.mandatoryFailed ? 'P1' : 'P2'
}

function latestGates(store, module) {
  const map = new Map()
  const gates = (store.qualityGates || [])
    .filter((gate) => !module || gate.module === module)
    .slice()
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
  for (const gate of gates) map.set(gate.targetType + ':' + gate.targetId, gate)
  return [...map.values()]
}

/**
 * Turn the latest REVIEW gates into persistent, actionable governance tasks.
 * Idempotent per target/gate; asset content is never changed.
 */
export function syncGovernanceTasks(store, { module = 'M01' } = {}) {
  if (!Array.isArray(store.governanceTasks)) store.governanceTasks = []
  const reviewGates = latestGates(store, module).filter((gate) => gate.decision !== 'CANDIDATE')
  let created = 0
  let updated = 0
  for (const gate of reviewGates) {
    const target = targetOf(store, gate.targetType, gate.targetId)
    if (!target) continue
    const active = store.governanceTasks.find((task) => (
      task.targetType === gate.targetType
      && task.targetId === gate.targetId
      && task.status !== 'CLOSED'
      && task.status !== 'TRANSFERRED'
    ))
    const reason = '未通过：' + failedChecks(gate).join(', ')
    const action = suggestedAction(gate)
    const priority = priorityOf(target, gate)
    if (active) {
      active.lastGateId = gate.gateId
      active.reason = reason
      active.suggestedAction = action
      active.priority = priority
      active.updatedAt = new Date().toISOString()
      updated += 1
      continue
    }
    store.governanceTasks.push({
      taskId: 'GOVTASK-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
      module,
      targetType: gate.targetType,
      targetId: gate.targetId,
      title: target.title || gate.targetId,
      reason,
      failedChecks: failedChecks(gate),
      suggestedAction: action,
      priority,
      status: 'OPEN',
      owner: action === 'MANUAL_REVIEW' ? 'user' : 'agent',
      sourceGateId: gate.gateId,
      lastGateId: gate.gateId,
      version: 1,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      closedAt: '',
      resolution: '',
    })
    created += 1
  }
  return { created, updated, open: store.governanceTasks.filter((task) => task.status === 'OPEN' || task.status === 'REVIEW').length }
}

export function listGovernanceTasks(store, { module, status } = {}) {
  return (store.governanceTasks || []).filter((task) => (
    (!module || task.module === module)
    && (!status || task.status === status)
  )).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}

function taskOf(store, taskId) {
  const task = (store.governanceTasks || []).find((item) => item.taskId === taskId)
  if (!task) throw new QaError('QA_GOVERNANCE_TASK_NOT_FOUND', '治理任务不存在：' + taskId)
  return task
}

function assertTaskVersion(task, expectedVersion) {
  if (expectedVersion == null) return
  if (Number(expectedVersion) !== Number(task.version)) {
    throw new QaError('QA_VERSION_CONFLICT', '治理任务版本已变化', {
      currentVersion: task.version,
      expectedVersion: Number(expectedVersion),
    })
  }
}

/** Re-run the gate; if it passes, the task can be closed. */
export function rescanGovernanceTask(store, taskId, { expectedVersion } = {}) {
  const task = taskOf(store, taskId)
  assertTaskVersion(task, expectedVersion)
  if (task.status === 'CLOSED' || task.status === 'TRANSFERRED') {
    throw new QaError('QA_GOVERNANCE_TASK_STATUS', '任务已结束，不能重扫：' + task.status)
  }
  const target = targetOf(store, task.targetType, task.targetId)
  if (!target) throw new QaError('QA_GOVERNANCE_TARGET_NOT_FOUND', '目标不存在：' + task.targetId)
  const gate = evaluate(store, task.targetType, target)
  store.qualityGates.push(gate)
  task.lastGateId = gate.gateId
  task.failedChecks = failedChecks(gate)
  task.reason = gate.decision === 'CANDIDATE' ? '质量门禁通过' : '未通过：' + failedChecks(gate).join(', ')
  task.version += 1
  task.updatedAt = new Date().toISOString()
  if (gate.decision === 'CANDIDATE') {
    task.status = 'CLOSED'
    task.closedAt = new Date().toISOString()
    task.resolution = '重扫后质量门禁通过'
  } else {
    task.status = 'REVIEW'
    task.resolution = ''
  }
  return { task, gate }
}

/** Close only after a fresh gate pass; a failing gate keeps the task in REVIEW. */
export function closeGovernanceTask(store, taskId, { expectedVersion } = {}) {
  const task = taskOf(store, taskId)
  assertTaskVersion(task, expectedVersion)
  if (task.status === 'CLOSED') return { task, gate: null, alreadyClosed: true }
  if (task.status === 'TRANSFERRED') throw new QaError('QA_GOVERNANCE_TASK_STATUS', '任务已转人工，不能直接关闭')
  const target = targetOf(store, task.targetType, task.targetId)
  if (!target) throw new QaError('QA_GOVERNANCE_TARGET_NOT_FOUND', '目标不存在：' + task.targetId)
  const gate = evaluate(store, task.targetType, target)
  if (gate.decision !== 'CANDIDATE') {
    throw new QaError('QA_GOVERNANCE_GATE_FAILED', '关闭前质量门禁未通过，任务保持在 REVIEW', {
      gate,
      failedChecks: failedChecks(gate),
    })
  }
  store.qualityGates.push(gate)
  task.status = 'CLOSED'
  task.lastGateId = gate.gateId
  task.failedChecks = []
  task.reason = '质量门禁通过'
  task.closedAt = new Date().toISOString()
  task.resolution = '本人关闭，关闭前门禁通过'
  task.version += 1
  task.updatedAt = new Date().toISOString()
  return { task, gate }
}

export function transferGovernanceTask(store, taskId, { expectedVersion, note = '' } = {}) {
  const task = taskOf(store, taskId)
  assertTaskVersion(task, expectedVersion)
  if (task.status === 'CLOSED') throw new QaError('QA_GOVERNANCE_TASK_STATUS', '任务已关闭，不能转人工')
  task.status = 'TRANSFERRED'
  task.owner = 'user'
  task.resolution = note || '转人工处理'
  task.version += 1
  task.updatedAt = new Date().toISOString()
  return { task }
}

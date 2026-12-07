import {
  QaError,
  findStorePath,
  gitInfo,
  loadStore,
  mutateStore,
  readSafeQaEnv,
  storeSummary,
} from './store.mjs'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import {
  approveCase,
  approveRequirement,
  approveTestpoint,
  caseHash,
  caseMissingFields,
  caseReport,
  coverageGaps,
  listCases,
  listRequirements,
  listTestpoints,
  requirementHash,
  reviewCase,
  reviewTestpoint,
  testpointHash,
  traceMatrix,
  updateCase,
  updateRequirement,
  updateTestpoint,
} from './domain.mjs'
import { filterAndPage, governanceSummary, m01Checklist } from './workbench-governance.mjs'
import {
  applyProposal,
  createProposal,
  listProposals,
  proposalDiff,
  rejectProposal,
} from './proposals.mjs'
import { readScanConfig, scanScheduleState } from './services/workflow/scan-scheduler.mjs'
import { rememberedCwd } from './runtime-context.mjs'
import { approveBaseline, baselineItemsOf, createCandidateBaseline } from './services/governance/baseline-service.mjs'
import { scanM01Changes } from './change-impact.mjs'
import { createTestRequest, getTestRequest, listTestRequests, updateTestRequest } from './services/assistant/test-request-service.mjs'
import { aiGenerate } from './services/ai/ai-adapter.mjs'
import { appKnowledge } from './services/knowledge/app-knowledge.mjs'
import { attachAiResult, buildAiPlanPrompt } from './services/ai/test-task-service.mjs'
import {
  cancelTestBatch,
  confirmTestBatch,
  createTestBatch,
  getTestBatch,
  isBatchActive,
  listTestBatches,
  pauseTestBatch,
  resumeTestBatch,
  retryFailedBatch,
} from './services/assistant/test-batch-service.mjs'
import {
  closeGovernanceTask,
  listGovernanceTasks,
  rescanGovernanceTask,
  syncGovernanceTasks,
  transferGovernanceTask,
} from './services/governance/governance-task-service.mjs'

/** The DSH web server reserves `/api/*` for Host routes; keep the workbench under it. */
export const WORKBENCH_API_PREFIX = '/api/rwa-qa'

const CONFIRM_TTL_MS = 5 * 60 * 1000
const confirmationTokens = new Map()

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'referrer-policy': 'no-referrer',
}

function writeJson(res, status, payload) {
  res.writeHead(status, JSON_HEADERS)
  res.end(JSON.stringify(payload))
}

function fail(res, status, code, message, details) {
  writeJson(res, status, {
    ok: false,
    error: { code, message, ...(details === undefined ? {} : { details }) },
  })
}

function unique(values) {
  return Array.from(new Set(values.filter(Boolean)))
}

function isLoopback(req) {
  const address = req.socket.remoteAddress
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/**
 * Browser signal for a local Host route. Direct desktop access is loopback;
 * the DSH Desktop shell forwards page requests without Origin/Sec-Fetch-Site
 * but attaches the Host's browser-auth cookie, so the cookie is the local
 * application signal. A bare local curl has neither and is refused.
 */
function hasBrowserSignal(req) {
  if (req.headers['sec-fetch-site'] === 'same-origin') return true
  if (typeof req.headers.origin === 'string') return true
  const cookie = req.headers.cookie
  return typeof cookie === 'string' && cookie.includes('dsh-auth-')
}

function isTrusted(req) {
  return isLoopback(req) && hasBrowserSignal(req)
}

/**
 * Last directory that actually contained qa/manager/data/store.json. The
 * scheduler starts before any browser request, so it may only learn the real
 * workspace after the first workbench/API call; this cache lets it recover on
 * the next tick instead of failing forever with the Host process cwd.
 */
let lastResolvedCwd = ''

export function resolveCwd(ctx) {
  const candidates = []
  if (process.env.RWA_QA_WORKSPACE) candidates.push(process.env.RWA_QA_WORKSPACE)
  const workingDirectory = ctx?.workingDirectory
  if (workingDirectory && typeof workingDirectory.defaultDirectory === 'string') {
    candidates.push(workingDirectory.defaultDirectory)
  }
  try {
    const registry = ctx?.workspaceRegistry || ctx?.get?.('workspaceRegistry')
    if (registry && typeof registry.list === 'function') {
      for (const workspace of registry.list() || []) {
        if (workspace && typeof workspace.path === 'string') candidates.push(workspace.path)
      }
    }
  } catch {
    // Optional service; fall through to the process cwd.
  }
  candidates.push(process.cwd())
  if (lastResolvedCwd) candidates.push(lastResolvedCwd)
  if (rememberedCwd()) candidates.push(rememberedCwd())
  for (const candidate of unique(candidates)) {
    try {
      findStorePath(candidate)
      lastResolvedCwd = candidate
      return candidate
    } catch {
      // Try the next candidate.
    }
  }
  return process.cwd()
}

function moduleMetrics(store, module, cwd) {
  const requirements = listRequirements(store, { module: module.id })
  const testpoints = listTestpoints(store, { module: module.id })
  const cases = listCases(store, { module: module.id })
  const gaps = coverageGaps(store, { module: module.id, cwd })
  return {
    id: module.id,
    name: module.name,
    scope: module.scope || '',
    status: module.status || 'ACTIVE',
    requirements: requirements.length,
    approvedRequirements: requirements.filter((item) => item.status === 'APPROVED').length,
    testpoints: testpoints.length,
    approvedTestpoints: testpoints.filter((item) => item.status === 'APPROVED').length,
    cases: cases.length,
    approvedCases: cases.filter((item) => item.status === 'APPROVED' || item.status === 'AUTOMATED').length,
    automatedCases: cases.filter((item) => item.automation).length,
    gaps: gaps.gaps.length,
  }
}

function latestGates(store) {
  const map = new Map()
  const gates = (store.qualityGates || []).slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
  for (const gate of gates) map.set(gate.targetType + ':' + gate.targetId, gate)
  return [...map.values()]
}

function scheduleView(store, scheduler) {
  const config = scheduler && scheduler.config ? scheduler.config : readScanConfig()
  const state = scanScheduleState(store, config)
  return {
    ...state,
    runtime: scheduler && typeof scheduler.snapshot === 'function' ? scheduler.snapshot() : null,
  }
}

function opsSummary(store, { scheduler } = {}) {
  const gates = latestGates(store)
  const review = gates.filter((gate) => gate.decision !== 'CANDIDATE').map((gate) => ({
    targetType: gate.targetType,
    targetId: gate.targetId,
    module: gate.module,
    decision: gate.decision,
    failedMandatory: gate.summary ? gate.summary.mandatoryFailed : 0,
    failed: (gate.checks || []).filter((check) => check.status !== 'PASS').map((check) => check.id),
    gateId: gate.gateId,
    createdAt: gate.createdAt,
  }))
  const tasks = (store.agentTasks || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const runs = (store.agentRuns || []).slice().sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)))
  const baselines = (store.baselines || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
  const latestBaseline = baselines[0] || null
  const baselineItems = latestBaseline
    ? (store.baselineItems || []).filter((item) => item.baselineId === latestBaseline.baselineId)
    : []
  const policy = (store.autonomyPolicies || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] || null
  const governanceTasks = listGovernanceTasks(store)
  return {
    generatedAt: new Date().toISOString(),
    summary: {
      events: (store.events || []).length,
      tasks: tasks.length,
      tasksByStatus: tasks.reduce((acc, task) => { acc[task.status] = (acc[task.status] || 0) + 1; return acc }, {}),
      agentRuns: runs.length,
      gates: gates.length,
      candidateGates: gates.filter((gate) => gate.decision === 'CANDIDATE').length,
      reviewGates: review.length,
      baselines: baselines.length,
      baselineItems: (store.baselineItems || []).length,
      hasApprovedBaseline: baselines.some((baseline) => baseline.status === 'APPROVED_BASELINE' || baseline.status === 'APPROVED'),
      governanceTasks: governanceTasks.length,
      governanceOpen: governanceTasks.filter((task) => task.status === 'OPEN' || task.status === 'REVIEW').length,
      governanceTransferred: governanceTasks.filter((task) => task.status === 'TRANSFERRED').length,
      governanceClosed: governanceTasks.filter((task) => task.status === 'CLOSED').length,
    },
    tasks: tasks.slice(0, 20),
    runs: runs.slice(0, 10),
    review: review.slice(0, 50),
    baselines: baselines.slice(0, 10),
    latestBaseline,
    baselineItems,
    latestEvent: (store.events || []).slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0] || null,
    policy,
    schedules: scheduleView(store, scheduler),
  }
}

function baselineSummary(store, baseline) {
  const items = baselineItemsOf(store, baseline.baselineId)
  return {
    ...baseline,
    itemCount: items.length,
    items,
  }
}

function qualitySummary(store) {
  const gates = latestGates(store)
  const issues = {}
  for (const gate of gates) {
    for (const check of gate.checks || []) {
      if (check.status === 'PASS') continue
      issues[check.id] = (issues[check.id] || 0) + 1
    }
  }
  const baselines = (store.baselines || []).map((baseline) => baselineSummary(store, baseline))
  return {
    gates: gates.length,
    candidate: gates.filter((gate) => gate.decision === 'CANDIDATE').length,
    review: gates.filter((gate) => gate.decision !== 'CANDIDATE').length,
    issues,
    baselines,
    candidateBaselines: baselines.filter((baseline) => baseline.status === 'CANDIDATE').length,
    approvedBaselines: baselines.filter((baseline) => baseline.status === 'APPROVED_BASELINE').length,
    runs: (store.runs || []).length,
  }
}

function executionsSummary(store) {
  return (store.runs || []).slice().sort((a, b) => String(b.recordedAt || b.startedAt).localeCompare(String(a.recordedAt || a.startedAt))).map((run) => ({
    ...run,
    formal: Boolean(run.baselineId),
    resultLabel: run.status === 'PASS' ? '测试通过' : run.status === 'FAIL' ? '测试未通过' : run.status === 'BLOCKED' ? '暂时无法执行' : run.status,
  }))
}

function changesSummary(store) {
  return (store.changes || []).slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).map((change) => ({
    ...change,
    proposals: (store.proposals || []).filter((proposal) => (
      (Array.isArray(change.proposalIds) && change.proposalIds.includes(proposal.proposalId))
      || proposal.source === 'change-impact'
    )).map((proposal) => ({ proposalId: proposal.proposalId, targetType: proposal.targetType, targetId: proposal.targetId, status: proposal.status, rationale: proposal.rationale })),
  }))
}

function parseRunnerJson(text) {
  const value = String(text || '').trim()
  try { return JSON.parse(value) } catch {}
  const start = value.indexOf('{')
  const end = value.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(value.slice(start, end + 1)) } catch {}
  }
  return null
}

function scopeItems(store, module) {
  const requirements = (store.requirements || []).filter((item) => !module || item.module === module)
  const testpoints = (store.testpoints || []).filter((item) => !module || item.module === module)
  return {
    requirements: requirements.map((item) => ({
      id: item.id, title: item.title, status: item.status, version: item.version || 1,
      businessPurpose: item.businessPurpose || '', openQuestions: item.openQuestions || [],
      checkpoints: testpoints.filter((tp) => (tp.requirementIds || []).includes(item.id)).map((tp) => ({ id: tp.id, title: tp.title, status: tp.status, version: tp.version || 1 })),
    })),
    testpoints: testpoints.map((item) => ({
      id: item.id, title: item.title, status: item.status, version: item.version || 1,
      requirementIds: item.requirementIds || [], confidence: item.confidence || '',
    })),
  }
}

function scopeEntity(store, type, id) {
  if (type === 'requirement') return (store.requirements || []).find((item) => item.id === id) || null
  if (type === 'testpoint') return (store.testpoints || []).find((item) => item.id === id) || null
  return null
}

function parseAiJson(text) {
  const value = String(text || '').trim()
  try { return JSON.parse(value) } catch {}
  const fenced = value.match(/```(?:json)?\s*([\s\S]*?)```/i)
  if (fenced) { try { return JSON.parse(fenced[1]) } catch {} }
  const start = value.indexOf('{')
  const end = value.lastIndexOf('}')
  if (start >= 0 && end > start) { try { return JSON.parse(value.slice(start, end + 1)) } catch {} }
  return null
}

function diffOf(before, patch) {
  return Object.keys(patch).map((key) => ({
    field: key,
    before: before[key] === undefined ? null : before[key],
    after: patch[key],
  }))
}

function snapshot(store, cwd, module) {
  const selected = module ? store.modules.find((item) => item.id === module) : undefined
  if (module && !selected) throw new QaError('QA_MODULE_NOT_FOUND', '模块不存在：' + module)
  const modules = (store.modules || []).map((item) => moduleMetrics(store, item, cwd))
  const gaps = coverageGaps(store, { module: module || '', cwd })
  return {
    project: store.project,
    schemaVersion: store.schemaVersion,
    storePath: findStorePath(cwd),
    generatedAt: new Date().toISOString(),
    readOnly: true,
    selectedModule: module || '',
    modules,
    counts: storeSummary(store),
    gaps: gaps.summary,
    qa: readSafeQaEnv(cwd),
    git: gitInfo(cwd),
  }
}

function listPayload(items) {
  return { items, total: items.length }
}

function findEntity(store, type, id) {
  const key = type === 'requirement'
    ? 'requirements'
    : type === 'testpoint'
      ? 'testpoints'
      : type === 'case'
        ? 'cases'
        : ''
  if (!key) throw new QaError('QA_ENTITY_TYPE', 'type 只能是 requirement / testpoint / case')
  const entity = (store[key] || []).find((item) => item.id === id)
  if (!entity) throw new QaError('QA_ENTITY_NOT_FOUND', '实体不存在：' + id)
  return { key, entity }
}

function pruneConfirmationTokens() {
  const now = Date.now()
  for (const [key, token] of confirmationTokens) {
    if (token.expiresAt <= now) confirmationTokens.delete(key)
  }
}

function confirmationHash(type, entity) {
  if (type === 'case') return caseHash(entity)
  if (type === 'testpoint') return testpointHash(entity)
  if (type === 'baseline') return entity.snapshotHash || ''
  return requirementHash(entity)
}

function confirmationTarget(store, type, id) {
  if (type === 'baseline') {
    const baseline = (store.baselines || []).find((item) => item.baselineId === id)
    if (!baseline) throw new QaError('QA_CONFIRMATION_TARGET_NOT_FOUND', '确认目标不存在：baseline/' + id)
    return baseline
  }
  const list = type === 'case' ? store.cases : type === 'testpoint' ? store.testpoints : type === 'requirement' ? store.requirements : null
  if (!list) throw new QaError('QA_CONFIRMATION_TARGET', 'targetType 只能是 requirement / testpoint / case / baseline')
  const entity = (list || []).find((item) => item.id === id)
  if (!entity) throw new QaError('QA_CONFIRMATION_TARGET_NOT_FOUND', '确认目标不存在：' + type + '/' + id)
  return entity
}

function issueConfirmation(store, body = {}) {
  pruneConfirmationTokens()
  const type = String(body.targetType || '')
  const id = String(body.targetId || '')
  const entity = confirmationTarget(store, type, id)
  if (type === 'baseline') {
    if (entity.status !== 'CANDIDATE') {
      throw new QaError('QA_CONFIRMATION_STATUS', '只有 CANDIDATE 基线可以发起本人批准，当前：' + entity.status)
    }
    if (entity.approvedBaselineId) {
      throw new QaError('QA_CONFIRMATION_DONE', '该候选基线已经批准，无需重复确认')
    }
  } else if (!['REVIEWED', 'APPROVED', 'AUTOMATED'].includes(entity.status)) {
    throw new QaError('QA_CONFIRMATION_STATUS', '只有 REVIEWED 或历史 APPROVED 对象可以发起本人确认，当前：' + entity.status)
  } else if (entity.confirmationStatus === 'CONFIRMED') {
    throw new QaError('QA_CONFIRMATION_DONE', '该对象已经确认，无需重复确认')
  }
  const currentVersion = Number(entity.version) || 1
  if (body.version != null && Number(body.version) !== currentVersion) {
    throw new QaError('QA_VERSION_CONFLICT', '版本已变化，请刷新后重试', { currentVersion, expectedVersion: Number(body.version) })
  }
  const token = crypto.randomBytes(24).toString('hex')
  const idValue = 'CONF-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase()
  const record = {
    id: idValue,
    token,
    targetType: type,
    targetId: id,
    version: currentVersion,
    hash: confirmationHash(type, entity),
    expiresAt: Date.now() + CONFIRM_TTL_MS,
    used: false,
  }
  confirmationTokens.set(token, record)
  return {
    confirmationId: idValue,
    token,
    targetType: type,
    targetId: id,
    version: currentVersion,
    hash: record.hash,
    expiresAt: new Date(record.expiresAt).toISOString(),
  }
}

function consumeConfirmation(store, body = {}) {
  pruneConfirmationTokens()
  const tokenValue = String(body.token || '')
  const token = confirmationTokens.get(tokenValue)
  if (!token) throw new QaError('QA_CONFIRMATION_NOT_FOUND', '确认令牌不存在或已使用')
  if (token.used) throw new QaError('QA_CONFIRMATION_USED', '确认令牌已使用')
  if (token.expiresAt <= Date.now()) throw new QaError('QA_CONFIRMATION_EXPIRED', '确认令牌已过期，请重新发起确认')
  const entity = confirmationTarget(store, token.targetType, token.targetId)
  if ((Number(entity.version) || 1) !== token.version) {
    throw new QaError('QA_CONFIRMATION_STALE', '确认后对象版本已变化，请重新确认', {
      currentVersion: Number(entity.version) || 1,
      expectedVersion: token.version,
    })
  }
  if (confirmationHash(token.targetType, entity) !== token.hash) {
    throw new QaError('QA_CONFIRMATION_STALE', '确认后对象内容已变化，请重新确认')
  }
  const note = String(body.note || '')
  const approvedBy = 'user'
  if (token.targetType === 'baseline') {
    const result = approveBaseline(store, {
      baselineId: token.targetId,
      confirmationId: token.id,
      note,
      confirmedBy: approvedBy,
    })
    const confirmation = {
      confirmationId: token.id,
      targetType: 'baseline',
      targetId: token.targetId,
      version: token.version,
      beforeHash: token.hash,
      afterHash: result.baseline.snapshotHash,
      confirmedBy: approvedBy,
      confirmedAt: result.baseline.approvedAt,
      source: 'workbench',
      tokenId: token.id,
      note,
    }
    if (!Array.isArray(store.confirmations)) store.confirmations = []
    store.confirmations.push(confirmation)
    token.used = true
    return { entity: result.baseline, baseline: result.baseline, source: result.candidate, confirmation }
  }
  let confirmed = entity
  if (entity.status === 'REVIEWED') {
    if (token.targetType === 'case') {
      confirmed = approveCase(store, {
        caseId: token.targetId,
        approvedBy,
        approvalRef: 'workbench-confirmation:' + token.id,
        note,
      })
    } else if (token.targetType === 'testpoint') {
      confirmed = approveTestpoint(store, {
        testpointId: token.targetId,
        approvedBy,
        approvalRef: 'workbench-confirmation:' + token.id,
        note,
      })
    } else {
      confirmed = approveRequirement(store, {
        requirementId: token.targetId,
        approvedBy,
        approvalRef: 'workbench-confirmation:' + token.id,
        reason: note,
      })
    }
  }
  confirmed.confirmationStatus = 'CONFIRMED'
  confirmed.confirmedAt = new Date().toISOString()
  confirmed.confirmation = {
    confirmationId: token.id,
    confirmedBy: approvedBy,
    confirmedAt: confirmed.confirmedAt,
    beforeHash: token.hash,
    afterHash: confirmationHash(token.targetType, confirmed),
    note,
  }
  if (!Array.isArray(store.confirmations)) store.confirmations = []
  store.confirmations.push({
    confirmationId: token.id,
    targetType: token.targetType,
    targetId: token.targetId,
    version: token.version,
    beforeHash: token.hash,
    afterHash: confirmed.confirmation.afterHash,
    confirmedBy: approvedBy,
    confirmedAt: confirmed.confirmedAt,
    source: 'workbench',
    tokenId: token.id,
    note,
  })
  token.used = true
  return { entity: confirmed, confirmation: store.confirmations[store.confirmations.length - 1] }
}

function missingTestpointFields(item) {
  const missing = []
  if (!item.objective) missing.push('objective')
  if (!item.scenario) missing.push('scenario')
  if (!item.riskLevel) missing.push('riskLevel')
  if (!Array.isArray(item.sourceEvidence) || !item.sourceEvidence.length) missing.push('sourceEvidence')
  if (!item.dimension || item.dimension === 'BUSINESS_FLOW') missing.push('dimension')
  if (!item.expectedCoverage) missing.push('expectedCoverage')
  return missing
}

function missingRequirementFields(item) {
  const missing = []
  if (!item.description) missing.push('description')
  if (!Array.isArray(item.acceptanceCriteria) || !item.acceptanceCriteria.length) missing.push('acceptanceCriteria')
  return missing
}

function entityDetail(store, type, id) {
  const { entity } = findEntity(store, type, id)
  const approvals = (store.approvals || []).filter((item) => item.objectId === id)
  if (type === 'requirement') {
    return {
      type,
      entity,
      linked: {
        testpoints: (store.testpoints || []).filter((item) => (item.requirementIds || []).includes(id)),
        cases: (store.cases || []).filter((item) => (item.requirementIds || []).includes(id)),
      },
      approvals,
      versions: (store.requirementVersions || []).filter((item) => item.reqId === id),
      missingFields: missingRequirementFields(entity),
      confirmed: (store.approvals || []).some((item) => item.objectId === id),
    }
  }
  if (type === 'testpoint') {
    return {
      type,
      entity,
      linked: {
        requirements: (store.requirements || []).filter((item) => (entity.requirementIds || []).includes(item.id)),
        cases: (store.cases || []).filter((item) => (item.testpointIds || []).includes(id)),
      },
      approvals,
      versions: [],
      missingFields: missingTestpointFields(entity),
      confirmed: Boolean(entity.approval && entity.approval.testpointHash),
    }
  }
  return {
    type,
    entity,
    linked: {
      requirements: (store.requirements || []).filter((item) => (entity.requirementIds || []).includes(item.id)),
      testpoints: (store.testpoints || []).filter((item) => (entity.testpointIds || []).includes(item.id)),
    },
    approvals,
    versions: (store.caseVersions || []).filter((item) => item.caseId === id),
    missingFields: caseMissingFields(entity),
    confirmed: Boolean(entity.approval && entity.approval.caseHash),
  }
}

function handleApi(store, cwd, pathname, query, options = {}) {
  const module = String(query.get('module') || '').trim()
  if (pathname === '/health') {
    return { ok: true, plugin: 'rwa-qa-manager', readOnly: true, storePath: findStorePath(cwd), cwd }
  }
  if (pathname === '/snapshot') return snapshot(store, cwd, module)
  if (pathname === '/ops') return opsSummary(store, options)
  if (pathname === '/schedules') return scheduleView(store, options.scheduler)
  if (pathname === '/modules') return listPayload(store.modules || [])
  const listQuery = Object.fromEntries(query.entries())
  if (pathname === '/requirements') {
    return filterAndPage(listRequirements(store, { module }), listQuery)
  }
  if (pathname === '/testpoints') {
    return filterAndPage(listTestpoints(store, { module }), listQuery)
  }
  if (pathname === '/cases') {
    const items = listCases(store, { module, testpointId: String(query.get('testpointId') || '').trim() })
    return filterAndPage(items, listQuery)
  }
  if (pathname === '/trace') return traceMatrix(store, { module })
  if (pathname === '/gaps') return coverageGaps(store, { module, cwd })
  if (pathname === '/governance') return governanceSummary(store, { module, cwd })
  if (pathname === '/m01-checklist') return m01Checklist(store)
  if (pathname === '/confirmations') {
    return {
      items: (store.confirmations || []).filter((item) => (
        (!query.get('targetType') || item.targetType === query.get('targetType'))
        && (!query.get('targetId') || item.targetId === query.get('targetId'))
      )),
    }
  }
  if (pathname === '/governance-tasks') {
    return {
      items: listGovernanceTasks(store, {
        module: String(query.get('module') || '').trim() || undefined,
        status: String(query.get('status') || '').trim() || undefined,
      }),
    }
  }
  if (pathname === '/proposals') {
    return {
      items: listProposals(store, {
        status: String(query.get('status') || '').trim(),
        targetType: String(query.get('targetType') || '').trim(),
        targetId: String(query.get('targetId') || '').trim(),
        module: module || '',
      }).map((item) => ({ ...item, diff: proposalDiff(item) })),
    }
  }
  if (pathname === '/baselines') return { items: (store.baselines || []).map((baseline) => baselineSummary(store, baseline)) }
  if (pathname.startsWith('/baselines/')) {
    const id = decodeURIComponent(pathname.slice('/baselines/'.length))
    const baseline = (store.baselines || []).find((item) => item.baselineId === id)
    if (!baseline) throw new QaError('QA_BASELINE_NOT_FOUND', '版本不存在：' + id)
    return baselineSummary(store, baseline)
  }
  if (pathname === '/changes') return { items: changesSummary(store) }
  if (pathname === '/executions') return { items: executionsSummary(store) }
  if (pathname.startsWith('/executions/')) {
    const id = decodeURIComponent(pathname.slice('/executions/'.length))
    const run = (store.runs || []).find((item) => item.runId === id)
    if (!run) throw new QaError('QA_EXECUTION_NOT_FOUND', '执行记录不存在：' + id)
    return { run: { ...run, formal: Boolean(run.baselineId) } }
  }
  if (pathname === '/quality') return qualitySummary(store)
  if (pathname === '/assistant/test-batches') return { items: listTestBatches(store).map((batch) => {
    const effectiveStatus = batch.status === 'RUNNING' && !isBatchActive(batch.requestId) ? 'INTERRUPTED' : batch.status
    return { ...batch, status: effectiveStatus, effectiveStatus }
  }) }
  if (pathname.startsWith('/assistant/test-batches/')) {
    const id = decodeURIComponent(pathname.slice('/assistant/test-batches/'.length))
    const batch = getTestBatch(store, id)
    if (!batch) throw new QaError('QA_TEST_BATCH_NOT_FOUND', '测试批次不存在：' + id)
    const effectiveStatus = batch.status === 'RUNNING' && !isBatchActive(id) ? 'INTERRUPTED' : batch.status
    return { batch: { ...batch, status: effectiveStatus, effectiveStatus, active: isBatchActive(id) } }
  }
  if (pathname === '/assistant/test-requests') return { items: listTestRequests(store).filter((item) => item.type !== 'BATCH') }
  if (pathname.startsWith('/assistant/test-requests/')) {
    const id = decodeURIComponent(pathname.slice('/assistant/test-requests/'.length))
    const request = getTestRequest(store, id)
    if (!request) throw new QaError('QA_TEST_REQUEST_NOT_FOUND', '测试请求不存在：' + id)
    return { request }
  }
  if (pathname === '/scope') return scopeItems(store, module)
  if (pathname.startsWith('/scope/')) {
    const parts = pathname.split('/').filter(Boolean)
    const entity = scopeEntity(store, parts[1], decodeURIComponent(parts[2] || ''))
    if (!entity) throw new QaError('QA_SCOPE_NOT_FOUND', '范围对象不存在')
    return { type: parts[1], entity, versions: parts[1] === 'requirement' ? (store.requirementVersions || []).filter((item) => item.reqId === entity.id) : [] }
  }
  if (pathname === '/report') return { module, markdown: caseReport(store, { module, cwd }) }
  if (pathname === '/entity') {
    return entityDetail(store, String(query.get('type') || ''), String(query.get('id') || ''))
  }
  throw new QaError('QA_ROUTE_NOT_FOUND', '未知接口：' + pathname)
}

/** One prefix route mounted by the Host plugin through ctx.webServer.register. */
function statusFor(error) {
  if (!(error instanceof QaError)) return 500
  if (error.code === 'QA_VERSION_CONFLICT') return 409
  if (error.code === 'QA_CONFIRMATION_STALE' || error.code === 'QA_CONFIRMATION_USED' || error.code === 'QA_CONFIRMATION_DONE') return 409
  if (error.code === 'QA_GOVERNANCE_GATE_FAILED') return 409
  if (error.code === 'QA_BASELINE_STALE' || error.code === 'QA_BASELINE_ALREADY_APPROVED' || error.code === 'QA_BASELINE_STATUS') return 409
  if (error.code === 'QA_TEST_REQUEST_NOT_FOUND') return 404
  if (error.code === 'QA_TEST_BATCH_NOT_FOUND') return 404
  if (error.code === 'QA_GOVERNANCE_TASK_STATUS') return 409
  if (error.code === 'QA_CONFIRMATION_EXPIRED') return 410
  if (error.code === 'QA_FORBIDDEN') return 403
  if (error.code === 'QA_WRITE_DISABLED') return 403
  if (String(error.code).includes('NOT_FOUND')) return 404
  if (String(error.code).includes('INCOMPLETE') || String(error.code).includes('REQUIRED')) return 422
  if (error.code === 'QA_ROUTE_NOT_FOUND' || error.code === 'QA_ENTITY_NOT_FOUND') return 404
  return 400
}

function readBody(req, limit = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0
    const chunks = []
    req.on('data', (chunk) => {
      total += chunk.length
      if (total > limit) {
        reject(new QaError('QA_BODY_TOO_LARGE', '请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      const textValue = Buffer.concat(chunks).toString('utf8')
      if (!textValue.trim()) return resolve({})
      try {
        resolve(JSON.parse(textValue))
      } catch {
        reject(new QaError('QA_BODY_JSON', '请求体必须是 JSON'))
      }
    })
    req.on('error', reject)
  })
}

function expectedVersion(body) {
  const value = body && body.expectedVersion
  if (!Number.isInteger(Number(value)) || Number(value) < 1) {
    throw new QaError('QA_EXPECTED_VERSION_REQUIRED', '写操作必须提供 expectedVersion（正整数）')
  }
  return Number(value)
}

function targetFromPath(pathname) {
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 2 && ['requirements', 'testpoints', 'cases'].includes(parts[0])) {
    return { collection: parts[0], id: parts[1], action: 'patch' }
  }
  if (parts.length === 3 && ['testpoints', 'cases'].includes(parts[0]) && parts[2] === 'review') {
    return { collection: parts[0], id: parts[1], action: 'review' }
  }
  if (parts.length === 3 && parts[0] === 'proposals' && parts[2] === 'apply') {
    return { collection: 'proposals', id: parts[1], action: 'apply' }
  }
  if (parts.length === 3 && parts[0] === 'proposals' && parts[2] === 'reject') {
    return { collection: 'proposals', id: parts[1], action: 'reject' }
  }
  if (parts.length === 2 && parts[0] === 'baselines' && parts[1] === 'candidate') {
    return { collection: 'baselines', id: 'candidate', action: 'candidate' }
  }
  if (parts.length === 2 && parts[0] === 'assistant' && parts[1] === 'test-requests') {
    return { collection: 'assistant', id: '', action: 'create_test_request' }
  }
  if (parts.length === 2 && parts[0] === 'executions' && parts[1] === 'run') {
    return { collection: 'executions', id: 'run', action: 'run_execution' }
  }
  if (parts.length === 2 && parts[0] === 'changes' && parts[1] === 'scan') {
    return { collection: 'changes', id: 'scan', action: 'scan_changes' }
  }
  if (parts.length === 4 && parts[0] === 'assistant' && parts[1] === 'test-requests' && parts[3] === 'execute') {
    return { collection: 'assistant', id: parts[2], action: 'execute_test_request' }
  }
  if (parts.length === 2 && parts[0] === 'assistant' && parts[1] === 'test-batches') {
    return { collection: 'assistant', id: '', action: 'create_test_batch' }
  }
  if (parts.length === 2 && parts[0] === 'ai' && parts[1] === 'test-tasks') {
    return { collection: 'ai', id: '', action: 'create_ai_task' }
  }
  if (parts.length === 2 && parts[0] === 'ai' && parts[1] === 'refine') {
    return { collection: 'ai', id: 'refine', action: 'refine_scope' }
  }
  if (parts.length === 3 && parts[0] === 'scope' && ['requirement', 'testpoint'].includes(parts[1])) {
    return { collection: 'scope', id: parts[2], action: 'scope_' + parts[1] }
  }
  if (parts.length === 4 && parts[0] === 'assistant' && parts[1] === 'test-batches' && ['confirm', 'pause', 'resume', 'cancel', 'retry-failed'].includes(parts[3])) {
    return { collection: 'assistant', id: parts[2], action: 'batch_' + parts[3] }
  }
  if (parts.length === 2 && parts[0] === 'confirmations' && parts[1] === 'issue') {
    return { collection: 'confirmations', id: '', action: 'issue' }
  }
  if (parts.length === 2 && parts[0] === 'confirmations' && parts[1] === 'confirm') {
    return { collection: 'confirmations', id: '', action: 'confirm' }
  }
  if (parts.length === 3 && parts[0] === 'governance-tasks' && ['rescan', 'close', 'transfer'].includes(parts[2])) {
    return { collection: 'governance-tasks', id: parts[1], action: parts[2] }
  }
  return null
}

async function handleWrite(cwd, method, pathname, body, options = {}) {
  if (method !== 'PATCH' && method !== 'POST') {
    throw new QaError('QA_METHOD_NOT_ALLOWED', '写接口只接受 PATCH/POST')
  }
  const target = targetFromPath(pathname)
  if (!target) throw new QaError('QA_ROUTE_NOT_FOUND', '未知写接口：' + pathname)

  if (target.action === 'patch') {
    const patch = body.patch
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new QaError('QA_PATCH_REQUIRED', 'patch 必须是对象')
    }
    const version = expectedVersion(body)
    if (target.collection === 'requirements') {
      return mutateStore(cwd, (store) => ({
        requirement: updateRequirement(store, {
          requirementId: target.id,
          patch,
          expectedVersion: version,
          note: body.note,
          updatedBy: 'user',
        }),
      }), { source: 'workbench', actor: 'user', action: 'update_requirement', note: body.note })
    }
    if (target.collection === 'testpoints') {
      return mutateStore(cwd, (store) => ({
        testpoint: updateTestpoint(store, {
          testpointId: target.id,
          patch,
          expectedVersion: version,
          note: body.note,
          updatedBy: 'user',
        }),
      }), { source: 'workbench', actor: 'user', action: 'update_testpoint', note: body.note })
    }
    return mutateStore(cwd, (store) => ({
      case: updateCase(store, {
        caseId: target.id,
        patch,
        expectedVersion: version,
        note: body.note,
        updatedBy: 'user',
      }),
    }), { source: 'workbench', actor: 'user', action: 'update_case', note: body.note })
  }

  if (target.action === 'review') {
    const version = expectedVersion(body)
    if (target.collection === 'testpoints') {
      return mutateStore(cwd, (store) => ({
        testpoint: reviewTestpoint(store, {
          testpointId: target.id,
          expectedVersion: version,
          reviewedBy: 'user',
          note: body.note,
        }),
      }), { source: 'workbench', actor: 'user', action: 'review_testpoint', note: body.note })
    }
    return mutateStore(cwd, (store) => ({
      case: reviewCase(store, {
        caseId: target.id,
        expectedVersion: version,
        reviewedBy: 'user',
        note: body.note,
      }),
    }), { source: 'workbench', actor: 'user', action: 'review_case', note: body.note })
  }

  if (target.action === 'issue') {
    const store = loadStore(cwd)
    return { confirmation: issueConfirmation(store, body) }
  }

  if (target.action === 'confirm') {
    return mutateStore(cwd, (store) => consumeConfirmation(store, body), {
      source: 'workbench',
      actor: 'user',
      action: 'confirm_entity',
      note: body.note,
    })
  }

  if (target.action === 'scan_changes') {
    return mutateStore(cwd, (store) => scanM01Changes(cwd, store, {
      commit: body.commit,
      file: body.file,
    }), { source: 'workbench', actor: 'agent', action: 'scan_changes' })
  }

  if (target.action === 'run_execution') {
    const caseId = String(body.caseId || '').trim()
    if (!caseId) throw new QaError('QA_EXECUTION_CASE_REQUIRED', '请选择要执行的案例')
    const script = path.join(cwd, 'qa', 'plugin', 'scripts', 'run-case.mjs')
    if (!fs.existsSync(script)) {
      throw new QaError('QA_EXECUTION_RUNNER_MISSING', '执行脚本不存在：' + script)
    }
    const args = [script, '--case', caseId]
    if (body.baselineId) args.push('--baseline', String(body.baselineId))
    const run = spawnSync(process.execPath, args, {
      cwd,
      encoding: 'utf8',
      timeout: 240000,
      env: { ...process.env },
    })
    if (run.error) throw new QaError('QA_EXECUTION_FAILED', '执行器启动失败：' + run.error.message)
    const execution = parseRunnerJson(run.stdout)
    return {
      execution,
      exitCode: run.status,
      stdout: String(run.stdout || '').slice(-4000),
      stderr: String(run.stderr || '').slice(-4000),
    }
  }

  if (target.action === 'scope_requirement' || target.action === 'scope_testpoint') {
    const patch = body.patch
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new QaError('QA_SCOPE_PATCH', 'patch 必须是对象')
    const version = expectedVersion(body)
    if (target.action === 'scope_requirement') {
      return mutateStore(cwd, (store) => ({ entity: updateRequirement(store, { requirementId: target.id, patch, expectedVersion: version, note: body.note, updatedBy: 'user' }) }), { source: 'workbench', actor: 'user', action: 'scope_update_requirement' })
    }
    return mutateStore(cwd, (store) => ({ entity: updateTestpoint(store, { testpointId: target.id, patch, expectedVersion: version, note: body.note, updatedBy: 'user' }) }), { source: 'workbench', actor: 'user', action: 'scope_update_testpoint' })
  }

  if (target.action === 'refine_scope') {
    const type = String(body.targetType || '')
    const id = String(body.targetId || '')
    const instruction = String(body.instruction || '').trim()
    if (!['requirement', 'testpoint'].includes(type)) throw new QaError('QA_SCOPE_TYPE', '只支持 requirement/testpoint')
    if (!instruction) throw new QaError('QA_SCOPE_INSTRUCTION', '请描述希望如何修改')
    const store = loadStore(cwd)
    const entity = scopeEntity(store, type, id)
    if (!entity) throw new QaError('QA_SCOPE_NOT_FOUND', '范围对象不存在')
    if (typeof options.ai !== 'function') throw new QaError('QA_AI_UNAVAILABLE', 'DSH AI 适配器未挂载')
    const prompt = [
      '你是 RWA 银行业务需求与检查点编辑助手。',
      '只修改用户选中的对象，不要重写其他对象，不要编造业务规则。',
      '返回严格 JSON：{"summary":"修改原因","patch":{...},"questions":["待确认问题"]}。',
      'patch 只能包含对象已有或允许的业务字段；不要修改 id/module/status/version。',
      '对象类型：' + type,
      '对象当前内容：' + JSON.stringify(entity, null, 2).slice(0, 8000),
      '用户要求：' + instruction,
    ].join('\n')
    const result = await options.ai({
      system: '你是业务需求与检查点协作编辑助手。只返回 JSON，不要 Markdown。',
      prompt,
      maxTokens: 900,
    })
    const parsed = parseAiJson(result.text)
    if (!parsed || !parsed.patch || typeof parsed.patch !== 'object') {
      throw new QaError('QA_AI_REFINE_PARSE', 'AI 未返回可用的修改建议')
    }
    return {
      suggestion: {
        summary: String(parsed.summary || ''),
        questions: Array.isArray(parsed.questions) ? parsed.questions : [],
        patch: parsed.patch,
        diff: diffOf(entity, parsed.patch),
      },
      provider: result.provider,
      model: result.model,
    }
  }

  if (target.action === 'create_ai_task') {
    const module = String(body.module || 'M01')
    const prompt = String(body.prompt || '').trim()
    const mode = String(body.mode || 'FORMAL_BATCH')
    const created = await mutateStore(cwd, (store) => {
      const batch = createTestBatch(store, { module, mode, prompt })
      batch.knowledge = appKnowledge(store, module)
      return { batch }
    }, { source: 'workbench', actor: 'user', action: 'create_ai_task' })
    let aiResult = null
    let aiError = ''
    try {
      if (typeof options.ai !== 'function') throw new Error('DSH AI 适配器未挂载')
      aiResult = await options.ai({
        system: '你是 RWA 银行监管计量系统的测试规划助手。不要改变计划，不要声称已经执行测试，不要编造事实。',
        prompt: buildAiPlanPrompt(created.batch, created.batch.knowledge),
        maxTokens: 700,
      })
    } catch (error) {
      aiError = error instanceof Error ? error.message : String(error)
    }
    const updated = await mutateStore(cwd, (store) => {
      const batch = (store.testRequests || []).find((item) => item.requestId === created.batch.requestId)
      if (!batch) throw new QaError('QA_TEST_BATCH_NOT_FOUND', '测试任务不存在')
      attachAiResult(batch, aiResult, prompt)
      if (aiError) batch.ai.error = aiError
      return { batch }
    }, { source: 'workbench', actor: 'agent', action: 'attach_ai_plan' })
    return { batch: updated.batch }
  }

  if (target.action === 'create_test_batch') {
    return mutateStore(cwd, (store) => ({ batch: createTestBatch(store, body) }), {
      source: 'workbench', actor: 'user', action: 'create_test_batch', note: String(body.mode || ''),
    })
  }
  if (target.action === 'batch_confirm') return { batch: await confirmTestBatch(cwd, target.id) }
  if (target.action === 'batch_pause') return { batch: await pauseTestBatch(cwd, target.id) }
  if (target.action === 'batch_resume') return { batch: await resumeTestBatch(cwd, target.id) }
  if (target.action === 'batch_cancel') return { batch: await cancelTestBatch(cwd, target.id) }
  if (target.action === 'batch_retry-failed') return { batch: await retryFailedBatch(cwd, target.id) }

  if (target.action === 'execute_test_request') {
    const store = loadStore(cwd)
    const request = getTestRequest(store, target.id)
    if (!request) throw new QaError('QA_TEST_REQUEST_NOT_FOUND', '测试请求不存在：' + target.id)
    if (request.executionStatus === 'RUNNING') throw new QaError('QA_TEST_REQUEST_RUNNING', '测试请求正在执行')
    const caseIds = ((request.plan && request.plan.scope && request.plan.scope.selectedCases) || []).slice(0, 3)
    const baselineId = request.plan && request.plan.scope && request.plan.scope.baselineId
    if (!caseIds.length) {
      const blocked = await mutateStore(cwd, (value) => ({
        request: updateTestRequest(value, request.requestId, {
          status: 'EXECUTED', executionStatus: 'BLOCKED', executionResults: [], executedAt: new Date().toISOString(),
          executionNote: '没有可执行的正式案例',
        }),
      }), { source: 'assistant', actor: 'agent', action: 'execute_test_request' })
      return { request: blocked.request, results: [] }
    }
    const script = path.join(cwd, 'qa', 'plugin', 'scripts', 'run-case.mjs')
    if (!fs.existsSync(script)) throw new QaError('QA_EXECUTION_RUNNER_MISSING', '执行脚本不存在：' + script)
    const results = []
    for (const caseId of caseIds) {
      const args = [script, '--case', caseId]
      if (baselineId) args.push('--baseline', baselineId)
      const run = spawnSync(process.execPath, args, { cwd, encoding: 'utf8', timeout: 240000, env: { ...process.env } })
      const parsed = parseRunnerJson(run.stdout)
      const record = parsed && parsed.run ? parsed.run : null
      results.push({
        caseId,
        runId: record ? record.runId : '',
        status: record ? record.status : 'BLOCKED',
        note: record ? record.note : (run.error ? run.error.message : '执行器未返回结果'),
        evidence: record ? record.evidence : '',
      })
    }
    const pass = results.filter((item) => item.status === 'PASS').length
    const fail = results.filter((item) => item.status === 'FAIL').length
    const blocked = results.filter((item) => item.status === 'BLOCKED').length
    const executionStatus = pass === results.length ? 'PASS' : (fail > 0 ? 'FAIL' : (pass > 0 ? 'PARTIAL' : 'BLOCKED'))
    const updated = await mutateStore(cwd, (value) => ({
      request: updateTestRequest(value, request.requestId, {
        status: 'EXECUTED',
        executionStatus,
        executionResults: results,
        executedAt: new Date().toISOString(),
        executionNote: pass + ' 通过 / ' + fail + ' 未通过 / ' + blocked + ' 暂时无法执行',
      }),
    }), { source: 'assistant', actor: 'agent', action: 'execute_test_request' })
    return { request: updated.request, results }
  }

  if (target.action === 'create_test_request') {
    return mutateStore(cwd, (store) => ({ request: createTestRequest(store, body) }), {
      source: 'workbench',
      actor: 'user',
      action: 'create_test_request',
      note: String(body.prompt || '').slice(0, 80),
    })
  }

  if (target.action === 'candidate') {
    const module = String(body.module || 'M01')
    return mutateStore(cwd, (store) => {
      const result = createCandidateBaseline(store, { module, label: body.label })
      return { baseline: result.baseline, items: result.items }
    }, { source: 'workbench', actor: 'user', action: 'create_candidate_baseline', note: body.label })
  }

  if (target.action === 'rescan' || target.action === 'close' || target.action === 'transfer') {
    const version = expectedVersion(body)
    return mutateStore(cwd, (store) => {
      if (target.action === 'rescan') return rescanGovernanceTask(store, target.id, { expectedVersion: version })
      if (target.action === 'close') return closeGovernanceTask(store, target.id, { expectedVersion: version })
      return transferGovernanceTask(store, target.id, { expectedVersion: version, note: body.note })
    }, { source: 'workbench', actor: 'user', action: 'governance_task_' + target.action, note: body.note })
  }

  if (target.action === 'apply') {
    return mutateStore(cwd, (store) => applyProposal(store, {
      proposalId: target.id,
      note: body.note,
      updatedBy: 'user',
    }), { source: 'workbench', actor: 'user', action: 'apply_proposal', note: body.note })
  }

  if (target.action === 'reject') {
    return mutateStore(cwd, (store) => ({
      proposal: rejectProposal(store, { proposalId: target.id, note: body.note }),
    }), { source: 'workbench', actor: 'user', action: 'reject_proposal', note: body.note })
  }
  throw new QaError('QA_ROUTE_NOT_FOUND', '未知写接口：' + pathname)
}

/** One prefix route mounted by the Host plugin through ctx.webServer.register. */
export function makeWorkbenchRoutes(ctx, options = {}) {
  return [{
    kind: 'prefix',
    path: WORKBENCH_API_PREFIX,
    handler: async (req, res) => {
      if (!isTrusted(req)) {
        fail(res, 403, 'QA_FORBIDDEN', '只允许本机同源访问')
        return
      }
      const url = new URL(req.url || '/', 'http://127.0.0.1')
      const pathname = url.pathname.slice(WORKBENCH_API_PREFIX.length) || '/'
      const cwd = resolveCwd(ctx)

      if (req.method === 'GET') {
        try {
          const store = loadStore(cwd)
          const data = handleApi(store, cwd, pathname, url.searchParams, options)
          writeJson(res, 200, { ok: true, data, meta: { readOnly: true, generatedAt: new Date().toISOString() } })
        } catch (error) {
          fail(res, statusFor(error), error instanceof QaError ? error.code : 'QA_INTERNAL', error instanceof Error ? error.message : String(error), error instanceof QaError ? error.details : undefined)
        }
        return
      }

      if (req.method !== 'PATCH' && req.method !== 'POST') {
        fail(res, 405, 'QA_METHOD_NOT_ALLOWED', '只读接口使用 GET，写接口使用 PATCH/POST')
        return
      }
      if (String(req.headers['x-rwa-qa-write'] || '') !== '1') {
        fail(res, 403, 'QA_WRITE_DISABLED', '写请求缺少 X-RWA-QA-Write: 1')
        return
      }
      if (!String(req.headers['content-type'] || '').includes('application/json')) {
        fail(res, 415, 'QA_CONTENT_TYPE', '写请求必须是 application/json')
        return
      }
      try {
        const body = await readBody(req)
        const data = await handleWrite(cwd, req.method, pathname, body, options)
        writeJson(res, 200, { ok: true, data, meta: { readOnly: false, source: 'workbench', generatedAt: new Date().toISOString() } })
      } catch (error) {
        fail(res, statusFor(error), error instanceof QaError ? error.code : 'QA_INTERNAL', error instanceof Error ? error.message : String(error), error instanceof QaError ? error.details : undefined)
      }
    },
  }]
}

/** Register the workbench route only when the web server is present. */
export function registerWorkbenchRoutes(ctx, options = {}) {
  const scopedInject = ctx?.inject
  if (typeof scopedInject !== 'function') return undefined
  return scopedInject.call(ctx, ['webServer'], (scoped) => {
    const disposers = makeWorkbenchRoutes(scoped, options).map((route) => scoped.webServer.register(route))
    return () => {
      for (const dispose of disposers.splice(0)) dispose()
    }
  })
}

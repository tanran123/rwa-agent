import crypto from 'node:crypto'
import { QaError, nextId, now, fileExistsInside } from './store.mjs'

export const REQUIREMENT_TYPES = ['BR', 'FR', 'TR', 'NFR']
export const PRIORITIES = ['P0', 'P1', 'P2', 'P3']
export const RISK_LEVELS = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']
export const TEST_LAYERS = ['UI', 'API', 'DB', 'AGENT', 'CALC']
export const DIMENSIONS = [
  'D01', 'D02', 'D03', 'D04', 'D05', 'D06', 'D07', 'D08', 'D09', 'D10', 'D11', 'D12',
  'S01', 'S02', 'S03', 'S04', 'S05', 'S06',
]
export const CASE_STATUSES = ['PROPOSED', 'REVIEWED', 'APPROVED', 'AUTOMATED', 'DEPRECATED']
export const RUN_STATUSES = ['PASS', 'FAIL', 'BLOCKED', 'NOT_VERIFIED', 'NOT_RUN', 'NOT_IN_SCOPE']

const APPROVED_CASE_STATUSES = new Set(['APPROVED', 'AUTOMATED'])
const APPROVED_REQUIREMENT_STATUSES = new Set(['APPROVED'])
const CASE_HASH_FIELDS = [
  'preconditions',
  'testData',
  'steps',
  'expectedResults',
  'assertions',
  'testLayers',
]

function listOf(store, key) {
  return Array.isArray(store[key]) ? store[key] : []
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function arrayOf(value) {
  return Array.isArray(value) ? value : []
}

function uniqueStrings(value) {
  return Array.from(new Set(arrayOf(value).map((item) => text(item)).filter(Boolean)))
}

function requireModule(store, module) {
  const code = text(module)
  if (!code) throw new QaError('QA_MODULE_REQUIRED', 'module 不能为空')
  const found = listOf(store, 'modules').find((item) => item && item.id === code)
  if (!found) throw new QaError('QA_MODULE_NOT_FOUND', '模块不存在：' + code)
  return found
}

function findById(list, id) {
  return (list || []).find((item) => item && item.id === id)
}

function checkExpectedVersion(entity, expectedVersion) {
  if (expectedVersion == null || expectedVersion === '') return
  const current = Number(entity.version) || 1
  if (Number(expectedVersion) !== current) {
    throw new QaError('QA_VERSION_CONFLICT', '版本已变化，请刷新后重试', {
      currentVersion: current,
      expectedVersion: Number(expectedVersion),
    })
  }
}

function requireItem(list, id, label, code) {
  const key = text(id)
  if (!key) throw new QaError('QA_ID_REQUIRED', label + ' id 不能为空')
  const found = findById(list, key)
  if (!found) throw new QaError(code || 'QA_NOT_FOUND', label + '不存在：' + key)
  return found
}

function requireRefs(store, ids, key, label, options = {}) {
  const refs = uniqueStrings(ids)
  if (!refs.length) throw new QaError('QA_REF_REQUIRED', label + '至少需要一个')
  const items = refs.map((id) => requireItem(listOf(store, key), id, label, 'QA_REF_NOT_FOUND'))
  if (options.approved) {
    const bad = items.filter((item) => !options.approved.has(item.status))
    if (bad.length) {
      throw new QaError(
        'QA_REF_NOT_APPROVED',
        label + '未批准：' + bad.map((item) => item.id + '[' + item.status + ']').join(', '),
      )
    }
  }
  return items
}

function pushHistory(entity, to, by, reason) {
  if (!Array.isArray(entity.statusHistory)) entity.statusHistory = []
  entity.statusHistory.push({
    from: entity.status || '',
    to,
    at: now(),
    by: by || 'agent',
    reason: reason || '',
  })
}

function approvalId() {
  return 'APR-' + Date.now() + '-' + crypto.randomBytes(2).toString('hex').toUpperCase()
}

function addApproval(store, entry) {
  if (!Array.isArray(store.approvals)) store.approvals = []
  const item = {
    id: approvalId(),
    objectType: entry.objectType,
    objectId: entry.objectId,
    action: entry.action || 'APPROVE',
    approvedBy: entry.approvedBy,
    approvalRef: entry.approvalRef,
    note: entry.note || '',
    hash: entry.hash || '',
    at: now(),
  }
  store.approvals.push(item)
  return item
}

function requireUser(approvedBy) {
  const value = text(approvedBy)
  if (!['user', '用户', 'human'].includes(value)) {
    throw new QaError(
      'QA_USER_APPROVAL_REQUIRED',
      '该操作需要用户确认：approved_by 必须是 user（不能由 agent 自批）',
    )
  }
  return value
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map((key) => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
}

export function sha256(textValue) {
  return crypto.createHash('sha256').update(textValue, 'utf8').digest('hex')
}

export function caseHash(item) {
  const payload = {}
  for (const field of CASE_HASH_FIELDS) payload[field] = item ? item[field] : undefined
  return sha256(stableStringify(payload))
}

export function testpointHash(item) {
  return sha256(stableStringify({
    title: item && item.title,
    objective: item && item.objective,
    scenario: item && item.scenario,
    dimension: item && item.dimension,
    priority: item && item.priority,
    requirementIds: item && item.requirementIds,
  }))
}

export function requirementHash(item) {
  return sha256(stableStringify({
    id: item && item.id,
    title: item && item.title,
    version: item && item.version,
    type: item && item.type,
    description: item && item.description,
    businessReason: item && item.businessReason,
    acceptanceCriteria: item && item.acceptanceCriteria,
  }))
}

/** Fields a case needs before it may move from PROPOSED to REVIEWED. */
export function testpointMissingFields(item) {
  const missing = []
  if (!text(item.objective)) missing.push('objective')
  if (!text(item.scenario)) missing.push('scenario')
  if (!text(item.riskLevel)) missing.push('riskLevel')
  if (!Array.isArray(item.sourceEvidence) || !item.sourceEvidence.length) missing.push('sourceEvidence')
  if (!text(item.dimension) || item.dimension === 'BUSINESS_FLOW') missing.push('dimension')
  if (!text(item.expectedCoverage)) missing.push('expectedCoverage')
  return missing
}

export function caseMissingFields(item) {
  const missing = []
  if (!text(item && item.title)) missing.push('title')
  if (!text(item && item.objective)) missing.push('objective')
  if (!text(item && item.priority)) missing.push('priority')
  if (!text(item && item.riskLevel)) missing.push('riskLevel')
  if (!uniqueStrings(item && item.testpointIds).length) missing.push('testpointIds')
  if (!uniqueStrings(item && item.requirementIds).length) missing.push('requirementIds')
  if (!arrayOf(item && item.preconditions).length) missing.push('preconditions')
  if (!Array.isArray(item && item.testData)) missing.push('testData')
  if (!arrayOf(item && item.steps).length) missing.push('steps')
  if (!arrayOf(item && item.expectedResults).length) missing.push('expectedResults')
  if (!arrayOf(item && item.assertions).length) missing.push('assertions')
  if (!arrayOf(item && item.testLayers).length) missing.push('testLayers')
  if (!arrayOf(item && item.evidenceRequirements).length) missing.push('evidenceRequirements')
  if (!Array.isArray(item && item.businessReferences)) missing.push('businessReferences')
  return missing
}

function pushCaseVersion(store, item, note) {
  if (!Array.isArray(store.caseVersions)) store.caseVersions = []
  store.caseVersions.push({
    caseId: item.id,
    version: item.caseVersion || item.version || 1,
    at: now(),
    status: item.status,
    note: note || '',
    snapshot: {
      title: item.title,
      objective: item.objective,
      priority: item.priority,
      riskLevel: item.riskLevel,
      testpointIds: item.testpointIds || [],
      requirementIds: item.requirementIds || [],
      steps: item.steps || [],
      expectedResults: item.expectedResults || [],
      assertions: item.assertions || [],
      testLayers: item.testLayers || [],
    },
  })
}

// ---------------------------------------------------------------- requirements

export function listRequirements(store, { module, status } = {}) {
  return listOf(store, 'requirements').filter((item) => (
    (!module || item.module === module) && (!status || item.status === status)
  ))
}

export function createRequirement(store, input = {}) {
  requireModule(store, input.module)
  const type = text(input.type) || 'BR'
  if (!REQUIREMENT_TYPES.includes(type)) {
    throw new QaError('QA_REQUIREMENT_TYPE', 'type 只能是 ' + REQUIREMENT_TYPES.join(' / '))
  }
  const title = text(input.title)
  if (!title) throw new QaError('QA_REQUIREMENT_TITLE', 'title 不能为空')
  const id = text(input.requirementId) || nextId(store, text(input.module), type, 3)
  if (findById(listOf(store, 'requirements'), id)) {
    throw new QaError('QA_DUPLICATE_ID', '需求已存在：' + id)
  }
  const priority = text(input.priority) || 'P1'
  if (!PRIORITIES.includes(priority)) throw new QaError('QA_PRIORITY', 'priority 只能是 P0–P3')
  const requirement = {
    id,
    type,
    title,
    description: text(input.description),
    module: text(input.module),
    parentRequirementId: text(input.parentRequirementId),
    source: text(input.source) || 'manual',
    businessReason: text(input.businessReason),
    acceptanceCriteria: uniqueStrings(input.acceptanceCriteria),
    priority,
    version: 1,
    status: 'DRAFT',
    owner: text(input.owner),
    relatedCode: uniqueStrings(input.relatedCode),
    relatedTestpoints: [],
    relatedCases: [],
    createdAt: now(),
    updatedAt: now(),
  }
  store.requirements.push(requirement)
  return requirement
}

export function approveRequirement(store, input = {}) {
  const approvedBy = requireUser(input.approvedBy)
  const requirement = requireItem(listOf(store, 'requirements'), input.requirementId, '需求', 'QA_REQUIREMENT_NOT_FOUND')
  checkExpectedVersion(requirement, input.expectedVersion)
  if (requirement.status === 'DEPRECATED' || requirement.status === 'REJECTED') {
    throw new QaError('QA_REQUIREMENT_STATUS', '需求状态不允许批准：' + requirement.status)
  }
  if (requirement.status === 'APPROVED') return requirement
  requirement.status = 'APPROVED'
  requirement.version = (Number(requirement.version) || 1) + 1
  requirement.approvedAt = now()
  requirement.updatedAt = now()
  if (!Array.isArray(store.requirementVersions)) store.requirementVersions = []
  store.requirementVersions.push({
    reqId: requirement.id,
    version: requirement.version,
    at: now(),
    reason: text(input.reason) || '批准',
    approvedBy,
    approvalRef: text(input.approvalRef),
    diff: 'status -> APPROVED',
  })
  addApproval(store, {
    objectType: 'requirement',
    objectId: requirement.id,
    approvedBy,
    approvalRef: text(input.approvalRef),
    note: text(input.reason),
    hash: sha256(stableStringify({ id: requirement.id, title: requirement.title, version: requirement.version })),
  })
  return requirement
}


const REQUIREMENT_PATCH_FIELDS = new Set([
  'title', 'description', 'type', 'priority', 'businessReason',
  'acceptanceCriteria', 'parentRequirementId', 'owner', 'relatedCode', 'source',
  'businessPurpose', 'users', 'scenarios', 'process', 'inputs', 'systemLogic',
  'rules', 'outputs', 'dataImpact', 'exceptions', 'relatedFunctions',
  'sourceRefs', 'openQuestions', 'confidence',
])

export function updateRequirement(store, input = {}) {
  const requirement = requireItem(listOf(store, 'requirements'), input.requirementId, '需求', 'QA_REQUIREMENT_NOT_FOUND')
  checkExpectedVersion(requirement, input.expectedVersion)
  const patch = input.patch
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new QaError('QA_REQUIREMENT_PATCH', 'patch 必须是对象')
  }
  const unknown = Object.keys(patch).filter((key) => !REQUIREMENT_PATCH_FIELDS.has(key))
  if (unknown.length) throw new QaError('QA_REQUIREMENT_PATCH_FIELD', '不允许更新的字段：' + unknown.join(', '))
  if (patch.type != null && !REQUIREMENT_TYPES.includes(String(patch.type))) {
    throw new QaError('QA_REQUIREMENT_TYPE', 'type 只能是 ' + REQUIREMENT_TYPES.join(' / '))
  }
  if (patch.priority != null && !PRIORITIES.includes(String(patch.priority))) {
    throw new QaError('QA_PRIORITY', 'priority 只能是 P0–P3')
  }
  const wasApproved = requirement.status === 'APPROVED'
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'acceptanceCriteria' || key === 'relatedCode') requirement[key] = uniqueStrings(value)
    else requirement[key] = value
  }
  requirement.version = (Number(requirement.version) || 1) + 1
  requirement.updatedAt = now()
  if (wasApproved) {
    requirement.status = 'PROPOSED'
    requirement.approvedAt = null
    pushHistory(requirement, 'PROPOSED', text(input.updatedBy) || 'agent', text(input.note) ? text(input.note) + '（内容变更，审批失效）' : '内容变更，审批失效')
  }
  if (!Array.isArray(store.requirementVersions)) store.requirementVersions = []
  store.requirementVersions.push({
    reqId: requirement.id,
    version: requirement.version,
    at: now(),
    reason: text(input.note) || '更新',
    approvedBy: '',
    approvalRef: '',
    diff: 'content updated',
  })
  return requirement
}

// ---------------------------------------------------------------- test points

export function listTestpoints(store, { module, status, dimension } = {}) {
  return listOf(store, 'testpoints').filter((item) => (
    (!module || item.module === module)
    && (!status || item.status === status)
    && (!dimension || item.dimension === dimension)
  ))
}

export function proposeTestpoint(store, input = {}) {
  requireModule(store, input.module)
  const title = text(input.title)
  if (!title) throw new QaError('QA_TESTPOINT_TITLE', 'title 不能为空')
  const requirementIds = requireRefs(store, input.requirementIds, 'requirements', '需求')
  const id = text(input.testpointId) || nextId(store, text(input.module), 'TP', 2)
  if (findById(listOf(store, 'testpoints'), id)) {
    throw new QaError('QA_DUPLICATE_ID', '测试点已存在：' + id)
  }
  const priority = text(input.priority) || 'P1'
  if (!PRIORITIES.includes(priority)) throw new QaError('QA_PRIORITY', 'priority 只能是 P0–P3')
  const riskLevel = text(input.riskLevel) || 'MEDIUM'
  if (!RISK_LEVELS.includes(riskLevel)) throw new QaError('QA_RISK_LEVEL', 'risk_level 只能是 ' + RISK_LEVELS.join(' / '))
  const dimension = text(input.dimension) || 'D01'
  if (!DIMENSIONS.includes(dimension)) {
    throw new QaError('QA_DIMENSION', 'dimension 只能是 ' + DIMENSIONS.join(' / '))
  }
  const testpoint = {
    id,
    module: text(input.module),
    title,
    objective: text(input.objective),
    scenario: text(input.scenario),
    dimension,
    priority,
    riskLevel,
    status: 'PROPOSED',
    requirementIds: requirementIds.map((item) => item.id),
    sourceEvidence: uniqueStrings(input.sourceEvidence),
    expectedCoverage: text(input.expectedCoverage),
    statusHistory: [{ from: '', to: 'PROPOSED', at: now(), by: text(input.createdBy) || 'agent', reason: '' }],
    createdAt: now(),
    updatedAt: now(),
  }
  store.testpoints.push(testpoint)
  return testpoint
}

export function reviewTestpoint(store, input = {}) {
  const testpoint = requireItem(listOf(store, 'testpoints'), input.testpointId, '测试点', 'QA_TESTPOINT_NOT_FOUND')
  checkExpectedVersion(testpoint, input.expectedVersion)
  if (!['PROPOSED', 'REVIEWED'].includes(testpoint.status)) {
    throw new QaError('QA_TESTPOINT_STATUS', '测试点当前状态不允许复核：' + testpoint.status)
  }
  const missing = testpointMissingFields(testpoint)
  if (missing.length) {
    throw new QaError('QA_TESTPOINT_INCOMPLETE', '测试点字段不完整：' + missing.join(', '), { missing })
  }
  if (testpoint.status === 'REVIEWED') return testpoint
  pushHistory(testpoint, 'REVIEWED', text(input.reviewedBy) || 'agent', text(input.note))
  testpoint.status = 'REVIEWED'
  testpoint.reviewedAt = now()
  testpoint.updatedAt = now()
  return testpoint
}

export function approveTestpoint(store, input = {}) {
  const approvedBy = requireUser(input.approvedBy)
  const testpoint = requireItem(listOf(store, 'testpoints'), input.testpointId, '测试点', 'QA_TESTPOINT_NOT_FOUND')
  checkExpectedVersion(testpoint, input.expectedVersion)
  if (testpoint.status !== 'REVIEWED') {
    throw new QaError('QA_TESTPOINT_STATUS', '测试点必须先 REVIEWED 才能批准，当前：' + testpoint.status)
  }
  const missing = testpointMissingFields(testpoint)
  if (missing.length) {
    throw new QaError('QA_TESTPOINT_INCOMPLETE', '测试点字段不完整：' + missing.join(', '), { missing })
  }
  requireRefs(store, testpoint.requirementIds, 'requirements', '需求', { approved: APPROVED_REQUIREMENT_STATUSES })
  testpoint.status = 'APPROVED'
  testpoint.approvedAt = now()
  testpoint.updatedAt = now()
  testpoint.approval = {
    approvedBy,
    approvedAt: testpoint.approvedAt,
    approvalRef: text(input.approvalRef),
    testpointHash: testpointHash(testpoint),
    note: text(input.note),
  }
  pushHistory(testpoint, 'APPROVED', approvedBy, text(input.note))
  addApproval(store, {
    objectType: 'testpoint',
    objectId: testpoint.id,
    approvedBy,
    approvalRef: text(input.approvalRef),
    note: text(input.note),
    hash: testpoint.approval.testpointHash,
  })
  return testpoint
}


const TESTPOINT_PATCH_FIELDS = new Set([
  'title', 'objective', 'scenario', 'dimension', 'priority',
  'riskLevel', 'requirementIds', 'sourceEvidence', 'expectedCoverage',
  'purpose', 'background', 'scope', 'preconditions', 'testData',
  'steps', 'expectedResults', 'passCriteria', 'failCriteria',
  'exceptions', 'basis', 'method', 'evidenceRequirements',
  'relatedIds', 'source', 'confidence',
])

export function updateTestpoint(store, input = {}) {
  const testpoint = requireItem(listOf(store, 'testpoints'), input.testpointId, '测试点', 'QA_TESTPOINT_NOT_FOUND')
  checkExpectedVersion(testpoint, input.expectedVersion)
  if (testpoint.status === 'DEPRECATED') {
    throw new QaError('QA_TESTPOINT_STATUS', '已废弃测试点不能更新')
  }
  const patch = input.patch
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new QaError('QA_TESTPOINT_PATCH', 'patch 必须是对象')
  }
  const unknown = Object.keys(patch).filter((key) => !TESTPOINT_PATCH_FIELDS.has(key))
  if (unknown.length) throw new QaError('QA_TESTPOINT_PATCH_FIELD', '不允许更新的字段：' + unknown.join(', '))
  if (patch.dimension != null && !DIMENSIONS.includes(String(patch.dimension))) {
    throw new QaError('QA_DIMENSION', 'dimension 只能是 ' + DIMENSIONS.join(' / '))
  }
  if (patch.priority != null && !PRIORITIES.includes(String(patch.priority))) {
    throw new QaError('QA_PRIORITY', 'priority 只能是 P0–P3')
  }
  if (patch.riskLevel != null && !RISK_LEVELS.includes(String(patch.riskLevel))) {
    throw new QaError('QA_RISK_LEVEL', 'risk_level 只能是 ' + RISK_LEVELS.join(' / '))
  }
  if (patch.requirementIds != null) {
    requireRefs(store, patch.requirementIds, 'requirements', '需求')
  }
  const wasApproved = testpoint.status === 'APPROVED'
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'sourceEvidence') testpoint[key] = uniqueStrings(value)
    else if (key === 'requirementIds') testpoint[key] = uniqueStrings(value)
    else testpoint[key] = value
  }
  testpoint.version = (Number(testpoint.version) || 1) + 1
  testpoint.updatedAt = now()
  if (wasApproved) {
    testpoint.status = 'REVIEWED'
    testpoint.approval = null
    pushHistory(testpoint, 'REVIEWED', text(input.updatedBy) || 'agent', text(input.note) ? text(input.note) + '（内容变更，审批失效）' : '内容变更，审批失效')
  }
  return testpoint
}

// ---------------------------------------------------------------- cases

export function listCases(store, { module, status, priority, testpointId } = {}) {
  return listOf(store, 'cases').filter((item) => (
    (!module || item.module === module)
    && (!status || item.status === status)
    && (!priority || item.priority === priority)
    && (!testpointId || uniqueStrings(item.testpointIds).includes(testpointId))
  ))
}

export function generateCase(store, input = {}) {
  requireModule(store, input.module)
  const title = text(input.title)
  const objective = text(input.objective)
  if (!title) throw new QaError('QA_CASE_TITLE', 'title 不能为空')
  if (!objective) throw new QaError('QA_CASE_OBJECTIVE', 'objective 不能为空')
  const priority = text(input.priority) || 'P1'
  if (!PRIORITIES.includes(priority)) throw new QaError('QA_PRIORITY', 'priority 只能是 P0–P3')
  const riskLevel = text(input.riskLevel) || 'MEDIUM'
  if (!RISK_LEVELS.includes(riskLevel)) throw new QaError('QA_RISK_LEVEL', 'risk_level 只能是 ' + RISK_LEVELS.join(' / '))
  const testpointIds = requireRefs(store, input.testpointIds, 'testpoints', '测试点')
  const requirementIds = requireRefs(store, input.requirementIds, 'requirements', '需求')
  const testLayers = uniqueStrings(input.testLayers)
  if (!testLayers.length) throw new QaError('QA_TEST_LAYERS', 'test_layers 至少需要一个')
  const badLayer = testLayers.find((layer) => !TEST_LAYERS.includes(layer))
  if (badLayer) throw new QaError('QA_TEST_LAYER', 'test_layers 含未知层：' + badLayer)
  const id = text(input.caseId) || nextId(store, text(input.module), 'TC', 2)
  if (findById(listOf(store, 'cases'), id)) {
    throw new QaError('QA_DUPLICATE_ID', '案例已存在：' + id)
  }
  const item = {
    id,
    module: text(input.module),
    title,
    objective,
    priority,
    riskLevel,
    status: 'PROPOSED',
    caseVersion: 1,
    version: 1,
    preconditions: uniqueStrings(input.preconditions),
    testData: arrayOf(input.testData),
    steps: arrayOf(input.steps),
    expectedResults: uniqueStrings(input.expectedResults),
    assertions: arrayOf(input.assertions),
    testLayers,
    requirementIds: requirementIds.map((entry) => entry.id),
    testpointIds: testpointIds.map((entry) => entry.id),
    businessReferences: uniqueStrings(input.businessReferences),
    evidenceRequirements: uniqueStrings(input.evidenceRequirements),
    automation: null,
    automationStatus: 'NOT_AUTOMATED',
    automationScriptStatus: 'NOT_CREATED',
    automationSelector: null,
    dataStrategy: input.dataStrategy && typeof input.dataStrategy === 'object' ? input.dataStrategy : {},
    cleanup: input.cleanup && typeof input.cleanup === 'object' ? input.cleanup : {},
    dependencies: uniqueStrings(input.dependencies),
    knownIssues: uniqueStrings(input.knownIssues),
    sourceChangeId: text(input.sourceChangeId) || null,
    blockedReason: null,
    approval: null,
    statusHistory: [{ from: '', to: 'PROPOSED', at: now(), by: text(input.createdBy) || 'agent', reason: '' }],
    createdAt: now(),
    updatedAt: now(),
  }
  store.cases.push(item)
  return item
}

const CASE_PATCH_FIELDS = new Set([
  'title', 'objective', 'priority', 'riskLevel', 'preconditions', 'testData', 'steps',
  'expectedResults', 'assertions', 'testLayers', 'requirementIds', 'testpointIds',
  'businessReferences', 'evidenceRequirements', 'automationScriptStatus', 'sourceChangeId',
  'blockedReason', 'dataStrategy', 'cleanup', 'dependencies', 'knownIssues',
])

export function updateCase(store, input = {}) {
  const item = requireItem(listOf(store, 'cases'), input.caseId, '案例', 'QA_CASE_NOT_FOUND')
  checkExpectedVersion(item, input.expectedVersion)
  const patch = input.patch
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    throw new QaError('QA_CASE_PATCH', 'patch 必须是对象')
  }
  const unknown = Object.keys(patch).filter((key) => !CASE_PATCH_FIELDS.has(key))
  if (unknown.length) throw new QaError('QA_CASE_PATCH_FIELD', '不允许更新的字段：' + unknown.join(', '))
  const next = { ...item }
  for (const [key, value] of Object.entries(patch)) {
    if (['preconditions', 'expectedResults', 'testLayers', 'businessReferences', 'evidenceRequirements', 'requirementIds', 'testpointIds', 'dependencies', 'knownIssues'].includes(key)) {
      next[key] = uniqueStrings(value)
    } else if (['testData', 'steps', 'assertions'].includes(key)) {
      if (!Array.isArray(value)) throw new QaError('QA_CASE_PATCH_TYPE', key + ' 必须是数组')
      next[key] = value
    } else if (key === 'dataStrategy' || key === 'cleanup') {
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new QaError('QA_CASE_PATCH_TYPE', key + ' 必须是对象')
      }
      next[key] = value
    } else {
      next[key] = value
    }
  }
  if (patch.requirementIds) requireRefs(store, next.requirementIds, 'requirements', '需求')
  if (patch.testpointIds) requireRefs(store, next.testpointIds, 'testpoints', '测试点')
  if (patch.testLayers) {
    const bad = next.testLayers.find((layer) => !TEST_LAYERS.includes(layer))
    if (bad) throw new QaError('QA_TEST_LAYER', 'test_layers 含未知层：' + bad)
  }
  const wasApproved = APPROVED_CASE_STATUSES.has(item.status)
  Object.assign(item, next)
  item.version = (Number(item.version) || 1) + 1
  item.caseVersion = (Number(item.caseVersion) || 1) + 1
  item.updatedAt = now()
  if (wasApproved) {
    item.status = 'REVIEWED'
    item.approval = null
    pushHistory(item, 'REVIEWED', text(input.updatedBy) || 'agent', text(input.note) || '内容变更，审批失效')
  }
  return item
}

export function reviewCase(store, input = {}) {
  const item = requireItem(listOf(store, 'cases'), input.caseId, '案例', 'QA_CASE_NOT_FOUND')
  checkExpectedVersion(item, input.expectedVersion)
  if (!['PROPOSED', 'REVIEWED'].includes(item.status)) {
    throw new QaError('QA_CASE_STATUS', '案例当前状态不允许复核：' + item.status)
  }
  const missing = caseMissingFields(item)
  if (missing.length) {
    throw new QaError('QA_CASE_INCOMPLETE', '案例字段不完整：' + missing.join(', '), { missing })
  }
  if (item.status === 'REVIEWED') return item
  pushHistory(item, 'REVIEWED', text(input.reviewedBy) || 'agent', text(input.note))
  item.status = 'REVIEWED'
  item.reviewedAt = now()
  item.updatedAt = now()
  pushCaseVersion(store, item, 'reviewed')
  return item
}

export function approveCase(store, input = {}) {
  const approvedBy = requireUser(input.approvedBy)
  const item = requireItem(listOf(store, 'cases'), input.caseId, '案例', 'QA_CASE_NOT_FOUND')
  checkExpectedVersion(item, input.expectedVersion)
  if (item.status !== 'REVIEWED') {
    throw new QaError('QA_CASE_STATUS', '案例必须先 REVIEWED 才能批准，当前：' + item.status)
  }
  const missing = caseMissingFields(item)
  if (missing.length) {
    throw new QaError('QA_CASE_INCOMPLETE', '案例字段不完整：' + missing.join(', '), { missing })
  }
  requireRefs(store, item.testpointIds, 'testpoints', '测试点', { approved: new Set(['APPROVED']) })
  requireRefs(store, item.requirementIds, 'requirements', '需求', { approved: APPROVED_REQUIREMENT_STATUSES })
  item.status = 'APPROVED'
  item.approvedAt = now()
  item.updatedAt = now()
  item.approval = {
    approvedBy,
    approvedAt: item.approvedAt,
    approvalRef: text(input.approvalRef),
    caseHash: caseHash(item),
    note: text(input.note),
  }
  pushHistory(item, 'APPROVED', approvedBy, text(input.note))
  pushCaseVersion(store, item, 'approved')
  addApproval(store, {
    objectType: 'case',
    objectId: item.id,
    approvedBy,
    approvalRef: text(input.approvalRef),
    note: text(input.note),
    hash: item.approval.caseHash,
  })
  return item
}

export function automateCase(store, input = {}, options = {}) {
  const cwd = options.cwd || process.cwd()
  const item = requireItem(listOf(store, 'cases'), input.caseId, '案例', 'QA_CASE_NOT_FOUND')
  checkExpectedVersion(item, input.expectedVersion)
  if (!APPROVED_CASE_STATUSES.has(item.status)) {
    throw new QaError('QA_CASE_STATUS', '只有 APPROVED/AUTOMATED 案例才能登记自动化，当前：' + item.status)
  }
  const script = text(input.automationScript)
  if (!script) throw new QaError('QA_AUTOMATION_SCRIPT', 'automation_script 不能为空')
  if (!fileExistsInside(cwd, script)) {
    throw new QaError('QA_AUTOMATION_SCRIPT_MISSING', '自动化脚本不存在或不在工作区内：' + script)
  }
  item.automation = script
  item.automationSelector = input.automationSelector && typeof input.automationSelector === 'object'
    ? input.automationSelector
    : null
  item.automationStatus = 'AUTOMATED'
  item.automationScriptStatus = 'READY'
  item.updatedAt = now()
  if (item.status !== 'AUTOMATED') {
    pushHistory(item, 'AUTOMATED', text(input.updatedBy) || 'agent', text(input.note))
    item.status = 'AUTOMATED'
  }
  pushCaseVersion(store, item, 'automated')
  return item
}

// ---------------------------------------------------------------- trace / gaps / report

export function traceMatrix(store, { module } = {}) {
  const requirements = listOf(store, 'requirements').filter((item) => !module || item.module === module)
  const testpoints = listOf(store, 'testpoints').filter((item) => !module || item.module === module)
  const cases = listOf(store, 'cases').filter((item) => !module || item.module === module)
  const rows = requirements.map((requirement) => {
    const tps = testpoints.filter((item) => uniqueStrings(item.requirementIds).includes(requirement.id))
    const cs = cases.filter((item) => uniqueStrings(item.requirementIds).includes(requirement.id))
    return {
      requirementId: requirement.id,
      requirementTitle: requirement.title,
      requirementStatus: requirement.status,
      testpointIds: tps.map((item) => item.id),
      caseIds: cs.map((item) => item.id),
      automatedCaseIds: cs.filter((item) => item.automation).map((item) => item.id),
    }
  })
  return {
    module: module || '',
    rows,
    totals: {
      requirements: requirements.length,
      testpoints: testpoints.length,
      cases: cases.length,
      automatedCases: cases.filter((item) => item.automation).length,
    },
  }
}

export function coverageGaps(store, { module, cwd } = {}) {
  const root = cwd || process.cwd()
  const requirements = listOf(store, 'requirements').filter((item) => !module || item.module === module)
  const testpoints = listOf(store, 'testpoints').filter((item) => !module || item.module === module)
  const cases = listOf(store, 'cases').filter((item) => !module || item.module === module)
  const modules = listOf(store, 'modules').filter((item) => !module || item.id === module)
  const gaps = []
  const add = (kind, id, detail) => gaps.push({ kind, id, detail })

  const approvedRequirements = requirements.filter((item) => APPROVED_REQUIREMENT_STATUSES.has(item.status))
  const approvedTestpoints = testpoints.filter((item) => item.status === 'APPROVED')
  const approvedCases = cases.filter((item) => APPROVED_CASE_STATUSES.has(item.status))

  for (const requirement of approvedRequirements) {
    const linked = approvedTestpoints.filter((item) => uniqueStrings(item.requirementIds).includes(requirement.id))
    if (!linked.length) add('REQ_WITHOUT_TESTPOINT', requirement.id, requirement.title)
  }
  for (const testpoint of approvedTestpoints) {
    const linked = approvedCases.filter((item) => uniqueStrings(item.testpointIds).includes(testpoint.id))
    if (!linked.length) add('TESTPOINT_WITHOUT_CASE', testpoint.id, testpoint.title)
  }
  for (const testpoint of testpoints) {
    if (!uniqueStrings(testpoint.requirementIds).length) add('TESTPOINT_WITHOUT_REQUIREMENT', testpoint.id, testpoint.title)
  }
  for (const item of cases) {
    if (!uniqueStrings(item.requirementIds).length) add('CASE_WITHOUT_REQUIREMENT', item.id, item.title)
    if (!uniqueStrings(item.testpointIds).length) add('CASE_WITHOUT_TESTPOINT', item.id, item.title)
  }
  for (const item of approvedCases) {
    if (!item.automation) add('CASE_WITHOUT_AUTOMATION', item.id, item.title)
    else if (!fileExistsInside(root, item.automation)) {
      add('AUTOMATION_SCRIPT_MISSING', item.id, item.automation)
    }
    if (!item.approval || !item.approval.caseHash) {
      add('APPROVAL_MISSING', item.id, item.title)
    } else if (item.approval.caseHash !== caseHash(item)) {
      add('APPROVAL_STALE', item.id, '案例内容已变化，审批哈希失效')
    }
    const missing = caseMissingFields(item)
    if (missing.length) add('CASE_FIELDS_INCOMPLETE', item.id, missing.join(', '))
  }
  for (const item of modules) {
    if (!cases.some((entry) => entry.module === item.id)) add('MODULE_WITHOUT_CASE', item.id, item.name)
  }

  return {
    module: module || '',
    gaps,
    summary: {
      requirements: requirements.length,
      approvedRequirements: approvedRequirements.length,
      testpoints: testpoints.length,
      approvedTestpoints: approvedTestpoints.length,
      cases: cases.length,
      approvedCases: approvedCases.length,
      automatedCases: approvedCases.filter((item) => item.automation).length,
      gaps: gaps.length,
    },
  }
}

function percent(numerator, denominator) {
  if (!denominator) return '0%'
  return Math.round((numerator / denominator) * 1000) / 10 + '%'
}

export function caseReport(store, { module, cwd } = {}) {
  const trace = traceMatrix(store, { module })
  const gaps = coverageGaps(store, { module, cwd })
  const requirements = listOf(store, 'requirements').filter((item) => !module || item.module === module)
  const testpoints = listOf(store, 'testpoints').filter((item) => !module || item.module === module)
  const cases = listOf(store, 'cases').filter((item) => !module || item.module === module)
  const approvedRequirements = requirements.filter((item) => APPROVED_REQUIREMENT_STATUSES.has(item.status))
  const approvedTestpoints = testpoints.filter((item) => item.status === 'APPROVED')
  const approvedCases = cases.filter((item) => APPROVED_CASE_STATUSES.has(item.status))
  const automated = approvedCases.filter((item) => item.automation)

  const lines = []
  lines.push('# RWA QA Manager · 模块质量报告')
  lines.push('')
  lines.push('- 生成时间：' + now())
  lines.push('- 项目：' + (store.project && store.project.name || 'RWA 监管计量系统'))
  lines.push('- 模块：' + (module || '全部'))
  lines.push('- 数据文件：qa/manager/data/store.json')
  lines.push('')
  lines.push('## 1. 指标')
  lines.push('')
  lines.push('| 指标 | 数值 |')
  lines.push('| --- | --- |')
  lines.push('| 需求总数 | ' + requirements.length + ' |')
  lines.push('| 已批准需求 | ' + approvedRequirements.length + ' |')
  lines.push('| 测试点总数 | ' + testpoints.length + ' |')
  lines.push('| 已批准测试点 | ' + approvedTestpoints.length + ' |')
  lines.push('| 案例总数 | ' + cases.length + ' |')
  lines.push('| 有效案例（APPROVED/AUTOMATED） | ' + approvedCases.length + ' |')
  lines.push('| 已自动化案例 | ' + automated.length + ' |')
  lines.push('| 测试点覆盖率 | ' + percent(approvedTestpoints.length, approvedRequirements.length) + ' |')
  lines.push('| 案例覆盖率 | ' + percent(approvedCases.length, approvedTestpoints.length) + ' |')
  lines.push('| 自动化覆盖率 | ' + percent(automated.length, approvedCases.length) + ' |')
  lines.push('| 覆盖缺口 | ' + gaps.gaps.length + ' |')
  lines.push('')
  lines.push('## 2. 追溯矩阵')
  lines.push('')
  lines.push('| 需求 | 状态 | 测试点 | 案例 | 自动化 |')
  lines.push('| --- | --- | --- | --- | --- |')
  for (const row of trace.rows) {
    lines.push('| ' + row.requirementId + ' ' + row.requirementTitle + ' | ' + row.requirementStatus
      + ' | ' + row.testpointIds.length + ' | ' + row.caseIds.length + ' | ' + row.automatedCaseIds.length + ' |')
  }
  lines.push('')
  lines.push('## 2.1 案例明细')
  lines.push('')
  lines.push('| 案例 | 标题 | 状态 | 优先级 | 自动化 |')
  lines.push('| --- | --- | --- | --- | --- |')
  for (const item of cases) {
    lines.push('| ' + item.id + ' | ' + item.title + ' | ' + item.status + ' | ' + (item.priority || '') + ' | ' + (item.automation || '—') + ' |')
  }
  lines.push('')
  lines.push('## 3. 覆盖缺口')
  lines.push('')
  if (!gaps.gaps.length) {
    lines.push('- 无')
  } else {
    for (const gap of gaps.gaps) lines.push('- [' + gap.kind + '] ' + gap.id + ' · ' + gap.detail)
  }
  lines.push('')
  lines.push('## 4. 状态分布')
  lines.push('')
  lines.push('| 对象 | 状态 | 数量 |')
  lines.push('| --- | --- | --- |')
  for (const status of ['DRAFT', 'PROPOSED', 'REVIEWED', 'APPROVED', 'AUTOMATED', 'DEPRECATED']) {
    const reqCount = requirements.filter((item) => item.status === status).length
    const tpCount = testpoints.filter((item) => item.status === status).length
    const caseCount = cases.filter((item) => item.status === status).length
    if (reqCount || tpCount || caseCount) {
      lines.push('| 需求 | ' + status + ' | ' + reqCount + ' |')
      lines.push('| 测试点 | ' + status + ' | ' + tpCount + ' |')
      lines.push('| 案例 | ' + status + ' | ' + caseCount + ' |')
    }
  }
  lines.push('')
  lines.push('## 5. 说明')
  lines.push('')
  lines.push('- 本报告只读取 `qa/manager/data/store.json`，不执行测试、不写业务库。')
  lines.push('- `BLOCKED` 是执行条件/结果，不是案例生命周期状态。')
  lines.push('- 覆盖率分母不含 `NOT_IN_SCOPE`；当前报告只统计 store 中的有效案例。')
  return lines.join('\n')
}

// ---------------------------------------------------------------- runs

export function recordRun(store, input = {}) {
  const module = text(input.module)
  if (!module) throw new QaError('QA_MODULE_REQUIRED', 'module 不能为空')
  requireModule(store, module)
  const status = text(input.status) || 'NOT_RUN'
  if (!RUN_STATUSES.includes(status)) {
    throw new QaError('QA_RUN_STATUS', 'status 只能是 ' + RUN_STATUSES.join(' / '))
  }
  const run = {
    runId: text(input.runId) || 'RUN-' + new Date().toISOString().replace(/[-:TZ.]/g, '').slice(0, 14),
    module,
    status,
    passed: Number(input.passed) || 0,
    failed: Number(input.failed) || 0,
    blocked: Number(input.blocked) || 0,
    evidence: text(input.evidence),
    note: text(input.note),
    recordedAt: now(),
  }
  store.runs.push(run)
  return run
}

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { emptyStore } from '../src/store.mjs'
import {
  approveCase,
  approveRequirement,
  approveTestpoint,
  automateCase,
  caseHash,
  caseReport,
  coverageGaps,
  createRequirement,
  generateCase,
  listCases,
  listRequirements,
  listTestpoints,
  proposeTestpoint,
  reviewCase,
  reviewTestpoint,
  traceMatrix,
  updateCase,
  updateRequirement,
  updateTestpoint,
} from '../src/domain.mjs'

function baseStore() {
  const store = emptyStore()
  store.project = { id: 'RWA', name: 'RWA 监管计量系统' }
  store.modules = [
    { id: 'M01', name: '监管规则配置', scope: '规则维护' },
    { id: 'M02', name: '产品注册与产品配置', scope: '产品注册' },
  ]
  return store
}

function approvedRequirement(store) {
  const requirement = createRequirement(store, {
    module: 'M01',
    type: 'FR',
    title: '规则文档应可保存并刷新可见',
    description: '保存后页面、接口、数据库一致。',
    acceptanceCriteria: ['Given draft version, when save, then revision +1'],
    priority: 'P0',
  })
  approveRequirement(store, {
    requirementId: requirement.id,
    approvedBy: 'user',
    approvalRef: 'chat-001',
    reason: '同意',
  })
  return requirement
}

function approvedTestpoint(store, requirement) {
  const testpoint = proposeTestpoint(store, {
    module: 'M01',
    title: '保存后刷新可见',
    objective: '证明保存链路完整',
    scenario: '修改标题后保存并刷新',
    dimension: 'D01',
    priority: 'P0',
    riskLevel: 'HIGH',
    sourceEvidence: ['监管规则配置页'],
    expectedCoverage: '保存链路',
    requirementIds: [requirement.id],
  })
  reviewTestpoint(store, { testpointId: testpoint.id, reviewedBy: 'designer' })
  approveTestpoint(store, {
    testpointId: testpoint.id,
    approvedBy: 'user',
    approvalRef: 'chat-002',
    note: '同意',
  })
  return testpoint
}

function fullCase(store, requirement, testpoint) {
  return generateCase(store, {
    module: 'M01',
    title: '保存后接口/页面/数据库一致',
    objective: '验证保存链路',
    priority: 'P0',
    riskLevel: 'HIGH',
    testpointIds: [testpoint.id],
    requirementIds: [requirement.id],
    preconditions: ['版本为 draft'],
    testData: [{ id: 'TD-01', kind: 'existing' }],
    steps: [{ n: 1, action: '打开页面', expected: '加载成功' }],
    expectedResults: ['保存成功'],
    assertions: [{ id: 'A1', layer: 'API', type: 'status', expected: 200 }],
    testLayers: ['UI', 'API', 'DB'],
    evidenceRequirements: ['screenshot', 'api_summary', 'db_before_after'],
    businessReferences: ['STC_EXPOSURE_CLASSIFICATION'],
  })
}

function tempWorkspace() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rwa-qa-plugin-'))
  fs.mkdirSync(path.join(dir, 'qa', 'tests', 'e2e'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'qa', 'tests', 'e2e', 'demo.spec.js'), '// demo\n', 'utf8')
  return dir
}

test('需求：创建后为 DRAFT，只有用户可批准并留版本/审批记录', () => {
  const store = baseStore()
  const requirement = createRequirement(store, {
    module: 'M01',
    type: 'FR',
    title: '规则文档应可保存',
    acceptanceCriteria: ['Given draft, when save, then revision +1'],
  })
  assert.equal(requirement.id, 'M01-FR-001')
  assert.equal(requirement.status, 'DRAFT')
  assert.equal(listRequirements(store, { module: 'M01' }).length, 1)

  assert.throws(
    () => approveRequirement(store, { requirementId: requirement.id, approvedBy: 'agent', approvalRef: 'x' }),
    /user/,
  )

  const approved = approveRequirement(store, {
    requirementId: requirement.id,
    approvedBy: 'user',
    approvalRef: 'chat-001',
    reason: '同意',
  })
  assert.equal(approved.status, 'APPROVED')
  assert.equal(approved.version, 2)
  assert.equal(store.requirementVersions.length, 1)
  assert.equal(store.approvals.length, 1)
  assert.equal(store.approvals[0].objectType, 'requirement')
})

test('测试点：必须先关联需求、REVIEWED 后才能由用户批准', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)

  const testpoint = proposeTestpoint(store, {
    module: 'M01',
    title: '保存后刷新可见',
    objective: '证明保存链路完整',
    scenario: '修改标题后保存并刷新',
    dimension: 'D01',
    priority: 'P0',
    riskLevel: 'HIGH',
    sourceEvidence: ['监管规则配置页'],
    expectedCoverage: '保存链路',
    requirementIds: [requirement.id],
  })
  assert.equal(testpoint.id, 'M01-TP-01')
  assert.equal(testpoint.status, 'PROPOSED')
  assert.throws(
    () => approveTestpoint(store, { testpointId: testpoint.id, approvedBy: 'user', approvalRef: 'chat-002' }),
    /REVIEWED/,
  )

  reviewTestpoint(store, { testpointId: testpoint.id, reviewedBy: 'designer' })
  const approved = approveTestpoint(store, {
    testpointId: testpoint.id,
    approvedBy: 'user',
    approvalRef: 'chat-002',
    note: '同意',
  })
  assert.equal(approved.status, 'APPROVED')
  assert.ok(approved.approval.testpointHash)
  assert.equal(listTestpoints(store, { module: 'M01', status: 'APPROVED' }).length, 1)
})

test('案例：字段不完整不能 REVIEWED，完整后按 REVIEWED→APPROVED 流转', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)
  const testpoint = approvedTestpoint(store, requirement)

  const minimal = generateCase(store, {
    module: 'M01',
    title: '保存链路',
    objective: '验证保存',
    priority: 'P0',
    testpointIds: [testpoint.id],
    requirementIds: [requirement.id],
    steps: [{ n: 1 }],
    expectedResults: ['ok'],
    assertions: [{ id: 'A1' }],
    testLayers: ['UI'],
  })
  assert.equal(minimal.id, 'M01-TC-01')
  assert.equal(minimal.status, 'PROPOSED')
  assert.throws(() => reviewCase(store, { caseId: minimal.id }), /preconditions|evidenceRequirements|businessReferences/)

  updateCase(store, {
    caseId: minimal.id,
    patch: {
      preconditions: ['版本为 draft'],
      evidenceRequirements: ['screenshot'],
      businessReferences: ['STC_EXPOSURE_CLASSIFICATION'],
    },
  })
  const reviewed = reviewCase(store, { caseId: minimal.id, reviewedBy: 'designer' })
  assert.equal(reviewed.status, 'REVIEWED')

  const approved = approveCase(store, {
    caseId: minimal.id,
    approvedBy: 'user',
    approvalRef: 'chat-003',
    note: '同意',
  })
  assert.equal(approved.status, 'APPROVED')
  assert.equal(approved.approval.caseHash, caseHash(approved))
  assert.equal(store.caseVersions.length >= 2, true)
  assert.equal(listCases(store, { module: 'M01', status: 'APPROVED' }).length, 1)

  const matrix = traceMatrix(store, { module: 'M01' })
  assert.equal(matrix.rows.length, 1)
  assert.deepEqual(matrix.rows[0].caseIds, [minimal.id])
  assert.equal(matrix.totals.cases, 1)
})

test('案例：内容变化使审批哈希失效，覆盖缺口能识别', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)
  const testpoint = approvedTestpoint(store, requirement)
  const item = fullCase(store, requirement, testpoint)
  updateCase(store, {
    caseId: item.id,
    patch: {
      preconditions: ['版本为 draft'],
      evidenceRequirements: ['screenshot'],
      businessReferences: ['STC_EXPOSURE_CLASSIFICATION'],
    },
  })
  reviewCase(store, { caseId: item.id })
  approveCase(store, { caseId: item.id, approvedBy: 'user', approvalRef: 'chat-004' })
  assert.equal(item.approval.caseHash, caseHash(item))

  item.steps.push({ n: 2, action: 'changed' })
  const gaps = coverageGaps(store, { module: 'M01', cwd: process.cwd() })
  assert.ok(gaps.gaps.some((gap) => gap.kind === 'APPROVAL_STALE'), JSON.stringify(gaps.gaps))
  assert.ok(gaps.gaps.some((gap) => gap.kind === 'CASE_WITHOUT_AUTOMATION'))
})

test('案例：已批准案例登记自动化脚本后为 AUTOMATED；改内容回 REVIEWED', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)
  const testpoint = approvedTestpoint(store, requirement)
  const item = fullCase(store, requirement, testpoint)
  updateCase(store, {
    caseId: item.id,
    patch: {
      preconditions: ['版本为 draft'],
      evidenceRequirements: ['screenshot'],
      businessReferences: ['STC_EXPOSURE_CLASSIFICATION'],
    },
  })
  reviewCase(store, { caseId: item.id })
  approveCase(store, { caseId: item.id, approvedBy: 'user', approvalRef: 'chat-005' })

  const cwd = tempWorkspace()
  const automated = automateCase(store, {
    caseId: item.id,
    automationScript: 'qa/tests/e2e/demo.spec.js',
    automationSelector: { type: 'tag', value: '@M01-TC-01' },
  }, { cwd })
  assert.equal(automated.status, 'AUTOMATED')
  assert.equal(automated.automationStatus, 'AUTOMATED')
  assert.equal(automated.automationScriptStatus, 'READY')
  assert.equal(automated.automation, 'qa/tests/e2e/demo.spec.js')

  const changed = updateCase(store, {
    caseId: item.id,
    patch: { title: '保存链路（修订）' },
    note: '内容变化',
  })
  assert.equal(changed.status, 'REVIEWED')
  assert.equal(changed.approval, null)

  const report = caseReport(store, { module: 'M01', cwd })
  assert.match(report, /M01-TC-01/)
  assert.match(report, /覆盖缺口/)
})

test('自动化：脚本不存在时拒绝登记', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)
  const testpoint = approvedTestpoint(store, requirement)
  const item = fullCase(store, requirement, testpoint)
  updateCase(store, {
    caseId: item.id,
    patch: {
      preconditions: ['版本为 draft'],
      evidenceRequirements: ['screenshot'],
      businessReferences: ['STC_EXPOSURE_CLASSIFICATION'],
    },
  })
  reviewCase(store, { caseId: item.id })
  approveCase(store, { caseId: item.id, approvedBy: 'user', approvalRef: 'chat-006' })
  assert.throws(
    () => automateCase(store, { caseId: item.id, automationScript: 'qa/tests/e2e/missing.spec.js' }, { cwd: tempWorkspace() }),
    /不存在/,
  )
})


test('需求：更新已批准需求会回到 PROPOSED 并留新版本', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)
  const updated = updateRequirement(store, {
    requirementId: requirement.id,
    patch: { title: '规则文档应可保存（修订）', priority: 'P1' },
    note: '业务口径调整',
    updatedBy: 'designer',
  })
  assert.equal(updated.title, '规则文档应可保存（修订）')
  assert.equal(updated.priority, 'P1')
  assert.equal(updated.status, 'PROPOSED')
  assert.equal(updated.version, 3)
  assert.equal(store.requirementVersions.length, 2)
  assert.match(updated.statusHistory[0].reason, /审批失效|内容变更/)
})

test('测试点：更新已批准测试点会回到 REVIEWED 并清审批', () => {
  const store = baseStore()
  const requirement = approvedRequirement(store)
  const testpoint = approvedTestpoint(store, requirement)
  const updated = updateTestpoint(store, {
    testpointId: testpoint.id,
    patch: { objective: '证明保存链路完整', dimension: 'D07' },
    note: '补充维度',
    updatedBy: 'designer',
  })
  assert.equal(updated.status, 'REVIEWED')
  assert.equal(updated.objective, '证明保存链路完整')
  assert.equal(updated.dimension, 'D07')
  assert.equal(updated.approval, null)
  assert.equal(updated.version, 2)
})

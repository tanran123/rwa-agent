import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { makeWorkbenchRoutes, registerWorkbenchRoutes, WORKBENCH_API_PREFIX } from '../src/workbench-api.mjs'

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rwa-qa-api-'))
  fs.mkdirSync(path.join(root, 'qa', 'manager', 'data'), { recursive: true })
  return root
}

function writeStore(root, data) {
  fs.writeFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), JSON.stringify(data, null, 2) + '\n')
}

function baseStore() {
  return {
    schemaVersion: 3,
    project: { id: 'RWA', name: 'test' },
    modules: [{ id: 'M01', name: '监管规则配置' }],
    requirements: [{ id: 'M01-BR-001', module: 'M01', title: '需求', status: 'APPROVED', version: 1, acceptanceCriteria: ['x'] }],
    requirementVersions: [],
    testpoints: [{ id: 'M01-TP-01', module: 'M01', title: '测试点', status: 'APPROVED', version: 1, requirementIds: ['M01-BR-001'] }],
    cases: [{
      id: 'M01-TC-01', module: 'M01', title: 'old', status: 'PROPOSED', version: 1,
      requirementIds: ['M01-BR-001'], testpointIds: ['M01-TP-01'],
    }],
    caseVersions: [], testpointVersions: [], approvals: [], confirmations: [], operations: [], proposals: [],
    runs: [], changes: [], counters: {},
  }
}

function callRoute(url, { method = 'GET', remote = '127.0.0.1', headers = {}, body, ctx = {}, options = {} } = {}) {
  const route = makeWorkbenchRoutes(ctx, options)[0]
  const req = new EventEmitter()
  Object.assign(req, {
    method,
    url,
    headers: { 'sec-fetch-site': 'same-origin', ...(body === undefined ? {} : { 'content-type': 'application/json', 'x-rwa-qa-write': '1' }), ...headers },
    socket: { remoteAddress: remote },
  })
  if (body !== undefined) {
    process.nextTick(() => {
      req.emit('data', Buffer.from(JSON.stringify(body)))
      req.emit('end')
    })
  }
  return new Promise((resolve, reject) => {
    const res = {
      status: 0,
      body: '',
      headers: {},
      writeHead(status, responseHeaders) {
        this.status = status
        this.headers = responseHeaders || {}
      },
      end(payload) {
        this.body = String(payload || '')
        try {
          resolve({ status: this.status, headers: this.headers, body: JSON.parse(this.body) })
        } catch (error) {
          reject(error)
        }
      },
    }
    Promise.resolve(route.handler(req, res)).catch(reject)
  })
}

test('workbench API：snapshot 返回模块和计数', async () => {
  const result = await callRoute(WORKBENCH_API_PREFIX + '/snapshot')
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(result.body.data.readOnly, true)
  assert.equal(Array.isArray(result.body.data.modules), true)
  assert.equal(result.body.data.modules.length, 10)
  assert.equal(result.body.data.counts.modules, 10)
})

test('workbench API：M01 列表与实体详情只读可用', async () => {
  const list = await callRoute(WORKBENCH_API_PREFIX + '/testpoints?module=M01')
  assert.equal(list.status, 200)
  assert.equal(list.body.ok, true)
  assert.ok(list.body.data.items.length >= 18)

  const detail = await callRoute(WORKBENCH_API_PREFIX + '/entity?type=case&id=M01-TC-01')
  assert.equal(detail.status, 200)
  assert.equal(detail.body.ok, true)
  assert.equal(detail.body.data.entity.id, 'M01-TC-01')
  assert.ok(Array.isArray(detail.body.data.approvals))
})

test('workbench API：非本机请求被拒绝', async () => {
  const result = await callRoute(WORKBENCH_API_PREFIX + '/snapshot', { remote: '10.0.0.8' })
  assert.equal(result.status, 403)
  assert.equal(result.body.ok, false)
})


test('workbench API：通过 scoped inject 挂到 webServer', () => {
  const routes = []
  const ctx = {
    inject(names, callback) {
      assert.deepEqual(names, ['webServer'])
      return callback({
        webServer: {
          register(route) {
            routes.push(route)
            return () => {}
          },
        },
      })
    },
  }
  const dispose = registerWorkbenchRoutes(ctx)
  assert.equal(routes.length, 1)
  assert.equal(routes[0].path, WORKBENCH_API_PREFIX)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(typeof routes[0].handler, 'function')
  assert.equal(typeof dispose, 'function')
})


test('workbench API：治理诊断返回全量工作量与任务', async () => {
  const result = await callRoute(WORKBENCH_API_PREFIX + '/governance?module=M01')
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  const data = result.body.data
  assert.ok(data.summary.tasks > 0)
  assert.ok(data.summary.byRootCause.CONTENT_INCOMPLETE > 0)
  assert.equal(data.fullWorkload.cases, 17)
  assert.equal(data.fullWorkload.testpoints, 18)
  assert.ok(data.fullWorkload.casesMissingFields > 0)
  assert.ok(Array.isArray(data.tasks))
  assert.ok(Array.isArray(data.gaps))
})

test('workbench API：M01 清单按组返回', async () => {
  const result = await callRoute(WORKBENCH_API_PREFIX + '/m01-checklist')
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  const data = result.body.data
  assert.equal(data.module, 'M01')
  assert.equal(Array.isArray(data.groups), true)
  assert.equal(data.groups.length, 8)
  assert.ok(data.totals.tasks > 0)
  const links = data.groups.find((group) => group.id === 'links')
  assert.equal(links.total, 14)
})

test('workbench API：列表支持搜索与分页', async () => {
  const result = await callRoute(WORKBENCH_API_PREFIX + '/cases?module=M01&q=' + encodeURIComponent('四视图') + '&limit=10&offset=0')
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.equal(result.body.data.total, 1)
  assert.equal(result.body.data.items[0].id, 'M01-TC-01')
})

test('workbench API：实体详情返回缺失字段与确认状态', async () => {
  const result = await callRoute(WORKBENCH_API_PREFIX + '/entity?type=case&id=M01-TC-01')
  assert.equal(result.status, 200)
  assert.equal(result.body.ok, true)
  assert.ok(result.body.data.missingFields.length > 0)
  assert.equal(result.body.data.confirmed, false)
})


test('workbench API：PATCH 使用 expectedVersion 并写审计', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/cases/M01-TC-01', {
    method: 'PATCH', ctx,
    body: { patch: { title: 'after' }, expectedVersion: 1, note: 'test' },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.data.case.title, 'after')
  const store = JSON.parse(fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8'))
  assert.equal(store.cases[0].title, 'after')
  assert.equal(store.operations.length, 1)
  assert.equal(store.operations[0].source, 'workbench')
})

test('workbench API：旧 expectedVersion 返回 409', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/cases/M01-TC-01', {
    method: 'PATCH', ctx,
    body: { patch: { title: 'after' }, expectedVersion: 2 },
  })
  assert.equal(result.status, 409)
  assert.equal(result.body.error.code, 'QA_VERSION_CONFLICT')
})

test('workbench API：应用 proposal 只产生 REVIEWED，不产生 APPROVED', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.cases[0].status = 'REVIEWED'
  data.proposals.push({
    proposalId: 'PROP-1', targetType: 'case', targetId: 'M01-TC-01', baseVersion: 1,
    before: { title: 'old' }, after: { title: 'after' }, patch: { title: 'after' },
    rationale: 'test', confidence: 'INFERRED', status: 'PROPOSED', createdAt: '2026-12-03',
  })
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/proposals/PROP-1/apply', {
    method: 'POST', ctx, body: { note: 'apply' },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.data.entity.status, 'REVIEWED')
  assert.notEqual(result.body.data.entity.status, 'APPROVED')
  assert.equal(result.body.data.proposal.status, 'APPLIED')
})

test('workbench API：没有 APPROVED 写接口', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/cases/M01-TC-01/approve', {
    method: 'POST', ctx, body: {},
  })
  assert.equal(result.status, 404)
})

function completeCase(overrides = {}) {
  return {
    id: 'M01-TC-01', module: 'M01', title: 'complete', status: 'REVIEWED', version: 1,
    objective: 'obj', priority: 'P0', riskLevel: 'HIGH',
    testpointIds: ['M01-TP-01'], requirementIds: ['M01-BR-001'],
    preconditions: ['pre'], testData: [{ a: 1 }], steps: [{ n: 1, action: 'a', expected: 'b' }],
    expectedResults: ['expected'], assertions: [{ type: 'equals', value: 1 }], testLayers: ['UI'],
    evidenceRequirements: ['screenshot'], businessReferences: ['rule'],
    ...overrides,
  }
}

test('workbench API：确认令牌把 REVIEWED 写成 APPROVED 并留确认账本', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.cases[0] = completeCase()
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const issued = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/issue', {
    method: 'POST', ctx, body: { targetType: 'case', targetId: 'M01-TC-01', version: 1 },
  })
  assert.equal(issued.status, 200)
  assert.equal(issued.body.data.confirmation.targetType, 'case')
  const token = issued.body.data.confirmation.token
  const confirmed = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/confirm', {
    method: 'POST', ctx, body: { token, note: '同意' },
  })
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.body.data.entity.status, 'APPROVED')
  assert.equal(confirmed.body.data.confirmation.confirmedBy, 'user')
  const store = JSON.parse(fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8'))
  assert.equal(store.confirmations.length, 1)
  assert.equal(store.operations.length, 1)
})

test('workbench API：确认令牌不能复用', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.cases[0] = completeCase()
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const issued = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/issue', {
    method: 'POST', ctx, body: { targetType: 'case', targetId: 'M01-TC-01', version: 1 },
  })
  const token = issued.body.data.confirmation.token
  await callRoute(WORKBENCH_API_PREFIX + '/confirmations/confirm', { method: 'POST', ctx, body: { token } })
  const again = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/confirm', { method: 'POST', ctx, body: { token } })
  assert.equal(again.status, 409)
  assert.equal(again.body.error.code, 'QA_CONFIRMATION_USED')
})

test('workbench API：确认前内容变化会使令牌失效', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.cases[0] = completeCase()
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const issued = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/issue', {
    method: 'POST', ctx, body: { targetType: 'case', targetId: 'M01-TC-01', version: 1 },
  })
  const token = issued.body.data.confirmation.token
  await callRoute(WORKBENCH_API_PREFIX + '/cases/M01-TC-01', {
    method: 'PATCH', ctx, body: { patch: { title: 'changed' }, expectedVersion: 1 },
  })
  const confirmed = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/confirm', { method: 'POST', ctx, body: { token } })
  assert.equal(confirmed.status, 409)
  assert.equal(confirmed.body.error.code, 'QA_CONFIRMATION_STALE')
})

test('workbench API：AI Ops 返回任务/门禁/候选基线', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.events = [{ eventId: 'EVT-1', type: 'SCHEDULED_SCAN', status: 'NEW', createdAt: '2026-12-04T00:00:00.000Z' }]
  data.agentTasks = [{ taskId: 'TASK-1', agentType: 'asset-governance', status: 'REVIEW', eventId: 'EVT-1', createdAt: '2026-12-04T00:00:00.000Z' }]
  data.agentRuns = [{ runId: 'RUN-1', taskId: 'TASK-1', status: 'COMPLETED', startedAt: '2026-12-04T00:00:00.000Z' }]
  data.qualityGates = [{
    gateId: 'GATE-1', targetType: 'case', targetId: 'M01-TC-01', module: 'M01',
    decision: 'CANDIDATE', summary: { mandatoryFailed: 0 }, checks: [], createdAt: '2026-12-04T00:00:00.000Z',
  }, {
    gateId: 'GATE-2', targetType: 'testpoint', targetId: 'M01-TP-01', module: 'M01',
    decision: 'REVIEW', summary: { mandatoryFailed: 1 }, checks: [{ id: 'completeness', status: 'FAIL' }], createdAt: '2026-12-04T00:00:00.000Z',
  }]
  data.baselines = [{ baselineId: 'BASE-1', module: 'M01', status: 'CANDIDATE', createdAt: '2026-12-04T00:00:00.000Z' }]
  data.baselineItems = [{ baselineId: 'BASE-1', targetType: 'case', targetId: 'M01-TC-01', version: 1 }]
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/ops', { ctx })
  assert.equal(result.status, 200)
  assert.equal(result.body.data.summary.tasks, 1)
  assert.equal(result.body.data.summary.candidateGates, 1)
  assert.equal(result.body.data.summary.reviewGates, 1)
  assert.equal(result.body.data.latestBaseline.baselineId, 'BASE-1')
  assert.equal(result.body.data.baselineItems.length, 1)
})

test('workbench API：治理任务列表与转人工', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.qualityGates = [{
    gateId: 'G-1', targetType: 'case', targetId: 'M01-TC-01', module: 'M01',
    decision: 'REVIEW', summary: { mandatoryFailed: 1 },
    checks: [{ id: 'completeness', status: 'FAIL' }], createdAt: '2026-12-04T00:00:00.000Z',
  }]
  data.governanceTasks = [{
    taskId: 'GOV-1', module: 'M01', targetType: 'case', targetId: 'M01-TC-01',
    title: 'complete', reason: '未通过：completeness', failedChecks: ['completeness'],
    suggestedAction: 'COMPLETE_FIELDS', priority: 'P1', status: 'OPEN', owner: 'agent',
    sourceGateId: 'G-1', lastGateId: 'G-1', version: 1,
    createdAt: '2026-12-04T00:00:00.000Z', updatedAt: '2026-12-04T00:00:00.000Z',
  }]
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const list = await callRoute(WORKBENCH_API_PREFIX + '/governance-tasks?module=M01', { ctx })
  assert.equal(list.status, 200)
  assert.equal(list.body.data.items.length, 1)
  const transfer = await callRoute(WORKBENCH_API_PREFIX + '/governance-tasks/GOV-1/transfer', {
    method: 'POST', ctx, body: { expectedVersion: 1, note: '转人工' },
  })
  assert.equal(transfer.status, 200)
  assert.equal(transfer.body.data.task.status, 'TRANSFERRED')
})

test('workbench API：从通过门禁的资产生成 Candidate Baseline', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.qualityGates = [
    { gateId: 'G-C', targetType: 'case', targetId: 'M01-TC-01', module: 'M01', decision: 'CANDIDATE', summary: { mandatoryFailed: 0 }, checks: [], createdAt: '2026-12-04T00:00:00.000Z' },
  ]
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/baselines/candidate', {
    method: 'POST', ctx, body: { module: 'M01', label: 'test baseline' },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.data.baseline.status, 'CANDIDATE')
  assert.equal(result.body.data.baseline.confirmationId, '')
  assert.ok(result.body.data.items.some((item) => item.targetId === 'M01-TC-01'))
})

test('workbench API：Candidate Baseline 经本人令牌升为 Approved Baseline', async () => {
  const { createCandidateBaseline } = await import('../src/services/governance/baseline-service.mjs')
  const root = tempRoot()
  const data = baseStore()
  data.qualityGates = [{ gateId: 'G-C', targetType: 'case', targetId: 'M01-TC-01', module: 'M01', decision: 'CANDIDATE', summary: { mandatoryFailed: 0 }, checks: [], createdAt: '2026-12-04T00:00:00.000Z' }]
  const { baseline } = createCandidateBaseline(data, { module: 'M01', label: 'approve me' })
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const issued = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/issue', {
    method: 'POST', ctx, body: { targetType: 'baseline', targetId: baseline.baselineId, version: baseline.version },
  })
  assert.equal(issued.status, 200)
  const token = issued.body.data.confirmation.token
  const confirmed = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/confirm', {
    method: 'POST', ctx, body: { token, note: '批准' },
  })
  assert.equal(confirmed.status, 200)
  assert.equal(confirmed.body.data.entity.status, 'APPROVED_BASELINE')
  assert.equal(confirmed.body.data.entity.immutable, true)
  assert.equal(confirmed.body.data.entity.approvedBy, 'user')
  assert.ok(confirmed.body.data.entity.confirmationId)
  const store = JSON.parse(fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8'))
  assert.equal(store.baselines.some((b) => b.status === 'APPROVED_BASELINE'), true)
  assert.ok(store.auditEvents.some((e) => e.action === 'approve_baseline'))
})

test('workbench API：资产变化后旧候选基线不能批准', async () => {
  const { createCandidateBaseline } = await import('../src/services/governance/baseline-service.mjs')
  const root = tempRoot()
  const data = baseStore()
  data.qualityGates = [{ gateId: 'G-C', targetType: 'case', targetId: 'M01-TC-01', module: 'M01', decision: 'CANDIDATE', summary: { mandatoryFailed: 0 }, checks: [], createdAt: '2026-12-04T00:00:00.000Z' }]
  const { baseline } = createCandidateBaseline(data, { module: 'M01', label: 'stale' })
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const issued = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/issue', {
    method: 'POST', ctx, body: { targetType: 'baseline', targetId: baseline.baselineId, version: baseline.version },
  })
  const token = issued.body.data.confirmation.token
  await callRoute(WORKBENCH_API_PREFIX + '/cases/M01-TC-01', {
    method: 'PATCH', ctx, body: { patch: { title: 'changed' }, expectedVersion: 1 },
  })
  const confirmed = await callRoute(WORKBENCH_API_PREFIX + '/confirmations/confirm', { method: 'POST', ctx, body: { token } })
  assert.equal(confirmed.status, 409)
  assert.equal(confirmed.body.error.code, 'QA_BASELINE_STALE')
})

test('workbench API：V2 质量/版本/执行/变更/助手接口可用', async () => {
  const root = tempRoot()
  const data = baseStore()
  data.baselines = [
    { baselineId: 'BASE-C', module: 'M01', label: 'candidate', status: 'CANDIDATE', version: 1, snapshotHash: 's1', createdAt: '2026-12-04T00:00:00.000Z' },
    { baselineId: 'BASE-A', module: 'M01', label: 'approved', status: 'APPROVED_BASELINE', version: 1, snapshotHash: 's1', approvedBy: 'user', approvedAt: '2026-12-04T00:00:00.000Z', immutable: true },
  ]
  data.baselineItems = [{ baselineId: 'BASE-C', targetType: 'case', targetId: 'M01-TC-01', version: 1, hash: 'h', gateId: 'G', module: 'M01' }]
  data.qualityGates = [{ gateId: 'G', targetType: 'case', targetId: 'M01-TC-01', module: 'M01', decision: 'REVIEW', summary: { mandatoryFailed: 1 }, checks: [{ id: 'completeness', status: 'FAIL' }], createdAt: '2026-12-04T00:00:00.000Z' }]
  data.runs = [{ runId: 'RUN-1', caseId: 'M01-TC-02', status: 'PASS', baselineId: 'BASE-A', recordedAt: '2026-12-04T00:00:00.000Z', evidence: 'qa/reports/runs/RUN-1' }]
  data.changes = [{ changeId: 'CHG-1', source: 'git', commit: 'abc', impactedModules: ['M01'], impactedTestpoints: ['M01-TP-02'], at: '2026-12-04T00:00:00.000Z' }]
  writeStore(root, data)
  const ctx = { workingDirectory: { defaultDirectory: root } }

  const quality = await callRoute(WORKBENCH_API_PREFIX + '/quality', { ctx })
  assert.equal(quality.status, 200)
  assert.equal(quality.body.data.candidate, 0)
  assert.equal(quality.body.data.review, 1)
  assert.equal(quality.body.data.baselines.length, 2)

  const baselines = await callRoute(WORKBENCH_API_PREFIX + '/baselines', { ctx })
  assert.equal(baselines.body.data.items.length, 2)

  const executions = await callRoute(WORKBENCH_API_PREFIX + '/executions', { ctx })
  assert.equal(executions.body.data.items[0].formal, true)

  const changes = await callRoute(WORKBENCH_API_PREFIX + '/changes', { ctx })
  assert.equal(changes.body.data.items[0].changeId, 'CHG-1')

  const created = await callRoute(WORKBENCH_API_PREFIX + '/assistant/test-requests', {
    method: 'POST', ctx, body: { prompt: '测试资本充足率计算界面' },
  })
  assert.equal(created.status, 200)
  assert.equal(created.body.data.request.module, 'M05')
  assert.equal(created.body.data.request.status, 'PLAN_READY')
})

test('workbench API：执行接口在缺少执行器时明确失败', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/executions/run', {
    method: 'POST', ctx, body: { caseId: 'M01-TC-02' },
  })
  assert.equal(result.status, 400)
  assert.equal(result.body.error.code, 'QA_EXECUTION_RUNNER_MISSING')
})

test('workbench API：AI 测试任务生成计划并挂载 AI 说明', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const result = await callRoute(WORKBENCH_API_PREFIX + '/ai/test-tasks', {
    method: 'POST',
    ctx,
    options: { ai: async () => ({ text: 'AI 测试说明', provider: 'test', model: 'test' }) },
    body: { module: 'M01', mode: 'FORMAL_BATCH', prompt: '测试 M01' },
  })
  assert.equal(result.status, 200)
  assert.equal(result.body.data.batch.ai.status, 'READY')
  assert.equal(result.body.data.batch.ai.summary, 'AI 测试说明')
  assert.equal(result.body.data.batch.taskType, 'AI_MODULE')
})

test('workbench API：需求详细字段可直接保存，AI 建议只返回不落库', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const ctx = { workingDirectory: { defaultDirectory: root } }
  const saved = await callRoute(WORKBENCH_API_PREFIX + '/scope/requirement/M01-BR-001', {
    method: 'PATCH', ctx,
    body: { patch: { businessPurpose: '验证监管规则配置', users: ['规则管理员'] }, expectedVersion: 1 },
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.data.entity.businessPurpose, '验证监管规则配置')

  const refined = await callRoute(WORKBENCH_API_PREFIX + '/ai/refine', {
    method: 'POST', ctx,
    options: { ai: async () => ({ text: '{"summary":"展开检查点","patch":{"purpose":"验证规则保存","steps":[{"action":"打开页面","expected":"页面显示"}]},"questions":[]}', provider: 'test', model: 'test' }) },
    body: { targetType: 'testpoint', targetId: 'M01-TP-01', instruction: '展开' },
  })
  assert.equal(refined.status, 200)
  assert.equal(refined.body.data.suggestion.summary, '展开检查点')
  assert.equal(refined.body.data.suggestion.patch.purpose, '验证规则保存')
})

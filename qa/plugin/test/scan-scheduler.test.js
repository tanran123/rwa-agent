import assert from 'node:assert/strict'
import test from 'node:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { EventEmitter } from 'node:events'
import { makeWorkbenchRoutes, WORKBENCH_API_PREFIX } from '../src/workbench-api.mjs'
import {
  DEFAULT_SCAN_INTERVAL_MS,
  MIN_SCAN_INTERVAL_MS,
  bucketOf,
  executeScheduledScan,
  readScanConfig,
  scanScheduleState,
} from '../src/services/workflow/scan-scheduler.mjs'

const BASE = Date.UTC(2026, 11, 4, 4, 0, 0)

function tempRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rwa-qa-scan-'))
  fs.mkdirSync(path.join(root, 'qa', 'manager', 'data'), { recursive: true })
  return root
}

function baseStore() {
  return {
    schemaVersion: 4,
    modules: [{ id: 'M01', name: '监管规则配置' }],
    requirements: [{ id: 'M01-BR-001', module: 'M01', title: '需求', status: 'APPROVED', version: 1 }],
    testpoints: [{
      id: 'M01-TP-02', module: 'M01', title: '测试点', status: 'APPROVED', version: 2,
      objective: 'obj', scenario: 'scenario', dimension: 'D03', riskLevel: 'HIGH',
      sourceEvidence: ['qa/test-cases/module-01.md#TP-02'], expectedCoverage: 'coverage',
      requirementIds: ['M01-BR-001'],
    }],
    cases: [{
      id: 'M01-TC-02', module: 'M01', title: '完整案例', status: 'AUTOMATED', version: 3,
      objective: 'obj', priority: 'P0', riskLevel: 'HIGH',
      requirementIds: ['M01-BR-001'], testpointIds: ['M01-TP-02'],
      preconditions: ['pre'], testData: [{ a: 1 }],
      steps: [{ n: 1, action: 'a', expected: 'b' }], expectedResults: ['x'],
      assertions: [{ type: 'text' }], testLayers: ['UI'], evidenceRequirements: ['截图'],
      businessReferences: ['qa/test-cases/module-01.md#TP-02'],
      automation: 'qa/tests/e2e/module01-exposure.spec.js',
    }],
    caseVersions: [], testpointVersions: [], approvals: [], confirmations: [], operations: [],
    proposals: [], events: [], agentTasks: [], agentRuns: [], qualityGates: [],
    baselines: [], baselineItems: [], auditEvents: [], autonomyPolicies: [], runs: [], changes: [],
    counters: {},
  }
}

function writeStore(root, data) {
  fs.writeFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), JSON.stringify(data, null, 2) + '\n')
}

function readStore(root) {
  return JSON.parse(fs.readFileSync(path.join(root, 'qa', 'manager', 'data', 'store.json'), 'utf8'))
}

function callGet(url, ctx) {
  const route = makeWorkbenchRoutes(ctx, { scheduler: ctx.scheduler })[0]
  const req = new EventEmitter()
  Object.assign(req, {
    method: 'GET',
    url,
    headers: { 'sec-fetch-site': 'same-origin' },
    socket: { remoteAddress: '127.0.0.1' },
  })
  return new Promise((resolve, reject) => {
    const res = {
      status: 0,
      body: '',
      writeHead(status, headers) { this.status = status; this.headers = headers || {} },
      end(payload) {
        this.body = String(payload || '')
        try {
          resolve({ status: this.status, body: JSON.parse(this.body) })
        } catch (error) {
          reject(error)
        }
      },
    }
    Promise.resolve(route.handler(req, res)).catch(reject)
  })
}

test('scan config：默认值、模块归一化与最小值保护', () => {
  const defaults = readScanConfig({})
  assert.equal(defaults.enabled, true)
  assert.deepEqual(defaults.modules, ['M01'])
  assert.equal(defaults.intervalMs, DEFAULT_SCAN_INTERVAL_MS)
  assert.equal(defaults.runOnStart, true)

  const custom = readScanConfig({
    RWA_QA_SCAN_MODULES: 'm01, M02, X1',
    RWA_QA_SCAN_INTERVAL_MS: '10',
    RWA_QA_SCAN_TICK_MS: '1',
    RWA_QA_SCAN_ENABLED: '0',
    RWA_QA_SCAN_ON_START: '0',
  })
  assert.deepEqual(custom.modules, ['M01', 'M02'])
  assert.equal(custom.intervalMs, MIN_SCAN_INTERVAL_MS)
  assert.equal(custom.tickMs, 15000)
  assert.equal(custom.enabled, false)
  assert.equal(custom.runOnStart, false)
})

test('scan schedule：首次待执行，扫描后同一时间桶不再待执行', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const config = { enabled: true, modules: ['M01'], intervalMs: 3600000, tickMs: 60000, maxCases: 50 }

  const before = scanScheduleState(readStore(root), config, BASE)
  assert.equal(before.modules[0].due, true)
  assert.equal(before.modules[0].lastRunAt, '')
  assert.equal(before.modules[0].nextRunAt, new Date(bucketOf(BASE, 3600000) * 3600000).toISOString())

  const result = await executeScheduledScan(root, { module: 'M01', intervalMs: 3600000, at: BASE })
  assert.equal(result.skipped, false)
  assert.equal(result.ok, true)
  assert.equal(result.report.counts.cases, 1)
  assert.equal(result.report.counts.testpoints, 1)

  const store = readStore(root)
  const after = scanScheduleState(store, config, BASE)
  assert.equal(after.modules[0].due, false)
  assert.equal(after.modules[0].lastStatus, 'DONE')
  assert.equal(after.modules[0].lastTaskStatus, 'COMPLETED')
  assert.equal(after.modules[0].nextRunAt, new Date((bucketOf(BASE, 3600000) + 1) * 3600000).toISOString())
})

test('scheduled scan：同一时间桶幂等，下一时间桶重新扫描，资产内容不变', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  const beforeCases = JSON.stringify(readStore(root).cases)

  const first = await executeScheduledScan(root, { module: 'M01', intervalMs: 3600000, at: BASE })
  assert.equal(first.skipped, false)
  const second = await executeScheduledScan(root, { module: 'M01', intervalMs: 3600000, at: BASE + 60_000 })
  assert.equal(second.skipped, true)

  let store = readStore(root)
  assert.equal(store.events.length, 1)
  assert.equal(store.agentTasks.length, 1)
  assert.equal(store.agentRuns.length, 1)
  assert.equal(store.qualityGates.length, 2)
  assert.equal(store.events[0].status, 'DONE')
  assert.equal(JSON.stringify(store.cases), beforeCases)

  const third = await executeScheduledScan(root, { module: 'M01', intervalMs: 3600000, at: BASE + 3600000 })
  assert.equal(third.skipped, false)
  store = readStore(root)
  assert.equal(store.events.length, 2)
  assert.equal(store.agentTasks.length, 2)
  assert.equal(store.qualityGates.length, 4)
})

test('workbench API：/schedules 与 /ops 返回定时扫描状态', async () => {
  const root = tempRoot()
  writeStore(root, baseStore())
  await executeScheduledScan(root, { module: 'M01', intervalMs: 3600000, at: BASE })
  const scheduler = {
    config: { enabled: true, modules: ['M01'], intervalMs: 3600000, tickMs: 60000, maxCases: 50 },
    snapshot: () => ({ started: true, running: false, lastTickAt: '2026-12-04T04:00:00.000Z', lastError: '', results: [] }),
  }
  const ctx = { workingDirectory: { defaultDirectory: root }, scheduler }

  const schedules = await callGet(WORKBENCH_API_PREFIX + '/schedules', ctx)
  assert.equal(schedules.status, 200)
  assert.equal(schedules.body.data.enabled, true)
  assert.equal(schedules.body.data.runtime.started, true)
  assert.equal(schedules.body.data.modules[0].module, 'M01')

  const ops = await callGet(WORKBENCH_API_PREFIX + '/ops', ctx)
  assert.equal(ops.status, 200)
  assert.equal(ops.body.data.schedules.enabled, true)
  assert.equal(ops.body.data.schedules.modules.length, 1)
})

#!/usr/bin/env node
/** 只读查询权威 store（RWA_QA_STORE 优先）。 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
const storeFile = process.env.RWA_QA_STORE
  ? path.resolve(process.env.RWA_QA_STORE)
  : path.join(repoRoot, 'qa', 'manager', 'data', 'store.json')

let store
try {
  store = JSON.parse(fs.readFileSync(storeFile, 'utf8'))
} catch (error) {
  console.error('无法读取 store：' + storeFile + '（' + error.message + '）')
  process.exit(2)
}

const argv = process.argv.slice(2)
const command = argv[0] || 'summary'
const moduleArg = (() => {
  const index = argv.indexOf('--module')
  return index >= 0 ? argv[index + 1] : ''
})()

const moduleOf = (item) => item.module || ''
const inModule = (item) => !moduleArg || moduleOf(item) === moduleArg

if (command === 'summary') {
  const cases = (store.cases || []).filter(inModule)
  const testpoints = (store.testpoints || []).filter(inModule)
  const baselines = (store.baselines || []).filter((item) => !moduleArg || item.module === moduleArg)
  const output = {
    store: storeFile,
    schemaVersion: store.schemaVersion,
    module: moduleArg || '(all)',
    counts: {
      requirements: (store.requirements || []).filter(inModule).length,
      testpoints: testpoints.length,
      cases: cases.length,
      runs: (store.runs || []).filter((item) => !moduleArg || item.module === moduleArg).length,
      baselines: baselines.length,
    },
    casesByStatus: cases.reduce((acc, item) => {
      acc[item.status] = (acc[item.status] || 0) + 1
      return acc
    }, {}),
    automatedCases: cases.filter((item) => item.automation).map((item) => item.id),
    approvedBaselines: baselines
      .filter((item) => item.status === 'APPROVED_BASELINE')
      .map((item) => ({ baselineId: item.baselineId, module: item.module, approvedAt: item.approvedAt })),
  }
  console.log(JSON.stringify(output, null, 2))
  process.exit(0)
}

if (command === 'cases') {
  const rows = (store.cases || []).filter(inModule).map((item) => ({
    id: item.id,
    module: item.module,
    title: item.title,
    status: item.status,
    riskLevel: item.riskLevel || '',
    automation: item.automation || '',
    version: item.caseVersion || item.version || 1,
    testpointIds: item.testpointIds || [],
  }))
  console.log(JSON.stringify({ items: rows }, null, 2))
  process.exit(0)
}

if (command === 'testpoints') {
  const rows = (store.testpoints || []).filter(inModule).map((item) => ({
    id: item.id,
    module: item.module,
    title: item.title,
    status: item.status,
    dimension: item.dimension || '',
    caseIds: (store.cases || []).filter((c) => (c.testpointIds || []).includes(item.id)).map((c) => c.id),
  }))
  console.log(JSON.stringify({ items: rows }, null, 2))
  process.exit(0)
}

if (command === 'baseline') {
  const id = argv[1]
  const baseline = (store.baselines || []).find((item) => item.baselineId === id)
  if (!baseline) {
    console.error('基线不存在：' + id)
    process.exit(2)
  }
  const items = (store.baselineItems || []).filter((item) => item.baselineId === id)
  console.log(JSON.stringify({ baseline, items }, null, 2))
  process.exit(0)
}

console.error('用法：store-query.mjs <summary|cases|testpoints|baseline> [--module M01] [baselineId]')
process.exit(2)

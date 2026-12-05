import { execFileSync } from 'node:child_process'
import { createProposal } from './proposals.mjs'

const M01_PATHS = [
  /^client\/src\/view\/config\/ExposureOverviewPage\.vue$/,
  /^client\/src\/components\/ExposureOverview\.vue$/,
  /^client\/src\/utils\/exposureModel\.js$/,
  /^client\/src\/utils\/exposureLanes\.js$/,
  /^server\/src\/ruleDocs\.js$/,
  /^server\/src\/ruleGovernance\.js$/,
]

function gitShow(cwd, commit, file) {
  return execFileSync('git', ['show', '--format=', '--unified=0', commit, '--', file], {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function changedFunctions(diff) {
  const names = new Set()
  for (const line of String(diff).split('\n')) {
    if (!line.startsWith('+') && !line.startsWith('-')) continue
    const value = line.slice(1)
    const fn = value.match(/(?:async\s+)?function\s+([A-Za-z_$][\w$]*)/)
    if (fn) names.add(fn[1])
    const arrow = value.match(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?\(/)
    if (arrow) names.add(arrow[1])
  }
  return [...names]
}

export function analyzeM01Change({ cwd, commit, file }) {
  if (!M01_PATHS.some((pattern) => pattern.test(file))) {
    throw new Error('不是 M01 代码路径：' + file)
  }
  const diff = gitShow(cwd, commit, file)
  if (!diff.trim()) throw new Error('该提交没有修改此文件：' + commit + ' ' + file)
  const functions = changedFunctions(diff)
  const affected = {
    modules: ['M01'],
    testpoints: ['M01-TP-02', 'M01-TP-03', 'M01-TP-19'],
    cases: ['M01-TC-02', 'M01-TC-03'],
  }
  return {
    changeId: 'CHG-M01-' + String(commit).slice(0, 8) + '-' + Date.now().toString(36),
    source: 'git',
    commit,
    file,
    functions,
    diff,
    diffLines: diff.split('\n').filter((line) => line.startsWith('+') || line.startsWith('-')).length,
    impactedModules: affected.modules,
    impactedTestpoints: affected.testpoints,
    impactedCases: affected.cases,
    confidence: 'INFERRED',
    rationale: '提交 ' + commit + ' 修改 ' + file + '（' + (functions.join(', ') || '未识别函数') + '），影响版本上下文/非法版本降级；建议补充 TC-03 对地区与版本冲突的断言。',
    at: new Date().toISOString(),
  }
}

/**
 * Create one proposal for the M01 vertical slice. It does not modify TC-03.
 */
export function createM01ChangeProposal(store, analysis) {
  const patch = {
    title: '非法版本/辖区与版本-地区冲突的降级',
    objective: '验证非法版本、非法辖区、地区与版本冲突三种情况都不白屏，且提示可区分',
    priority: 'P1',
    riskLevel: 'MEDIUM',
    testpointIds: ['M01-TP-03'],
    requirementIds: ['M01-BR-001'],
    preconditions: ['香港辖区有可用版本', '准备不存在版本 NOT-EXIST-1.0', '准备非法辖区 XX'],
    testData: [
      { jurisdiction: 'HK', version: 'NOT-EXIST-1.0' },
      { jurisdiction: 'XX', version: 'HK-SA-2026.1' },
      { jurisdiction: 'MO', version: 'HK-SA-2026.1' },
    ],
    steps: [
      { n: 1, action: '打开 version=NOT-EXIST-1.0', expected: 'warn 提示不存在并切回当前版本，无 danger' },
      { n: 2, action: '打开 jurisdiction=XX', expected: 'danger 提示辖区不存在，版本选择器隐藏' },
      { n: 3, action: '打开 jurisdiction=MO&version=HK-SA-2026.1', expected: '提示版本/地区冲突；具体口径待业务确认' },
    ],
    expectedResults: [
      '非法版本：不白屏，warn 提示并回退当前版本',
      '非法辖区：danger 提示，版本上下文隐藏',
      '地区与版本冲突：有明确提示，不能静默显示另一版本',
    ],
    assertions: [
      { layer: 'UI', type: 'text', target: '.notice.warn', expected: '不存在，已切换到' },
      { layer: 'UI', type: 'text', target: '.notice.danger', expected: '不存在' },
      { layer: 'UI', type: 'url', pattern: 'version=' },
    ],
    testLayers: ['UI', 'API'],
    evidenceRequirements: ['三种场景截图', '地址栏 URL', 'GET /exposure-overview 请求/响应'],
    businessReferences: ['qa/test-cases/module-01-exposure-test-points-v2.md#M01-TP-03', 'commit ' + analysis.commit],
  }
  const proposal = createProposal(store, {
    targetType: 'case',
    targetId: 'M01-TC-03',
    baseVersion: 1,
    patch,
    rationale: analysis.rationale,
    confidence: 'INFERRED',
    source: 'change-impact',
    createdBy: 'agent',
  })
  if (!Array.isArray(store.changes)) store.changes = []
  store.changes.push({
    ...analysis,
    proposalIds: [proposal.proposalId],
  })
  return { change: store.changes[store.changes.length - 1], proposal }
}

export function scanM01Changes(cwd, store, { commit = '', file = '' } = {}) {
  const targetCommit = String(commit || '').trim() || execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' }).trim()
  const files = file
    ? [String(file)]
    : String(execFileSync('git', ['show', '--name-only', '--format=', targetCommit], { cwd, encoding: 'utf8' }))
      .split('\n').map((item) => item.trim()).filter(Boolean)
  const existing = new Set((store.changes || []).map((change) => change.commit + ':' + change.file))
  const created = []
  for (const name of files) {
    if (existing.has(targetCommit + ':' + name)) continue
    let analysis
    try {
      analysis = analyzeM01Change({ cwd, commit: targetCommit, file: name })
    } catch {
      continue
    }
    created.push(createM01ChangeProposal(store, analysis))
  }
  return { commit: targetCommit, scannedFiles: files.length, created }
}

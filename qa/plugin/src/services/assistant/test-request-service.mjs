import crypto from 'node:crypto'

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function detectModule(store, prompt, explicit) {
  if (explicit && (store.modules || []).some((module) => module.id === explicit)) return explicit
  const value = String(prompt || '')
  const found = (store.modules || []).find((module) => module.name && value.includes(module.name))
  if (found) return found.id
  if (/资本充足|风险权重|RWA/i.test(value)) return 'M05'
  if (/流动性|LCR|HQLA/i.test(value)) return 'M06'
  if (/字段映射/.test(value)) return 'M04'
  if (/标准字段/.test(value)) return 'M03'
  return 'M01'
}

function detectIntent(prompt) {
  if (/全面|整体|全部/.test(prompt)) return 'MODULE_FULL'
  if (/复测|修复|回归|刚刚/.test(prompt)) return 'RETEST'
  if (/规则|阈值|上限|计算|验证/.test(prompt)) return 'RULE'
  if (/界面|页面|当前/.test(prompt)) return 'PAGE'
  return 'FUNCTION'
}

function planFor(store, module, intent) {
  const cases = (store.cases || []).filter((item) => item.module === module)
  const approved = cases.filter((item) => ['APPROVED', 'AUTOMATED'].includes(item.status))
  const automated = approved.filter((item) => item.automation)
  const baseline = (store.baselines || [])
    .filter((item) => item.module === module && item.status === 'APPROVED_BASELINE')
    .sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)))[0] || null
  const baselineCaseIds = baseline
    ? new Set((store.baselineItems || [])
      .filter((item) => item.baselineId === baseline.baselineId && item.targetType === 'case')
      .map((item) => item.targetId))
    : new Set()
  const inBaseline = automated.filter((item) => baselineCaseIds.has(item.id))
  const selected = baseline ? inBaseline.slice(0, 5) : []
  return {
    module,
    intent,
    goal: intent === 'MODULE_FULL' ? '对模块进行分层测试' : (intent === 'RULE' ? '验证业务规则与边界条件' : '验证指定页面/功能'),
    scope: {
      cases: cases.length,
      approvedCases: approved.length,
      automatedCases: automated.length,
      selectedCases: selected.map((item) => item.id),
      baselineId: baseline ? baseline.baselineId : '',
      outsideBaseline: baseline ? automated.length - inBaseline.length : automated.length,
    },
    steps: [
      '识别测试对象与业务范围',
      '匹配需求、测试点、案例和正式版本',
      '生成测试方案与测试数据建议',
      '检查 QA 环境与执行条件',
      '按授权执行日常检查或正式测试',
      '分析结果并生成证据与报告',
    ],
    notes: baseline
      ? ('已找到正式版本；只选择正式版本内的案例执行。' + (automated.length - inBaseline.length ? ('另有 ' + (automated.length - inBaseline.length) + ' 个已确认案例不在正式版本内，不能作为正式执行。') : ''))
      : '当前模块没有正式版本，不能开展正式执行；请先生成待确认版本并完成本人批准。',
  }
}

export function createTestRequest(store, input = {}) {
  const prompt = text(input.prompt)
  if (!prompt) throw new Error('测试要求不能为空')
  const module = detectModule(store, prompt, input.module)
  const intent = detectIntent(prompt)
  const plan = planFor(store, module, intent)
  const request = {
    requestId: 'TR-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    prompt,
    module,
    intent,
    status: 'PLAN_READY',
    executionStatus: 'NOT_STARTED',
    plan,
    createdAt: new Date().toISOString(),
    createdBy: 'user',
  }
  if (!Array.isArray(store.testRequests)) store.testRequests = []
  store.testRequests.push(request)
  return request
}

export function listTestRequests(store, { module } = {}) {
  return (store.testRequests || []).filter((item) => !module || item.module === module)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

export function getTestRequest(store, requestId) {
  return (store.testRequests || []).find((item) => item.requestId === requestId) || null
}

export function updateTestRequest(store, requestId, patch = {}) {
  const request = getTestRequest(store, requestId)
  if (!request) return null
  Object.assign(request, patch, { updatedAt: new Date().toISOString() })
  return request
}

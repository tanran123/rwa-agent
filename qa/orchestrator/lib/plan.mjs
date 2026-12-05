const RISK_ORDER = { CRITICAL: 4, HIGH: 3, MEDIUM: 2, LOW: 1 }
const CONFIRMED = ['APPROVED', 'AUTOMATED']

function riskValue(value) {
  return RISK_ORDER[String(value || '').toUpperCase()] || 0
}

export function approvedBaseline(store, module) {
  return (store.baselines || [])
    .filter((item) => item.status === 'APPROVED_BASELINE' && item.immutable === true && item.module === module)
    .sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)))[0] || null
}

export function buildPlan(store, { module, level = 'A0', formal = false } = {}) {
  const mode = formal ? 'formal' : 'daily'
  const baseline = approvedBaseline(store, module)
  const baselineCaseIds = new Set(baseline
    ? (store.baselineItems || [])
      .filter((item) => item.baselineId === baseline.baselineId && item.targetType === 'case')
      .map((item) => item.targetId)
    : [])
  const cases = (store.cases || []).filter((item) => item.module === module)
  const selected = []
  const excluded = []

  for (const item of cases) {
    const confirmed = CONFIRMED.includes(item.status)
    const automated = Boolean(item.automation)
    const inBaseline = baselineCaseIds.has(item.id)
    let reason = ''
    if (!confirmed) reason = '尚未确认'
    else if (!automated) reason = '暂无自动化执行能力'
    else if (mode === 'formal' && !inBaseline) reason = '不在正式版本内'
    else if (mode === 'daily' && inBaseline) reason = '已进入正式版本，应由正式批次执行'
    if (reason) {
      excluded.push({ caseId: item.id, title: item.title, reason })
      continue
    }
    selected.push({
      caseId: item.id,
      title: item.title,
      caseVersion: item.caseVersion || item.version || 1,
      riskLevel: item.riskLevel || '',
      formal: mode === 'formal',
      reason: mode === 'formal' ? '正式版本内' : '日常检查',
      automation: item.automation,
    })
  }

  selected.sort((a, b) => riskValue(b.riskLevel) - riskValue(a.riskLevel) || a.caseId.localeCompare(b.caseId))

  const testpoints = (store.testpoints || []).filter((item) => item.module === module)
  const covered = new Set()
  for (const item of cases) {
    if (!selected.some((entry) => entry.caseId === item.id)) continue
    for (const id of item.testpointIds || []) covered.add(id)
  }

  return {
    module,
    mode,
    level,
    baselineId: baseline ? baseline.baselineId : '',
    selected,
    excluded,
    coverage: { testpoints: testpoints.length, covered: covered.size, missing: Math.max(0, testpoints.length - covered.size) },
    counts: {
      total: cases.length,
      confirmed: cases.filter((item) => CONFIRMED.includes(item.status)).length,
      automated: cases.filter((item) => CONFIRMED.includes(item.status) && item.automation).length,
      baselineCovered: baselineCaseIds.size,
    },
    generatedAt: new Date().toISOString(),
  }
}

export function filterPlanToCases(plan, caseIds) {
  const set = new Set(caseIds)
  const selected = plan.selected.filter((item) => set.has(item.caseId))
  const excluded = [
    ...plan.excluded,
    ...plan.selected
      .filter((item) => !set.has(item.caseId))
      .map((item) => ({ caseId: item.caseId, title: item.title, reason: '回归范围外' })),
  ]
  return { ...plan, selected, excluded, regressionCaseIds: [...set] }
}

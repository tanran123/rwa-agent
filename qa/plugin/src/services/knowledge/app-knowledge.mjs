/**
 * Minimal, source-backed application knowledge. It never invents pages, APIs or
 * tables: unknown areas stay empty and are marked as pending verification.
 */
export function appKnowledge(store, module = 'M01') {
  const mod = (store.modules || []).find((item) => item.id === module) || null
  const cases = (store.cases || []).filter((item) => item.module === module)
  const testpoints = (store.testpoints || []).filter((item) => item.module === module)
  const baseline = (store.baselines || [])
    .filter((item) => item.module === module && item.status === 'APPROVED_BASELINE')
    .sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)))[0] || null
  const baselineCaseIds = baseline
    ? (store.baselineItems || []).filter((item) => item.baselineId === baseline.baselineId && item.targetType === 'case').map((item) => item.targetId)
    : []
  return {
    module,
    name: mod ? mod.name : module,
    scope: mod ? mod.scope : '',
    verified: {
      testpoints: testpoints.map((item) => ({ id: item.id, title: item.title, dimension: item.dimension || '' })),
      cases: cases.map((item) => ({ id: item.id, title: item.title, status: item.status, automation: Boolean(item.automation) })),
      baseline: baseline ? { baselineId: baseline.baselineId, caseIds: baselineCaseIds, approvedAt: baseline.approvedAt } : null,
      sourceRefs: [
        'qa/manager/data/store.json',
        'qa/tests/e2e/module01-exposure.spec.js',
        'client/src/view/config/ExposureOverviewPage.vue',
      ],
    },
    pendingVerification: {
      pages: [],
      apis: [],
      tables: [],
      rules: [],
    },
  }
}

export function knowledgeSummary(knowledge) {
  const v = knowledge.verified || {}
  return [
    '模块：' + knowledge.module + ' ' + knowledge.name,
    '范围：' + (knowledge.scope || '未提供'),
    '测试点：' + ((v.testpoints || []).length),
    '案例：' + ((v.cases || []).length),
    '正式版本：' + (v.baseline ? v.baseline.baselineId + '，覆盖 ' + v.baseline.caseIds.length + ' 个案例' : '无'),
    '已登记来源：' + (v.sourceRefs || []).join('、'),
    '页面/API/数据表/规则：待从代码进一步验证，当前不臆造。',
  ].join('\n')
}

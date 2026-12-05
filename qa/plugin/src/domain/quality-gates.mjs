import { caseMissingFields, testpointMissingFields } from '../domain.mjs'

const MANDATORY = new Set([
  'completeness',
  'traceability',
  'executability',
  'verifiability',
  'data-validity',
  'independence',
])

function check(id, label, ok, detail, mandatory = MANDATORY.has(id)) {
  return { id, label, status: ok ? 'PASS' : 'FAIL', detail, mandatory }
}

function hasText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function hasArray(value) {
  return Array.isArray(value) && value.length > 0
}

function nonCodeReference(references) {
  return (references || []).some((value) => {
    const text = String(value || '').trim()
    if (!text) return false
    return !/^(client|server|agent|sql)\//.test(text)
  })
}

function duplicateTitle(store, item) {
  const normalized = String(item.title || '').trim().toLowerCase()
  if (!normalized) return false
  return (store.cases || []).some((other) => (
    other.id !== item.id
    && other.module === item.module
    && String(other.title || '').trim().toLowerCase() === normalized
  ))
}

/**
 * Deterministic quality gate for a case. Model output is advisory only; this
 * function decides the gate used by P1.
 */
export function evaluateCaseGate(store, item) {
  const missing = caseMissingFields(item)
  const checks = [
    check('completeness', '必要字段完整', missing.length === 0, missing.length ? '缺：' + missing.join(', ') : '完整'),
    check('accuracy', '业务/监管依据明确', hasArray(item.businessReferences), hasArray(item.businessReferences) ? item.businessReferences.join('; ') : '缺业务依据', false),
    check('executability', '步骤可执行', hasArray(item.steps), hasArray(item.steps) ? item.steps.length + ' 步' : '缺步骤'),
    check('verifiability', '预期/断言可验证', hasArray(item.expectedResults) && hasArray(item.assertions), hasArray(item.expectedResults) && hasArray(item.assertions) ? '有预期和断言' : '缺预期或断言'),
    check('traceability', '关联需求与测试点', hasArray(item.requirementIds) && hasArray(item.testpointIds), hasArray(item.requirementIds) && hasArray(item.testpointIds) ? '已关联' : '缺需求/TP 关联'),
    check('independence', '预期不依赖被测代码', nonCodeReference(item.businessReferences), nonCodeReference(item.businessReferences) ? '有非代码依据' : '仅有代码依据'),
    check('deduplication', '同模块无完全重名', !duplicateTitle(store, item), duplicateTitle(store, item) ? '存在同名案例' : '无同名', false),
    check('risk-coverage', '风险等级与异常场景', ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'].includes(item.riskLevel) && hasText((item.steps || []).map((step) => step && step.action).join(' ')), hasText(item.riskLevel) ? 'riskLevel=' + item.riskLevel : '缺风险等级', false),
    check('data-validity', '测试数据可用', hasArray(item.testData), hasArray(item.testData) ? item.testData.length + ' 组' : '缺测试数据'),
    check('automation-feasibility', '可映射自动化层', hasArray(item.testLayers) || hasText(item.automation), hasArray(item.testLayers) || hasText(item.automation) ? '有测试层/脚本' : '缺测试层', false),
  ]
  const failedMandatory = checks.filter((entry) => entry.mandatory && entry.status !== 'PASS')
  return {
    gateId: 'GATE-CASE-' + item.id + '-' + Date.now().toString(36),
    targetType: 'case',
    targetId: item.id,
    module: item.module || '',
    checks,
    summary: {
      total: checks.length,
      passed: checks.filter((entry) => entry.status === 'PASS').length,
      failed: checks.filter((entry) => entry.status !== 'PASS').length,
      mandatoryFailed: failedMandatory.length,
    },
    decision: failedMandatory.length === 0 ? 'CANDIDATE' : 'REVIEW',
    policy: 'P1_DETERMINISTIC_GATE',
    createdAt: new Date().toISOString(),
  }
}

export function evaluateTestpointGate(store, item) {
  const missing = testpointMissingFields(item)
  const checks = [
    check('completeness', '必要字段完整', missing.length === 0, missing.length ? '缺：' + missing.join(', ') : '完整'),
    check('traceability', '关联需求', hasArray(item.requirementIds), hasArray(item.requirementIds) ? '已关联' : '缺需求关联'),
    check('evidence', '来源证据', hasArray(item.sourceEvidence), hasArray(item.sourceEvidence) ? item.sourceEvidence.join('; ') : '缺来源证据'),
    check('dimension', '维度明确', hasText(item.dimension) && item.dimension !== 'BUSINESS_FLOW', hasText(item.dimension) ? item.dimension : '缺维度'),
    check('coverage', '预期覆盖', hasText(item.expectedCoverage), hasText(item.expectedCoverage) ? '已填写' : '缺预期覆盖', false),
  ]
  const failedMandatory = checks.filter((entry) => entry.mandatory && entry.status !== 'PASS')
  return {
    gateId: 'GATE-TP-' + item.id + '-' + Date.now().toString(36),
    targetType: 'testpoint',
    targetId: item.id,
    module: item.module || '',
    checks,
    summary: {
      total: checks.length,
      passed: checks.filter((entry) => entry.status === 'PASS').length,
      failed: checks.filter((entry) => entry.status !== 'PASS').length,
      mandatoryFailed: failedMandatory.length,
    },
    decision: failedMandatory.length === 0 ? 'CANDIDATE' : 'REVIEW',
    policy: 'P1_DETERMINISTIC_GATE',
    createdAt: new Date().toISOString(),
  }
}

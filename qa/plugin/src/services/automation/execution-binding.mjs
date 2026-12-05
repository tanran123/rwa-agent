import { caseHash } from '../../domain.mjs'
import { QaError } from '../../store.mjs'

export function approvedBaselines(store, { module } = {}) {
  return (store.baselines || []).filter((baseline) => (
    baseline.status === 'APPROVED_BASELINE'
    && baseline.immutable === true
    && (!module || baseline.module === module)
  ))
}

export function baselineItemsOf(store, baselineId) {
  return (store.baselineItems || []).filter((item) => item.baselineId === baselineId)
}

/**
 * Resolve the approved baseline item for a case and verify that the current
 * case version/content still matches the frozen snapshot. A case that is not in
 * an approved baseline cannot be executed as a formal test.
 */
export function resolveApprovedCase(store, caseId, { baselineId } = {}) {
  const item = (store.cases || []).find((entry) => entry.id === caseId)
  if (!item) throw new QaError('QA_EXECUTION_CASE_NOT_FOUND', '案例不存在：' + caseId)
  const candidates = approvedBaselines(store).filter((baseline) => (
    (!baselineId || baseline.baselineId === baselineId)
    && baselineItemsOf(store, baseline.baselineId).some((entry) => entry.targetType === 'case' && entry.targetId === caseId)
  ))
  if (!candidates.length) {
    throw new QaError('QA_EXECUTION_BASELINE_NOT_FOUND', '案例不属于任何 Approved Baseline，不能作为正式执行', {
      caseId,
      baselineId: baselineId || '',
    })
  }
  const baseline = candidates.sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)))[0]
  const baselineItem = baselineItemsOf(store, baseline.baselineId)
    .find((entry) => entry.targetType === 'case' && entry.targetId === caseId)
  if ((Number(item.version) || 1) !== Number(baselineItem.version)) {
    throw new QaError('QA_EXECUTION_BASELINE_STALE', '案例版本已变化，不能按旧 Approved Baseline 执行', {
      caseId,
      currentVersion: Number(item.version) || 1,
      baselineVersion: baselineItem.version,
    })
  }
  if (caseHash(item) !== baselineItem.hash) {
    throw new QaError('QA_EXECUTION_BASELINE_STALE', '案例内容已变化，不能按旧 Approved Baseline 执行', { caseId })
  }
  return { case: item, baseline, item: baselineItem, caseHash: caseHash(item) }
}

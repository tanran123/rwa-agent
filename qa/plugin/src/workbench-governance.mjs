import {
  caseMissingFields,
  coverageGaps,
  listCases,
  listRequirements,
  listTestpoints,
} from './domain.mjs'

const PRIORITY_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 }

const GAP_META = {
  CASE_WITHOUT_TESTPOINT: {
    rootCause: 'LINK_MISSING',
    action: 'link_case_to_testpoint',
    priority: 'P0',
    targetType: 'case',
    label: '案例未关联测试点',
  },
  TESTPOINT_WITHOUT_CASE: {
    rootCause: 'CASE_MISSING',
    action: 'create_or_link_case',
    priority: 'P0',
    targetType: 'testpoint',
    label: '测试点没有案例',
  },
  APPROVAL_MISSING: {
    rootCause: 'CONFIRMATION_MISSING',
    action: 'review_and_confirm',
    priority: 'P0',
    targetType: 'case',
    label: '已批准但无确认记录',
  },
  APPROVAL_STALE: {
    rootCause: 'CONFIRMATION_STALE',
    action: 're_review_and_confirm',
    priority: 'P0',
    targetType: 'case',
    label: '内容变化后确认失效',
  },
  CASE_FIELDS_INCOMPLETE: {
    rootCause: 'CONTENT_INCOMPLETE',
    action: 'complete_case_fields',
    priority: 'P0',
    targetType: 'case',
    label: '已批准案例字段不完整',
  },
  CASE_WITHOUT_REQUIREMENT: {
    rootCause: 'REQUIREMENT_LINK_MISSING',
    action: 'link_case_to_requirement',
    priority: 'P1',
    targetType: 'case',
    label: '案例未关联需求',
  },
  TESTPOINT_WITHOUT_REQUIREMENT: {
    rootCause: 'REQUIREMENT_LINK_MISSING',
    action: 'link_testpoint_to_requirement',
    priority: 'P1',
    targetType: 'testpoint',
    label: '测试点未关联需求',
  },
  CASE_WITHOUT_AUTOMATION: {
    rootCause: 'AUTOMATION_MISSING',
    action: 'create_automation_task',
    priority: 'P2',
    targetType: 'case',
    label: '案例尚未自动化',
  },
  AUTOMATION_SCRIPT_MISSING: {
    rootCause: 'SCRIPT_MISSING',
    action: 'fix_automation_script',
    priority: 'P2',
    targetType: 'case',
    label: '自动化脚本不存在',
  },
  MODULE_WITHOUT_CASE: {
    rootCause: 'SCOPE_DECISION',
    action: 'confirm_module_scope',
    priority: 'P3',
    targetType: 'module',
    label: '模块尚无案例',
  },
}

function moduleOf(id) {
  const match = String(id || '').match(/^M\d{2}/)
  return match ? match[0] : ''
}

function entityTypeOf(id) {
  if (/-TC-|-\SC-/.test(id)) return 'case'
  if (/-TP-/.test(id)) return 'testpoint'
  if (/-BR-|-FR-|-TR-|-NFR-/.test(id)) return 'requirement'
  if (/^M\d{2}$/.test(id)) return 'module'
  return 'unknown'
}

function titleOf(store, type, id) {
  const list = type === 'case'
    ? store.cases
    : type === 'testpoint'
      ? store.testpoints
      : type === 'requirement'
        ? store.requirements
        : store.modules
  const found = (list || []).find((item) => item.id === id)
  return found ? (found.title || found.name || id) : id
}

function missingOfText(textValue) {
  return String(textValue || '').split(',').map((item) => item.trim()).filter(Boolean)
}

function hasText(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function hasArray(value) {
  return Array.isArray(value) && value.length > 0
}

function taskKey(task) {
  return [task.targetType, task.targetId, task.action].join('|')
}

function addTask(map, task) {
  const key = taskKey(task)
  const existing = map.get(key)
  if (!existing) {
    map.set(key, task)
    return
  }
  // Keep the most specific / highest-priority task, but merge evidence.
  const better = (PRIORITY_ORDER[task.priority] ?? 9) < (PRIORITY_ORDER[existing.priority] ?? 9)
  const merged = better ? task : existing
  merged.missingFields = Array.from(new Set([...(existing.missingFields || []), ...(task.missingFields || [])]))
  merged.evidence = Array.from(new Set([...(existing.evidence || []), ...(task.evidence || [])]))
  map.set(key, merged)
}

/** Classify one coverage gap into a root cause and a suggested action. */
export function classifyGap(store, gap) {
  const meta = GAP_META[gap.kind] || {
    rootCause: 'UNCLASSIFIED',
    action: 'manual_analysis',
    priority: 'P2',
    targetType: entityTypeOf(gap.id),
    label: gap.kind,
  }
  const targetType = meta.targetType || entityTypeOf(gap.id)
  const missingFields = gap.kind === 'CASE_FIELDS_INCOMPLETE' ? missingOfText(gap.detail) : []
  return {
    id: gap.id,
    kind: gap.kind,
    module: moduleOf(gap.id),
    targetType,
    targetId: gap.id,
    title: titleOf(store, targetType, gap.id),
    detail: gap.detail,
    rootCause: meta.rootCause,
    action: meta.action,
    priority: meta.priority,
    label: meta.label,
    missingFields,
    autoFixable: gap.kind === 'CASE_WITHOUT_TESTPOINT' || gap.kind === 'TESTPOINT_WITHOUT_CASE',
    needsDecision: gap.kind === 'MODULE_WITHOUT_CASE' || gap.kind === 'UNCLASSIFIED',
    sourceGapKind: gap.kind,
  }
}

/**
 * Build a read-only governance task list. R1 does not persist tasks; the same
 * deterministic IDs can later be materialized as qa_governance_task rows.
 */
export function governanceTasks(store, { module, cwd } = {}) {
  const tasks = new Map()
  const cases = (store.cases || []).filter((item) => !module || item.module === module)
  const testpoints = (store.testpoints || []).filter((item) => !module || item.module === module)
  const requirements = (store.requirements || []).filter((item) => !module || item.module === module)

  // 1. Coverage gaps (approved-entity rules).
  const gaps = coverageGaps(store, { module, cwd })
  for (const gap of gaps.gaps) {
    const classified = classifyGap(store, gap)
    addTask(tasks, {
      taskId: 'GOV-' + classified.action + '-' + classified.targetId,
      module: classified.module,
      targetType: classified.targetType,
      targetId: classified.targetId,
      title: classified.title,
      label: classified.label,
      rootCause: classified.rootCause,
      action: classified.action,
      priority: classified.priority,
      status: 'OPEN',
      autoFixable: classified.autoFixable,
      needsDecision: classified.needsDecision,
      missingFields: classified.missingFields,
      detail: classified.detail,
      evidence: ['coverage_gaps:' + classified.kind],
    })
  }

  // 2. All cases missing fields (coverageGaps only checks approved cases).
  for (const item of cases) {
    const missing = caseMissingFields(item)
    if (!missing.length) continue
    addTask(tasks, {
      taskId: 'GOV-complete_case_fields-' + item.id,
      module: item.module,
      targetType: 'case',
      targetId: item.id,
      title: item.title,
      label: '案例字段不完整',
      rootCause: 'CONTENT_INCOMPLETE',
      action: 'complete_case_fields',
      priority: item.status === 'APPROVED' || item.status === 'AUTOMATED' ? 'P0' : 'P1',
      status: 'OPEN',
      autoFixable: false,
      needsDecision: false,
      missingFields: missing,
      detail: missing.join(', '),
      evidence: ['caseMissingFields'],
    })
  }

  // 3. All test points missing execution-grade fields.
  for (const item of testpoints) {
    const missing = []
    if (!hasText(item.objective)) missing.push('objective')
    if (!hasText(item.scenario)) missing.push('scenario')
    if (!hasText(item.riskLevel)) missing.push('riskLevel')
    if (!hasArray(item.sourceEvidence)) missing.push('sourceEvidence')
    if (!hasText(item.dimension) || item.dimension === 'BUSINESS_FLOW') missing.push('dimension')
    if (!hasText(item.expectedCoverage)) missing.push('expectedCoverage')
    if (!missing.length) continue
    addTask(tasks, {
      taskId: 'GOV-complete_testpoint_fields-' + item.id,
      module: item.module,
      targetType: 'testpoint',
      targetId: item.id,
      title: item.title,
      label: '测试点字段不完整',
      rootCause: 'CONTENT_INCOMPLETE',
      action: 'complete_testpoint_fields',
      priority: item.status === 'APPROVED' ? 'P0' : 'P1',
      status: 'OPEN',
      autoFixable: false,
      needsDecision: false,
      missingFields: missing,
      detail: missing.join(', '),
      evidence: ['testpoint field audit'],
    })
  }

  // 4. Requirements missing acceptance criteria.
  for (const item of requirements) {
    const missing = []
    if (!hasArray(item.acceptanceCriteria)) missing.push('acceptanceCriteria')
    if (!hasText(item.description)) missing.push('description')
    if (!missing.length) continue
    addTask(tasks, {
      taskId: 'GOV-complete_requirement-' + item.id,
      module: item.module,
      targetType: 'requirement',
      targetId: item.id,
      title: item.title,
      label: '需求缺少验收标准',
      rootCause: 'REQUIREMENT_INCOMPLETE',
      action: 'complete_requirement',
      priority: item.status === 'APPROVED' ? 'P0' : 'P1',
      status: 'OPEN',
      autoFixable: false,
      needsDecision: true,
      missingFields: missing,
      detail: missing.join(', '),
      evidence: ['requirement acceptance audit'],
    })
  }

  // 5. All test points without a case (coverageGaps only checks approved TPs).
  const allCases = store.cases || []
  for (const tp of testpoints) {
    const linked = allCases.filter((item) => (item.testpointIds || []).includes(tp.id))
    if (linked.length) continue
    addTask(tasks, {
      taskId: 'GOV-create_or_link_case-' + tp.id,
      module: tp.module,
      targetType: 'testpoint',
      targetId: tp.id,
      title: tp.title,
      label: '测试点没有案例',
      rootCause: 'CASE_MISSING',
      action: 'create_or_link_case',
      priority: tp.status === 'APPROVED' ? 'P0' : 'P1',
      status: 'OPEN',
      autoFixable: true,
      needsDecision: false,
      missingFields: [],
      detail: '无案例关联',
      evidence: ['testpoint case audit'],
    })
  }

  // 6. Approved entities without a confirmation record.
  const requirementsWithApproval = new Set((store.approvals || []).map((item) => item.objectId))
  for (const req of requirements.filter((item) => item.status === 'APPROVED')) {
    if (requirementsWithApproval.has(req.id)) continue
    addTask(tasks, {
      taskId: 'GOV-review_and_confirm-' + req.id,
      module: req.module,
      targetType: 'requirement',
      targetId: req.id,
      title: req.title,
      label: '需求已批准但无确认记录',
      rootCause: 'CONFIRMATION_MISSING',
      action: 'review_and_confirm',
      priority: 'P0',
      status: 'OPEN',
      autoFixable: false,
      needsDecision: false,
      missingFields: [],
      detail: '无 approval ledger 记录',
      evidence: ['approval ledger audit'],
    })
  }
  for (const tp of testpoints.filter((item) => item.status === 'APPROVED')) {
    if (tp.approval && tp.approval.testpointHash) continue
    addTask(tasks, {
      taskId: 'GOV-review_and_confirm-' + tp.id,
      module: tp.module,
      targetType: 'testpoint',
      targetId: tp.id,
      title: tp.title,
      label: '测试点已批准但无确认哈希',
      rootCause: 'CONFIRMATION_MISSING',
      action: 'review_and_confirm',
      priority: 'P0',
      status: 'OPEN',
      autoFixable: false,
      needsDecision: false,
      missingFields: [],
      detail: '无 testpointHash',
      evidence: ['approval ledger audit'],
    })
  }
  for (const item of cases.filter((entry) => entry.status === 'APPROVED' || entry.status === 'AUTOMATED')) {
    if (item.approval && item.approval.caseHash) continue
    addTask(tasks, {
      taskId: 'GOV-review_and_confirm-' + item.id,
      module: item.module,
      targetType: 'case',
      targetId: item.id,
      title: item.title,
      label: '案例已批准但无确认哈希',
      rootCause: 'CONFIRMATION_MISSING',
      action: 'review_and_confirm',
      priority: 'P0',
      status: 'OPEN',
      autoFixable: false,
      needsDecision: false,
      missingFields: [],
      detail: '无 caseHash',
      evidence: ['approval ledger audit'],
    })
  }

  const list = Array.from(tasks.values())
  list.sort((a, b) => (
    (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9)
    || String(a.module).localeCompare(String(b.module))
    || String(a.targetId).localeCompare(String(b.targetId))
  ))
  return list
}

export function governanceSummary(store, { module, cwd } = {}) {
  const tasks = governanceTasks(store, { module, cwd })
  const gaps = coverageGaps(store, { module, cwd }).gaps.map((gap) => classifyGap(store, gap))
  const cases = (store.cases || []).filter((item) => !module || item.module === module)
  const testpoints = (store.testpoints || []).filter((item) => !module || item.module === module)
  const requirements = (store.requirements || []).filter((item) => !module || item.module === module)
  const byPriority = tasks.reduce((acc, item) => { acc[item.priority] = (acc[item.priority] || 0) + 1; return acc }, {})
  const byRootCause = tasks.reduce((acc, item) => { acc[item.rootCause] = (acc[item.rootCause] || 0) + 1; return acc }, {})
  const byModule = tasks.reduce((acc, item) => { acc[item.module || 'UNKNOWN'] = (acc[item.module || 'UNKNOWN'] || 0) + 1; return acc }, {})
  return {
    module: module || '',
    generatedAt: new Date().toISOString(),
    summary: {
      tasks: tasks.length,
      byPriority,
      byRootCause,
      byModule,
      autoFixable: tasks.filter((item) => item.autoFixable).length,
      needsDecision: tasks.filter((item) => item.needsDecision).length,
    },
    fullWorkload: {
      cases: cases.length,
      casesMissingFields: cases.filter((item) => caseMissingFields(item).length > 0).length,
      casesWithoutTestpoint: cases.filter((item) => !(item.testpointIds || []).length).length,
      testpoints: testpoints.length,
      testpointsMissingFields: testpoints.filter((item) => (
        !hasText(item.objective) || !hasText(item.scenario) || !hasText(item.riskLevel)
        || !hasArray(item.sourceEvidence) || item.dimension === 'BUSINESS_FLOW'
      )).length,
      testpointsWithoutCase: testpoints.filter((tp) => !(store.cases || []).some((item) => (item.testpointIds || []).includes(tp.id))).length,
      requirements: requirements.length,
      requirementsWithoutAcceptance: requirements.filter((item) => !hasArray(item.acceptanceCriteria)).length,
      approvedWithoutConfirmation: tasks.filter((item) => item.rootCause === 'CONFIRMATION_MISSING').length,
    },
    gaps,
    tasks,
  }
}

/**
 * M01 read-only checklist. Counts are computed from the store; business
 * decisions come from the R0 backlog and cannot be auto-completed.
 */
export function m01Checklist(store) {
  const module = 'M01'
  const requirements = listRequirements(store, { module })
  const testpoints = listTestpoints(store, { module })
  const cases = listCases(store, { module })
  const gaps = coverageGaps(store, { module }).gaps.map((gap) => classifyGap(store, gap))
  const approvals = new Set((store.approvals || []).map((item) => item.objectId))

  const requirementItems = requirements.map((item) => {
    const done = hasArray(item.acceptanceCriteria) && approvals.has(item.id)
    return {
      id: item.id,
      label: item.title,
      done,
      targetType: 'requirement',
      targetId: item.id,
      detail: done ? '已确认' : (!hasArray(item.acceptanceCriteria) ? '缺验收标准' : '缺本人确认记录'),
    }
  })

  const testpointItems = testpoints.map((item) => {
    const missing = []
    if (!hasText(item.objective)) missing.push('objective')
    if (!hasText(item.scenario)) missing.push('scenario')
    if (!hasText(item.riskLevel)) missing.push('riskLevel')
    if (!hasArray(item.sourceEvidence)) missing.push('sourceEvidence')
    if (item.dimension === 'BUSINESS_FLOW' || !hasText(item.dimension)) missing.push('dimension')
    if (!hasText(item.expectedCoverage)) missing.push('expectedCoverage')
    return {
      id: item.id,
      label: item.title,
      done: missing.length === 0,
      targetType: 'testpoint',
      targetId: item.id,
      detail: missing.length ? '缺 ' + missing.join(', ') : '字段完整',
    }
  })

  const caseItems = cases.map((item) => {
    const missing = caseMissingFields(item)
    return {
      id: item.id,
      label: item.title,
      done: missing.length === 0,
      targetType: 'case',
      targetId: item.id,
      detail: missing.length ? '缺 ' + missing.join(', ') : '字段完整',
    }
  })

  const linkItems = cases.filter((item) => !(item.testpointIds || []).length).map((item) => ({
    id: item.id,
    label: item.title,
    done: false,
    targetType: 'case',
    targetId: item.id,
    detail: '未关联测试点',
  }))

  const confirmationItems = [
    ...requirements.filter((item) => item.status === 'APPROVED').map((item) => ({
      id: item.id,
      label: item.title,
      done: approvals.has(item.id),
      targetType: 'requirement',
      targetId: item.id,
      detail: approvals.has(item.id) ? '已确认' : '缺确认记录',
    })),
    ...testpoints.filter((item) => item.status === 'APPROVED').map((item) => ({
      id: item.id,
      label: item.title,
      done: Boolean(item.approval && item.approval.testpointHash),
      targetType: 'testpoint',
      targetId: item.id,
      detail: item.approval && item.approval.testpointHash ? '已确认' : '缺确认哈希',
    })),
    ...cases.filter((item) => item.status === 'APPROVED' || item.status === 'AUTOMATED').map((item) => ({
      id: item.id,
      label: item.title,
      done: Boolean(item.approval && item.approval.caseHash),
      targetType: 'case',
      targetId: item.id,
      detail: item.approval && item.approval.caseHash ? '已确认' : '缺确认哈希',
    })),
  ]

  const gapItems = gaps.map((gap) => ({
    id: gap.targetId,
    label: gap.title,
    done: false,
    targetType: gap.targetType,
    targetId: gap.targetId,
    detail: gap.label + '：' + gap.detail,
  }))

  const expectedNewTestpoints = [
    { id: 'M01-TP-19', label: '版本上下文：只带 version / 地区冲突' },
    { id: 'M01-TP-20', label: '文档 id 变化与引用完整性' },
    { id: 'M01-TP-21', label: '参数表/名单写入' },
    { id: 'M01-TP-22', label: '跨文档一致性校验' },
  ]
  const existingIds = new Set(testpoints.map((item) => item.id))
  const newTestpointItems = expectedNewTestpoints.map((item) => ({
    ...item,
    done: existingIds.has(item.id),
    targetType: 'testpoint',
    targetId: item.id,
    detail: existingIds.has(item.id) ? '已入库' : '尚未入库',
  }))

  const decisionItems = [
    ['M01-GOV-090', '7 张名单全 0 行是数据缺口还是预期？'],
    ['M01-GOV-091', 'T_STC_CCF 未被引用是否正常？'],
    ['M01-GOV-092', '兜底 otherwise 是否要在图形视图显示？'],
    ['M01-GOV-093', '表达式型权重显示什么？'],
    ['M01-GOV-094', '只带 version 不带 jurisdiction 期望什么？'],
    ['M01-GOV-095', '改 name/doc_version 导致 id 变化是否允许？'],
  ].map(([id, label]) => ({
    id,
    label,
    done: false,
    targetType: 'decision',
    targetId: id,
    detail: '业务口径待本人确认',
  }))

  const groups = [
    { id: 'requirements', title: '需求基线', items: requirementItems },
    { id: 'testpoints', title: '测试点字段', items: testpointItems },
    { id: 'cases', title: '案例字段', items: caseItems },
    { id: 'links', title: '案例 ↔ 测试点关联', items: linkItems },
    { id: 'confirmations', title: '本人确认', items: confirmationItems },
    { id: 'gaps', title: 'M01 状态缺口', items: gapItems },
    { id: 'new-testpoints', title: '新增 TP-19～22', items: newTestpointItems },
    { id: 'decisions', title: '业务口径', items: decisionItems },
  ].map((group) => ({
    ...group,
    total: group.items.length,
    done: group.items.filter((item) => item.done).length,
    remaining: group.items.filter((item) => !item.done).length,
  }))

  return {
    module,
    generatedAt: new Date().toISOString(),
    groups,
    totals: {
      tasks: groups.reduce((sum, group) => sum + group.total, 0),
      done: groups.reduce((sum, group) => sum + group.done, 0),
      remaining: groups.reduce((sum, group) => sum + group.remaining, 0),
    },
  }
}

export function filterAndPage(items, query = {}) {
  const q = String(query.q || '').trim().toLowerCase()
  const status = String(query.status || '').trim()
  const priority = String(query.priority || '').trim()
  const dimension = String(query.dimension || '').trim()
  const risk = String(query.risk || '').trim()
  let list = Array.isArray(items) ? items.slice() : []
  if (q) {
    list = list.filter((item) => (
      String(item.id || '').toLowerCase().includes(q)
      || String(item.title || '').toLowerCase().includes(q)
      || String(item.objective || '').toLowerCase().includes(q)
    ))
  }
  if (status) list = list.filter((item) => item.status === status)
  if (priority) list = list.filter((item) => item.priority === priority)
  if (dimension) list = list.filter((item) => item.dimension === dimension)
  if (risk) list = list.filter((item) => item.riskLevel === risk)
  const sort = String(query.sort || '').trim()
  if (sort === 'priority') {
    list.sort((a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9))
  } else if (sort === 'id') {
    list.sort((a, b) => String(a.id || '').localeCompare(String(b.id || '')))
  } else {
    list.sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
  }
  const total = list.length
  const limit = Math.max(1, Math.min(200, Number(query.limit) || 50))
  const offset = Math.max(0, Number(query.offset) || 0)
  return { items: list.slice(offset, offset + limit), total, limit, offset }
}

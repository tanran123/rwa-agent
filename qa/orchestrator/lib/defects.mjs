import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { qaDir, qaWorktreePath } from './paths.mjs'
import { nextDefectId, nextTaskId, readStore, writeStore, findDefect, findTask, addTaskEvent } from './store-bridge.mjs'
import { loadPolicy, resolveLevel } from './policy.mjs'
import { now } from './util.mjs'

function handoffPath(root, defectId) {
  return path.join(qaDir(root), 'handoff', 'inbox', defectId + '.md')
}

function handoffText(defect) {
  return [
    '# ' + defect.defectId + ' · ' + defect.title,
    '',
    '- 任务：' + defect.taskId,
    '- 被测版本：`' + defect.appSha + '`',
    '- 模块：' + defect.module,
    '- 严重度：' + defect.severity,
    '- 分类：' + defect.category,
    '- 状态：' + defect.status,
    '',
    '## 复现',
    ...(defect.reproduction || []).map((item, index) => (index + 1) + '. ' + item),
    '',
    '## 期望',
    defect.expected || '（未提供）',
    '',
    '## 实际',
    defect.actual || '（未提供）',
    '',
    '## 影响',
    defect.impact || '（未提供）',
    '',
    '## 证据',
    ...(defect.evidenceRefs || []).map((item) => '- ' + item),
    '',
    '## 回归验收',
    '- 新提交后创建候选版本并执行回归任务',
    '- 目标案例通过且无新增失败，才能关闭',
    '',
  ].join('\n')
}

export async function createDefectsForResults({ root, task, results }) {
  const failures = results.filter((item) => item.status === 'FAIL')
  if (!failures.length) return []
  const created = await writeStore(root, (store) => {
    const list = []
    for (const failure of failures) {
      const exists = (store.defects || []).find((item) => item.taskId === task.taskId && item.caseId === failure.caseId && item.status !== 'CLOSED')
      if (exists) { list.push(exists); continue }
      const defectId = nextDefectId(store)
      const defect = {
        defectId,
        taskId: task.taskId,
        caseId: failure.caseId,
        title: '[' + task.module + '] ' + (failure.title || failure.caseId) + ' 执行失败',
        severity: 'HIGH',
        category: 'PRODUCT',
        module: task.module,
        appSha: task.appSha,
        status: 'OPEN',
        reproduction: [
          '检出 ' + task.appSha,
          '执行案例 ' + failure.caseId,
          '观察：' + (failure.note || '断言失败'),
        ],
        expected: '案例断言通过',
        actual: failure.note || '执行失败',
        impact: '待缺陷分析确认',
        evidenceRefs: [failure.evidence].filter(Boolean),
        owner: '',
        linkedRunIds: [failure.runId].filter(Boolean),
        regressionTaskId: '',
        closeToken: crypto.randomBytes(16).toString('hex'),
        createdAt: now(),
        updatedAt: now(),
      }
      store.defects.push(defect)
      addTaskEvent(store, task.taskId, {
        phase: 'DEFECT',
        type: 'DEFECT',
        message: '创建缺陷 ' + defectId + '（案例 ' + failure.caseId + '）',
        evidenceRef: failure.evidence || '',
      })
      list.push(defect)
      const taskRecord = findTask(store, task.taskId)
      if (taskRecord) taskRecord.defects = [...new Set([...(taskRecord.defects || []), defectId])]
    }
    return list
  }, { action: 'create_defect' })

  for (const defect of created) {
    fs.mkdirSync(path.dirname(handoffPath(root, defect.defectId)), { recursive: true })
    fs.writeFileSync(handoffPath(root, defect.defectId), handoffText(defect))
  }
  return created
}

export function defectCommand({ root, args }) {
  const sub = args[0] || ''
  if (sub === 'list') return listDefects({ root, args: args.slice(1) })
  if (sub === 'show') return showDefect({ root, defectId: args[1] })
  if (sub === 'close') return closeDefect({ root, defectId: args[1], args: args.slice(2) })
  throw new Error('未知 defect 子命令：' + sub)
}

function listDefects({ root, args }) {
  const status = (() => {
    const index = args.indexOf('--status')
    return index >= 0 ? args[index + 1] : ''
  })()
  const store = readStore(root)
  const rows = (store.defects || []).filter((item) => !status || item.status === status)
  console.log(JSON.stringify({ items: rows.map((item) => ({
    defectId: item.defectId,
    status: item.status,
    severity: item.severity,
    category: item.category,
    module: item.module,
    taskId: item.taskId,
    caseId: item.caseId,
    title: item.title,
  })) }, null, 2))
}

function showDefect({ root, defectId }) {
  if (!defectId) throw new Error('用法：defect show <defectId>')
  const store = readStore(root)
  const defect = findDefect(store, defectId)
  if (!defect) throw new Error('缺陷不存在：' + defectId)
  const { closeToken, ...safe } = defect
  console.log(JSON.stringify(safe, null, 2))
  const file = handoffPath(root, defectId)
  if (fs.existsSync(file)) console.log('\n移交单：' + file)
}

async function closeDefect({ root, defectId, args }) {
  if (!defectId) throw new Error('用法：defect close <defectId> --token <token>')
  const token = (() => {
    const index = args.indexOf('--token')
    return index >= 0 ? args[index + 1] : ''
  })()
  if (!token) throw new Error('需要 --token（人工持有）')
  const defect = await writeStore(root, (store) => {
    const item = findDefect(store, defectId)
    if (!item) throw new Error('缺陷不存在：' + defectId)
    if (item.closeToken !== token) throw new Error('关闭令牌不匹配')
    item.status = 'CLOSED'
    item.updatedAt = now()
    const task = findTask(store, item.taskId)
    if (task) addTaskEvent(store, task.taskId, { phase: 'DEFECT', type: 'DEFECT', message: '缺陷关闭：' + defectId, actor: 'user' })
    return item
  }, { action: 'close_defect', actor: 'user' })
  console.log(JSON.stringify({ defectId, status: defect.status }, null, 2))
}

export function regressionCommand({ root, args }) {
  const sub = args[0] || ''
  if (sub !== 'create') throw new Error('用法：regression create --defect <defectId> --sha <SHA>')
  const defectId = (() => {
    const index = args.indexOf('--defect')
    return index >= 0 ? args[index + 1] : ''
  })()
  const sha = (() => {
    const index = args.indexOf('--sha')
    return index >= 0 ? args[index + 1] : ''
  })()
  if (!defectId || !sha) throw new Error('需要 --defect 和 --sha')
  return createRegressionTask({ root, defectId, sha })
}

async function createRegressionTask({ root, defectId, sha }) {
  const store0 = readStore(root)
  const defect = findDefect(store0, defectId)
  if (!defect) throw new Error('缺陷不存在：' + defectId)
  const original = findTask(store0, defect.taskId)
  if (!original) throw new Error('原任务不存在：' + defect.taskId)
  const failedCaseIds = [...new Set((store0.runs || [])
    .filter((run) => run.taskId === original.taskId && run.status === 'FAIL')
    .map((run) => run.caseId))]
  const caseIds = failedCaseIds.length ? failedCaseIds : [defect.caseId].filter(Boolean)
  const policy = loadPolicy(root)
  const level = resolveLevel(policy, original.autonomyLevel)

  const task = await writeStore(root, (store) => {
    const taskId = nextTaskId(store)
    const tokens = {}
    const tokenHashes = {}
    const rule = policy.levels[level]
    const required = rule.requiresApproval
    const scopes = required === true ? ['RUN'] : Array.isArray(required) ? required : required ? [required] : []
    for (const scope of scopes) {
      const token = crypto.randomBytes(16).toString('hex')
      tokens[scope] = token
      tokenHashes[scope] = crypto.createHash('sha256').update(token).digest('hex')
    }
    const record = {
      taskId,
      title: '回归：' + defect.title,
      goal: '回归缺陷 ' + defectId + '，验证修复且无新增失败',
      module: defect.module,
      intent: 'REGRESSION',
      candidateId: '',
      appSha: sha,
      appBranch: '',
      harnessSha: sha,
      harnessHash: '',
      worktree: qaWorktreePath(root),
      environment: {},
      autonomyLevel: level,
      status: 'CREATED',
      plan: null,
      execution: { runIds: [], counts: {} },
      fingerprintStart: null,
      fingerprintEnd: null,
      session: null,
      budget: { maxUsd: policy.budget.maxUsdPerTask, usedUsd: 0 },
      approvals: [],
      approvalTokenHashes: tokenHashes,
      defects: [defectId],
      regressionOf: original.taskId,
      regressionCaseIds: caseIds,
      evidenceDir: path.join('qa', 'reports', 'agent-tasks', taskId),
      conclusion: null,
      createdAt: now(),
      startedAt: '',
      finishedAt: '',
    }
    store.qaTasks.push(record)
    const item = findDefect(store, defectId)
    item.status = 'READY_FOR_REGRESSION'
    item.regressionTaskId = taskId
    item.updatedAt = now()
    addTaskEvent(store, taskId, { phase: 'REGRESSION', message: '回归任务创建，缺陷 ' + defectId, actor: 'user' })
    return { task: record, tokens }
  }, { action: 'create_regression_task', actor: 'user' })

  console.log(JSON.stringify(task.task, null, 2))
  console.log('\n回归案例：' + caseIds.join(', '))
  if (Object.keys(task.tokens).length) {
    for (const [scope, token] of Object.entries(task.tokens)) console.log('  ' + scope + ' 审批令牌：' + token)
  }
}

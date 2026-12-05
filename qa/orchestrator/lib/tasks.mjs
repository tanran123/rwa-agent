import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { qaDir, qaWorktreePath } from './paths.mjs'
import { isCommit } from './git.mjs'
import { ensureWorktree } from './worktree.mjs'
import { computeFingerprint, compareFingerprints } from './fingerprint.mjs'
import { loadPolicy, resolveLevel, requiresApproval } from './policy.mjs'
import { acquireLock } from './lock.mjs'
import { readStore, writeStore, nextTaskId, addTaskEvent, findTask } from './store-bridge.mjs'
import { buildPlan, filterPlanToCases } from './plan.mjs'
import { createSnapshotCandidate, readCandidate } from './candidate.mjs'
import { loadEnvFile, writeJson, now } from './util.mjs'
import { ensureTaskEvidence, writePlan, collectCaseResults, writeSummary, writeReport, taskDir } from './evidence.mjs'
import { ensureStack } from './stack.mjs'
import { runCases } from './runner.mjs'
import { runClaudeSession } from './launcher.mjs'

function flag(args, name) {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : ''
}

function has(args, name) {
  return args.includes(name)
}

function must(value, message) {
  if (!value) throw new Error(message)
  return value
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex')
}

function relative(root, file) {
  const rel = path.relative(root, file)
  return rel.startsWith('..') ? file : rel
}

function getTask(root, taskId) {
  const store = readStore(root)
  const task = findTask(store, taskId)
  if (!task) throw new Error('任务不存在：' + taskId)
  return { store, task }
}

function appliedApproval(task, scope) {
  return (task.approvals || []).some((item) => item.scope === scope)
}

function approvalBlocked(policy, task) {
  const scopes = []
  if (requiresApproval(policy, task.autonomyLevel, 'RUN')) scopes.push('RUN')
  if (requiresApproval(policy, task.autonomyLevel, 'FORMAL_CONCLUSION')) scopes.push('FORMAL_CONCLUSION')
  return scopes.filter((scope) => !appliedApproval(task, scope))
}

export function candidateCommand({ root, args }) {
  const sub = args[0] || ''
  if (sub !== 'create') throw new Error('用法：candidate create [--snapshot | --sha <SHA>] [--module M01,M03] [--note "..."]')
  const snapshot = has(args, '--snapshot')
  const sha = flag(args, '--sha')
  const modules = (flag(args, '--module') || '').split(',').map((item) => item.trim()).filter(Boolean)
  const note = flag(args, '--note')

  let record
  if (snapshot) {
    record = createSnapshotCandidate(root, { modules, note })
  } else {
    must(/^[0-9a-f]{40}$/i.test(sha), 'candidate create 需要完整 40 位 --sha，或使用 --snapshot')
    must(isCommit(root, sha), 'commit 不存在：' + sha)
    record = {
      candidateId: 'CAND-' + sha.slice(0, 12),
      appSha: sha,
      parent: '',
      changedModules: modules,
      changedPaths: [],
      note,
      createdAt: now(),
      source: 'sha',
    }
    const dir = path.join(qaDir(root), 'reports', 'candidates')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, sha + '.json'), JSON.stringify(record, null, 2) + '\n')
  }
  console.log(JSON.stringify(record, null, 2))
}

export function taskCommand({ root, args }) {
  const sub = args[0] || ''
  if (sub === 'create') return createTask({ root, args: args.slice(1) })
  if (sub === 'start') return startTask({ root, taskId: args[1], args: args.slice(2) })
  if (sub === 'status') return statusTask({ root, taskId: args[1], args: args.slice(2) })
  if (sub === 'approve') return approveTask({ root, taskId: args[1], args: args.slice(2) })
  if (sub === 'cancel') return cancelTask({ root, taskId: args[1] })
  if (sub === 'report') return reportTask({ root, taskId: args[1] })
  throw new Error('未知 task 子命令：' + sub)
}

async function createTask({ root, args }) {
  const goal = must(flag(args, '--goal'), 'task create 需要 --goal "测试目标"')
  const module = flag(args, '--module') || 'M01'
  const policy = loadPolicy(root)
  const level = resolveLevel(policy, flag(args, '--autonomy') || 'A0')
  const budget = Number(flag(args, '--budget') || policy.budget.maxUsdPerTask)
  if (!Number.isFinite(budget) || budget <= 0 || budget > policy.budget.hardCapUsd) {
    throw new Error('预算必须在 (0, ' + policy.budget.hardCapUsd + '] 之间')
  }

  let candidate = null
  if (has(args, '--snapshot')) {
    candidate = createSnapshotCandidate(root, { modules: [module], note: flag(args, '--note') })
  } else {
    const ref = flag(args, '--candidate') || flag(args, '--sha')
    must(ref, 'task create 需要 --candidate、--sha 或 --snapshot')
    candidate = readCandidate(root, ref)
    must(candidate && candidate.appSha, '候选版本无效：' + ref)
  }
  must(isCommit(root, candidate.appSha), '候选 commit 不存在：' + candidate.appSha)

  const result = await writeStore(root, (store) => {
    const taskId = nextTaskId(store)
    const tokens = {}
    const tokenHashes = {}
    const levelRule = policy.levels[level]
    const required = levelRule.requiresApproval
    const scopes = required === true ? ['RUN'] : Array.isArray(required) ? required : required ? [required] : []
    for (const scope of scopes) {
      const token = crypto.randomBytes(16).toString('hex')
      tokens[scope] = token
      tokenHashes[scope] = sha256(token)
    }

    const task = {
      taskId,
      title: goal.slice(0, 80),
      goal,
      module,
      intent: 'FUNCTION',
      candidateId: candidate.candidateId,
      appSha: candidate.appSha,
      appBranch: candidate.branch || '',
      harnessSha: candidate.appSha,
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
      budget: { maxUsd: budget, usedUsd: 0 },
      approvals: [],
      approvalTokenHashes: tokenHashes,
      defects: [],
      regressionOf: flag(args, '--regression-of') || '',
      evidenceDir: relative(root, path.join(root, 'qa', 'reports', 'agent-tasks', taskId)),
      conclusion: null,
      createdAt: now(),
      startedAt: '',
      finishedAt: '',
    }
    store.qaTasks.push(task)
    addTaskEvent(store, taskId, { phase: 'CREATED', message: '任务创建：' + goal, actor: 'user' })
    return { task, tokens }
  }, { action: 'create_qa_task', actor: 'user' })

  console.log(JSON.stringify(result.task, null, 2))
  if (Object.keys(result.tokens).length) {
    console.log('\n审批令牌（仅显示一次，交给人工保管）：')
    for (const [scope, token] of Object.entries(result.tokens)) console.log('  ' + scope + ': ' + token)
  }
}

function summarize({ task, plan, results, fingerprints, session }) {
  const counts = {
    total: results.length,
    passed: results.filter((item) => item.status === 'PASS').length,
    failed: results.filter((item) => item.status === 'FAIL').length,
    blocked: results.filter((item) => item.status === 'BLOCKED').length,
    notVerified: results.filter((item) => item.status === 'NOT_VERIFIED').length,
  }
  let state = 'PASS'
  if (!fingerprints.same) state = 'INVALID'
  else if (counts.failed > 0) state = 'FAIL'
  else if (counts.blocked > 0) state = 'BLOCKED'
  else if (counts.notVerified > 0) state = 'NOT_VERIFIED'
  else if (results.length === 0) state = 'NOT_VERIFIED'
  else if (results.length < plan.selected.length) state = 'NOT_VERIFIED'

  const risks = []
  if (plan.coverage.missing > 0) risks.push('未覆盖测试点 ' + plan.coverage.missing + ' 个')
  if (plan.excluded.length > 0) risks.push('排除案例 ' + plan.excluded.length + ' 个（原因见计划）')
  if (!fingerprints.same) risks.push('业务树指纹变化，结论作废：' + fingerprints.reasons.join('；'))
  if (!results.length) risks.push('没有任何执行证据')

  return {
    state,
    formal: task.autonomyLevel === 'A3' && appliedApproval(task, 'FORMAL_CONCLUSION'),
    counts,
    risks,
    finishedAt: now(),
    session: session || null,
  }
}

async function startTask({ root, taskId, args }) {
  must(taskId, '用法：task start <taskId> [--engine claude|deterministic]')
  const engine = flag(args, '--engine') || 'claude'
  const lock = acquireLock(path.join(qaDir(root), '.runtime', 'orchestrator.lock'))
  try {
    const { task } = getTask(root, taskId)
    if (['CLOSED', 'CANCELLED', 'INVALID'].includes(task.status)) throw new Error('任务已结束：' + task.status)
    const policy = loadPolicy(root)
    const missing = approvalBlocked(policy, task)
    if (missing.length) throw new Error('任务需要审批：' + missing.join(', ') + '（task approve <id> --scope ' + missing[0] + ' --token ...）')

    await updateTask(root, taskId, { status: 'PRECHECK' }, { phase: 'PRECHECK', message: '开始前置检查' })

    const worktree = ensureWorktree({ root, sha: task.appSha, target: task.worktree, log: (line) => console.error(line) })
    const fingerprintStart = computeFingerprint(worktree.path)

    const envFile = process.env.QA_ENV_FILE || path.join(qaDir(root), '.env.qa')
    const env = {
      ...loadEnvFile(envFile),
      QA_ENV_FILE: envFile,
      QA_PYTHON_BIN: process.env.QA_PYTHON_BIN || path.join(root, '.venv', 'bin', 'python'),
    }
    const stack = await ensureStack({ root, worktree: worktree.path, env, log: (line) => console.log(line) })

    const store = readStore(root)
    let plan = buildPlan(store, {
      module: task.module,
      level: task.autonomyLevel,
      formal: task.autonomyLevel === 'A3',
    })
    if (Array.isArray(task.regressionCaseIds) && task.regressionCaseIds.length) {
      plan = filterPlanToCases(plan, task.regressionCaseIds)
    }

    const taskDirPath = ensureTaskEvidence(root, task)
    writePlan(taskDirPath, plan)

    const patch = {
      status: 'RUNNING',
      plan,
      fingerprintStart,
      startedAt: now(),
      environment: {
        web: 'http://127.0.0.1:5174',
        api: 'http://127.0.0.1:8781/api',
        agent: 'http://127.0.0.1:8767',
        database: env.QA_MYSQL_DATABASE || 'rwa_qa',
        runtimeRoot: path.join(worktree.path, 'qa', '.runtime'),
      },
    }
    let current = await updateTask(root, taskId, patch, { phase: 'RUNNING', message: '栈就绪，开始执行' })

    let results = []
    let session = null
    if (engine === 'claude') {
      session = await runClaudeSession({
        root,
        worktree: worktree.path,
        task: current,
        plan,
        taskDir: taskDirPath,
        env,
        budget: task.budget.maxUsd,
        timeoutMinutes: loadPolicy(root).budget.timeoutMinutes,
        log: (line) => console.log(line),
      })
      results = collectCaseResults(root, current, plan)
    } else {
      results = runCases({
        root,
        worktree: worktree.path,
        task: current,
        plan,
        mode: plan.mode,
        env,
        log: (line) => console.log(line),
      })
    }

    const fingerprintEnd = computeFingerprint(worktree.path)
    const comparison = compareFingerprints(fingerprintStart, fingerprintEnd)
    const summary = summarize({ task: current, plan, results, fingerprints: comparison, session })
    summary.engine = engine
    // 保留 QA Agent 自己写的报告，编排器报告作为权威版本写入 report.md。
    for (const [name, alternate] of [['report.md', 'agent-report.md'], ['summary.json', 'agent-summary.json']]) {
      const file = path.join(taskDirPath, name)
      if (fs.existsSync(file)) fs.renameSync(file, path.join(taskDirPath, alternate))
    }
    writeSummary(taskDirPath, summary)
    writeReport(taskDirPath, current, plan, results, summary, { start: fingerprintStart, end: fingerprintEnd, ...comparison })

    const runIds = results.map((item) => item.runId).filter(Boolean)
    const nextStatus = summary.state === 'INVALID'
      ? 'INVALID'
      : summary.state === 'FAIL'
        ? 'DEFECT_OPEN'
        : summary.state === 'BLOCKED'
          ? 'BLOCKED'
          : summary.state === 'PASS'
            ? 'CLOSED'
            : 'REPORTED'

    current = await updateTask(root, taskId, {
      status: nextStatus,
      fingerprintEnd,
      execution: { runIds, counts: summary.counts },
      conclusion: { state: summary.state, formal: summary.formal, summary: summary.risks.join('；') },
      session: session ? {
        sessionId: session.sessionId,
        pid: 0,
        startedAt: current.startedAt,
        endedAt: now(),
        turns: session.turns || 0,
        costUsd: session.costUsd || 0,
        exitCode: session.exitCode,
        timedOut: Boolean(session.timedOut),
      } : null,
      budget: { ...current.budget, usedUsd: session?.costUsd || 0 },
      finishedAt: now(),
    }, { phase: nextStatus, message: '执行完成：' + summary.state })

    if (summary.state === 'FAIL') {
      const { createDefectsForResults } = await import('./defects.mjs')
      await createDefectsForResults({ root, task: current, results })
    }

    console.log(JSON.stringify({
      taskId,
      status: nextStatus,
      state: summary.state,
      formal: summary.formal,
      counts: summary.counts,
      evidence: task.evidenceDir,
      report: path.join(task.evidenceDir, 'report.md'),
      stackStarted: stack.started,
      engine,
    }, null, 2))
  } finally {
    lock.release()
  }
}

async function updateTask(root, taskId, patch, meta = {}) {
  return writeStore(root, (store) => {
    const task = findTask(store, taskId)
    if (!task) throw new Error('任务不存在：' + taskId)
    Object.assign(task, patch)
    addTaskEvent(store, taskId, {
      phase: meta.phase || '',
      type: meta.type || 'STATE',
      message: meta.message || '',
      actor: meta.actor || 'orchestrator',
    })
    return task
  }, { action: meta.action || 'update_qa_task' })
}

function statusTask({ root, taskId, args }) {
  must(taskId, '用法：task status <taskId> [--json]')
  const { store, task } = getTask(root, taskId)
  const events = (store.qaTaskEvents || []).filter((item) => item.taskId === taskId).slice(-20)
  if (has(args, '--json')) {
    console.log(JSON.stringify({ task, events }, null, 2))
    return
  }
  console.log('任务：' + task.taskId + '  ' + task.status)
  console.log('目标：' + task.goal)
  console.log('模块：' + task.module + '  等级：' + task.autonomyLevel + '  模式：' + (task.plan?.mode || '-'))
  console.log('appSha：' + task.appSha)
  console.log('证据：' + task.evidenceDir)
  if (task.conclusion) console.log('结论：' + task.conclusion.state + (task.conclusion.formal ? '（正式）' : '（非正式）'))
  if (task.execution?.counts) console.log('计数：' + JSON.stringify(task.execution.counts))
  console.log('\n最近事件：')
  for (const event of events) console.log('  ' + event.at + '  ' + event.phase + '  ' + event.message)
}

async function approveTask({ root, taskId, args }) {
  must(taskId, '用法：task approve <taskId> --scope RUN|FORMAL_CONCLUSION --token <token>')
  const scope = flag(args, '--scope')
  const token = flag(args, '--token')
  must(scope, '需要 --scope')
  must(token, '需要 --token')
  const task = await writeStore(root, (store) => {
    const item = findTask(store, taskId)
    if (!item) throw new Error('任务不存在：' + taskId)
    const expected = item.approvalTokenHashes?.[scope] || item.approvalTokens?.[scope]
    if (!expected || (expected !== token && expected !== sha256(token))) throw new Error('令牌不匹配或已使用：' + scope)
    item.approvals = item.approvals || []
    item.approvals.push({ at: now(), by: 'user', scope, tokenId: token.slice(0, 8), note: '' })
    if (item.approvalTokenHashes) item.approvalTokenHashes[scope] = ''
    if (item.approvalTokens) item.approvalTokens[scope] = ''
    addTaskEvent(store, taskId, { phase: 'APPROVAL', type: 'APPROVAL', message: '人工批准：' + scope, actor: 'user' })
    return item
  }, { action: 'approve_qa_task', actor: 'user' })
  console.log(JSON.stringify({ taskId, approvals: task.approvals }, null, 2))
}

async function cancelTask({ root, taskId }) {
  must(taskId, '用法：task cancel <taskId>')
  const { task } = getTask(root, taskId)
  const pidFile = path.join(taskDir(root, task), 'claude', 'pid')
  try {
    const pid = Number(fs.readFileSync(pidFile, 'utf8').trim())
    if (pid > 0) { try { process.kill(-pid, 'SIGTERM') } catch { process.kill(pid, 'SIGTERM') } }
  } catch {
    // 没有运行中的会话
  }
  const updated = await updateTask(root, taskId, { status: 'CANCELLED', finishedAt: now() }, { phase: 'CANCELLED', message: '人工取消', actor: 'user' })
  console.log(JSON.stringify({ taskId, status: updated.status }, null, 2))
}

function reportTask({ root, taskId }) {
  must(taskId, '用法：task report <taskId>')
  const { task } = getTask(root, taskId)
  const file = path.join(taskDir(root, task), 'report.md')
  if (!fs.existsSync(file)) throw new Error('报告不存在：' + file)
  console.log(fs.readFileSync(file, 'utf8'))
}

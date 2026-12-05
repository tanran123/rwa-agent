import crypto from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import path from 'node:path'
import { mutateStore } from '../../store.mjs'

const execFileAsync = promisify(execFile)
export const BATCH_MODES = ['FORMAL_BATCH', 'DAILY_BATCH']
const active = new Map()

function now() { return new Date().toISOString() }

function confirmed(c) { return ['APPROVED', 'AUTOMATED'].includes(c.status) }

function excludeReason(c, mode, inBaseline) {
  if (!confirmed(c)) return '尚未确认，不能进入测试批次'
  if (!c.automation) return '暂无自动化执行能力'
  if (mode === 'FORMAL_BATCH' && !inBaseline) return '不在正式版本内'
  if (mode === 'DAILY_BATCH' && inBaseline) return '已进入正式版本，应由正式批次执行'
  return ''
}

export function createTestBatch(store, { module = 'M01', mode = 'FORMAL_BATCH', prompt = '' } = {}) {
  if (!BATCH_MODES.includes(mode)) throw new Error('不支持的批次模式：' + mode)
  const cases = (store.cases || []).filter((item) => item.module === module)
  const baseline = (store.baselines || [])
    .filter((item) => item.module === module && item.status === 'APPROVED_BASELINE')
    .sort((a, b) => String(b.approvedAt).localeCompare(String(a.approvedAt)))[0] || null
  const baselineCaseIds = new Set(baseline
    ? (store.baselineItems || []).filter((item) => item.baselineId === baseline.baselineId && item.targetType === 'case').map((item) => item.targetId)
    : [])
  const selected = []
  const excluded = []
  for (const item of cases) {
    const inBaseline = baselineCaseIds.has(item.id)
    const reason = excludeReason(item, mode, inBaseline)
    if (reason) excluded.push({ caseId: item.id, title: item.title, reason })
    else selected.push({ caseId: item.id, title: item.title, riskLevel: item.riskLevel || '', formal: mode === 'FORMAL_BATCH' })
  }
  selected.sort((a, b) => String(b.riskLevel).localeCompare(String(a.riskLevel)) || a.caseId.localeCompare(b.caseId))
  const excludedReasons = excluded.reduce((acc, item) => {
    acc[item.reason] = (acc[item.reason] || 0) + 1
    return acc
  }, {})
  const batch = {
    requestId: 'BATCH-' + Date.now().toString(36) + '-' + crypto.randomBytes(2).toString('hex'),
    type: 'BATCH',
    mode,
    module,
    prompt: prompt || (mode === 'FORMAL_BATCH' ? '正式批次：' + module : '日常检查批次：' + module),
    status: 'PLANNED',
    progress: { total: selected.length, done: 0, passed: 0, failed: 0, blocked: 0, percent: 0 },
    plan: {
      module,
      mode,
      baselineId: baseline ? baseline.baselineId : '',
      counts: {
        total: cases.length,
        confirmed: cases.filter(confirmed).length,
        automated: cases.filter((item) => confirmed(item) && item.automation).length,
        formalCoverage: baselineCaseIds.size,
        selected: selected.length,
        excluded: excluded.length,
      },
      selected,
      excluded,
      excludedReasons,
      risks: baseline ? [] : ['当前模块没有正式版本'],
    },
    items: selected.map((item) => ({
      caseId: item.caseId,
      title: item.title,
      status: 'QUEUED',
      runId: '',
      evidence: '',
      note: '',
      formal: mode === 'FORMAL_BATCH',
      startedAt: '',
      finishedAt: '',
    })),
    report: null,
    createdAt: now(),
    confirmedAt: '',
    startedAt: '',
    finishedAt: '',
    confirmRequired: true,
  }
  if (!Array.isArray(store.testRequests)) store.testRequests = []
  store.testRequests.push(batch)
  return batch
}

export function listTestBatches(store, { module } = {}) {
  return (store.testRequests || []).filter((item) => item.type === 'BATCH' && (!module || item.module === module))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
}

export function getTestBatch(store, id) {
  return (store.testRequests || []).find((item) => item.requestId === id && item.type === 'BATCH') || null
}

function refreshProgress(batch) {
  const items = batch.items || []
  const done = items.filter((item) => ['PASS', 'FAIL', 'BLOCKED', 'CANCELLED'].includes(item.status)).length
  const passed = items.filter((item) => item.status === 'PASS').length
  const failed = items.filter((item) => item.status === 'FAIL').length
  const blocked = items.filter((item) => item.status === 'BLOCKED').length
  batch.progress = { total: items.length, done, passed, failed, blocked, percent: items.length ? Math.round(done / items.length * 100) : 0 }
}

function finalStatus(batch) {
  const items = batch.items || []
  if (!items.length) return 'BLOCKED'
  if (items.every((item) => item.status === 'PASS')) return 'PASS'
  if (items.some((item) => item.status === 'FAIL')) return 'FAIL'
  if (items.every((item) => item.status === 'BLOCKED')) return 'BLOCKED'
  return 'PARTIAL'
}

function buildReport(batch) {
  const byStatus = {}
  for (const item of batch.items || []) byStatus[item.status] = (byStatus[item.status] || 0) + 1
  return {
    mode: batch.mode,
    module: batch.module,
    formal: batch.mode === 'FORMAL_BATCH',
    counts: batch.plan.counts,
    progress: batch.progress,
    byStatus,
    failures: (batch.items || []).filter((item) => item.status !== 'PASS').map((item) => ({
      caseId: item.caseId, status: item.status, note: item.note, evidence: item.evidence, runId: item.runId,
    })),
    excluded: batch.plan.excluded,
    generatedAt: now(),
  }
}

async function save(cwd, id, mutate) {
  return mutateStore(cwd, (store) => {
    const batch = getTestBatch(store, id)
    if (!batch) throw new Error('批次不存在：' + id)
    mutate(batch, store)
    refreshProgress(batch)
    return { batch }
  }, { source: 'assistant', actor: 'agent', action: 'batch_update' })
}

function parseRun(text) {
  const value = String(text || '').trim()
  try { return JSON.parse(value) } catch {}
  const start = value.indexOf('{')
  const end = value.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(value.slice(start, end + 1)) } catch {}
  }
  return null
}

async function runBatch(cwd, id) {
  const control = { pause: false, cancel: false }
  active.set(id, control)
  try {
    await save(cwd, id, (batch) => { batch.status = 'RUNNING'; batch.startedAt = batch.startedAt || now() })
    for (;;) {
      const current = await mutateStore(cwd, (store) => ({ batch: getTestBatch(store, id) }), { source: 'assistant', actor: 'agent', action: 'batch_read' })
      const batch = current.batch
      if (!batch) break
      const next = batch.items.find((item) => item.status === 'QUEUED')
      if (!next) break
      if (control.cancel) {
        await save(cwd, id, (b) => {
          for (const item of b.items) if (item.status === 'QUEUED') item.status = 'CANCELLED'
          b.status = 'CANCELLED'
          b.finishedAt = now()
          b.report = buildReport(b)
        })
        break
      }
      if (control.pause) {
        await save(cwd, id, (b) => { b.status = 'PAUSED' })
        break
      }
      await save(cwd, id, (b) => {
        const item = b.items.find((entry) => entry.caseId === next.caseId)
        item.status = 'RUNNING'
        item.startedAt = now()
      })
      const script = path.join(cwd, 'qa', 'plugin', 'scripts', 'run-case.mjs')
      const args = [script, '--case', next.caseId, '--mode', batch.mode === 'FORMAL_BATCH' ? 'formal' : 'daily', '--batch-id', id]
      if (batch.plan.baselineId && batch.mode === 'FORMAL_BATCH') args.push('--baseline', batch.plan.baselineId)
      let parsed = null
      let errorNote = ''
      try {
        const run = await execFileAsync(process.execPath, args, { cwd, timeout: 240000, maxBuffer: 8 * 1024 * 1024 })
        parsed = parseRun(run.stdout)
      } catch (error) {
        parsed = parseRun(error.stdout || '')
        errorNote = error.message || '执行器启动失败'
      }
      const record = parsed && parsed.run ? parsed.run : null
      await save(cwd, id, (b) => {
        const item = b.items.find((entry) => entry.caseId === next.caseId)
        item.status = record ? record.status : 'BLOCKED'
        item.runId = record ? record.runId : ''
        item.evidence = record ? record.evidence : ''
        item.note = record ? record.note : (errorNote || '执行器未返回结果')
        item.finishedAt = now()
      })
    }
    const result = await mutateStore(cwd, (store) => ({ batch: getTestBatch(store, id) }), { source: 'assistant', actor: 'agent', action: 'batch_read' })
    if (result.batch && !['PAUSED', 'CANCELLED'].includes(result.batch.status)) {
      await save(cwd, id, (b) => {
        b.status = finalStatus(b)
        b.finishedAt = now()
        b.report = buildReport(b)
      })
    }
  } finally {
    active.delete(id)
  }
}

export async function confirmTestBatch(cwd, id) {
  const result = await save(cwd, id, (batch) => {
    if (!['PLANNED', 'PAUSED', 'INTERRUPTED'].includes(batch.status)) throw new Error('当前批次不能开始：' + batch.status)
    batch.status = 'QUEUED'
    batch.confirmedAt = batch.confirmedAt || now()
  })
  void runBatch(cwd, id)
  return result.batch
}

export async function pauseTestBatch(cwd, id) {
  const control = active.get(id)
  if (control) control.pause = true
  const result = await save(cwd, id, (batch) => {
    if (!['QUEUED', 'RUNNING', 'PAUSED'].includes(batch.status)) throw new Error('当前批次不能暂停：' + batch.status)
    if (!control) batch.status = 'PAUSED'
  })
  return result.batch
}

export async function resumeTestBatch(cwd, id) {
  const result = await save(cwd, id, (batch) => {
    if (!['PAUSED', 'INTERRUPTED'].includes(batch.status)) throw new Error('当前批次不能继续：' + batch.status)
    batch.status = 'QUEUED'
  })
  void runBatch(cwd, id)
  return result.batch
}

export async function cancelTestBatch(cwd, id) {
  const control = active.get(id)
  if (control) control.cancel = true
  const result = await save(cwd, id, (batch) => {
    if (!['PLANNED', 'QUEUED', 'RUNNING', 'PAUSED', 'INTERRUPTED'].includes(batch.status)) throw new Error('当前批次不能取消：' + batch.status)
    if (!control) {
      for (const item of batch.items) if (item.status === 'QUEUED' || item.status === 'RUNNING') item.status = 'CANCELLED'
      batch.status = 'CANCELLED'
      batch.finishedAt = now()
      batch.report = buildReport(batch)
    }
  })
  return result.batch
}

export async function retryFailedBatch(cwd, id) {
  const result = await save(cwd, id, (batch) => {
    if (!['FAIL', 'PARTIAL', 'BLOCKED'].includes(batch.status)) throw new Error('当前批次没有可重试的失败项：' + batch.status)
    for (const item of batch.items) {
      if (item.status === 'FAIL' || item.status === 'BLOCKED') {
        item.status = 'QUEUED'
        item.runId = ''
        item.evidence = ''
        item.note = ''
        item.startedAt = ''
        item.finishedAt = ''
      }
    }
    batch.status = 'QUEUED'
  })
  void runBatch(cwd, id)
  return result.batch
}

export function isBatchActive(id) {
  return active.has(id)
}

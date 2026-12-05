import { findStorePath, loadStore, mutateStore } from '../../store.mjs'
import { createEvent, updateEventStatus } from '../events/event-store.mjs'
import { runAssetGovernance } from '../governance/asset-governance-agent.mjs'
import { updateTask } from './task-store.mjs'

/**
 * P1 scheduled asset-governance scan.
 *
 * The scheduler is deliberately deterministic: one scan per module per time
 * bucket. It writes event/task/run/quality-gate metadata only; it never edits
 * requirement, test point or case content.
 */

export const SCHEDULE_SOURCE = 'asset-governance-scheduler'
export const DEFAULT_SCAN_INTERVAL_MS = 6 * 60 * 60 * 1000
export const MIN_SCAN_INTERVAL_MS = 60 * 1000
export const DEFAULT_SCAN_TICK_MS = 60 * 1000
export const MIN_SCAN_TICK_MS = 15 * 1000
export const DEFAULT_SCAN_MODULES = ['M01']

const MODULE_PATTERN = /^M\d{2}$/
const FALSE_VALUES = new Set(['0', 'false', 'off', 'no'])

function enabledValue(value, fallback = true) {
  if (value === undefined || value === null || String(value).trim() === '') return fallback
  return !FALSE_VALUES.has(String(value).trim().toLowerCase())
}

function positiveInt(value, fallback, min) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.max(min, Math.floor(parsed))
}

function normaliseModules(value) {
  const list = Array.isArray(value) ? value : String(value || '').split(',')
  const modules = list
    .map((item) => String(item || '').trim().toUpperCase())
    .filter((item) => MODULE_PATTERN.test(item))
  return Array.from(new Set(modules.length ? modules : DEFAULT_SCAN_MODULES))
}

/** Read scheduler configuration from the Host environment. */
export function readScanConfig(env = process.env) {
  return {
    enabled: enabledValue(env.RWA_QA_SCAN_ENABLED, true),
    modules: normaliseModules(env.RWA_QA_SCAN_MODULES),
    intervalMs: positiveInt(env.RWA_QA_SCAN_INTERVAL_MS, DEFAULT_SCAN_INTERVAL_MS, MIN_SCAN_INTERVAL_MS),
    tickMs: positiveInt(env.RWA_QA_SCAN_TICK_MS, DEFAULT_SCAN_TICK_MS, MIN_SCAN_TICK_MS),
    maxCases: positiveInt(env.RWA_QA_SCAN_MAX_CASES, 50, 1),
    runOnStart: enabledValue(env.RWA_QA_SCAN_ON_START, true),
  }
}

export function bucketOf(at, intervalMs) {
  return Math.floor(Number(at) / Number(intervalMs))
}

export function bucketStart(bucket, intervalMs) {
  return Number(bucket) * Number(intervalMs)
}

function scheduledEventsOf(store, module) {
  return (store.events || []).filter((event) => (
    event
    && event.type === 'SCHEDULED_SCAN'
    && event.source === SCHEDULE_SOURCE
    && (event.module === module || (event.payload && event.payload.module === module))
  ))
}

function latestEventOf(store, module) {
  const events = scheduledEventsOf(store, module)
  events.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
  return events[0] || null
}

/**
 * Read-only schedule state for the workbench. It derives last/next run from the
 * event ledger, so no separate schedule collection is needed.
 */
export function scanScheduleState(store, config = readScanConfig(), at = Date.now()) {
  const intervalMs = positiveInt(config.intervalMs, DEFAULT_SCAN_INTERVAL_MS, MIN_SCAN_INTERVAL_MS)
  const modules = normaliseModules(config.modules).map((module) => {
    const lastEvent = latestEventOf(store, module)
    const lastTask = lastEvent
      ? (store.agentTasks || []).find((task) => task.eventId === lastEvent.eventId)
      : null
    const rawBucket = lastEvent && lastEvent.payload && lastEvent.payload.schedule
      ? Number(lastEvent.payload.schedule.bucket)
      : null
    const lastBucket = Number.isFinite(rawBucket) ? rawBucket : null
    const currentBucket = bucketOf(at, intervalMs)
    const due = lastBucket === null || lastBucket < currentBucket
    const nextBucket = due ? currentBucket : currentBucket + 1
    return {
      module,
      due,
      lastEventId: lastEvent ? lastEvent.eventId : '',
      lastRunAt: lastEvent ? (lastEvent.createdAt || '') : '',
      lastStatus: lastEvent ? (lastEvent.status || '') : '',
      lastTaskId: lastTask ? lastTask.taskId : '',
      lastTaskStatus: lastTask ? (lastTask.status || '') : '',
      lastQualityStatus: lastTask ? (lastTask.qualityStatus || '') : '',
      nextRunAt: new Date(bucketStart(nextBucket, intervalMs)).toISOString(),
    }
  })
  return {
    enabled: Boolean(config.enabled),
    intervalMs,
    tickMs: positiveInt(config.tickMs, DEFAULT_SCAN_TICK_MS, MIN_SCAN_TICK_MS),
    maxCases: positiveInt(config.maxCases, 50, 1),
    modules,
  }
}

/**
 * Run at most one scheduled scan for a module in one interval bucket.
 *
 * The event key is the bucket, so repeated ticks or Host restarts inside the
 * same bucket do not create duplicate tasks or quality gates.
 */
export async function executeScheduledScan(cwd, {
  module = 'M01',
  intervalMs = DEFAULT_SCAN_INTERVAL_MS,
  at = Date.now(),
  maxCases = 50,
} = {}) {
  const safeInterval = positiveInt(intervalMs, DEFAULT_SCAN_INTERVAL_MS, MIN_SCAN_INTERVAL_MS)
  findStorePath(cwd)
  const bucket = bucketOf(at, safeInterval)
  return mutateStore(cwd, (store) => {
    const event = createEvent(store, {
      type: 'SCHEDULED_SCAN',
      source: SCHEDULE_SOURCE,
      module,
      payload: {
        scan: 'asset-governance',
        module,
        trigger: 'scheduled',
        schedule: {
          intervalMs: safeInterval,
          bucket,
          bucketStart: new Date(bucketStart(bucket, safeInterval)).toISOString(),
        },
      },
    })
    const existingTask = (store.agentTasks || []).find((task) => task.eventId === event.eventId)
    if (existingTask) {
      if (event.status !== 'DONE' && event.status !== 'FAILED') updateEventStatus(store, event.eventId, 'DONE')
      return { skipped: true, reason: '该时间桶已扫描', event, task: existingTask, report: null }
    }
    try {
      const report = runAssetGovernance(store, { module, maxCases, event })
      if (event.status !== 'DONE') updateEventStatus(store, event.eventId, 'DONE')
      return { skipped: false, ok: true, event, task: report.task, run: report.run, report }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      updateEventStatus(store, event.eventId, 'FAILED')
      const failedTask = (store.agentTasks || []).find((task) => task.eventId === event.eventId)
      if (failedTask) updateTask(store, failedTask.taskId, { status: 'FAILED', qualityStatus: 'FAIL', error: message })
      return { skipped: false, ok: false, event, error: message, report: null }
    }
  }, {
    source: 'scheduler',
    actor: 'system',
    action: 'scheduled_scan',
    note: module + ' scheduled scan',
  })
}

/**
 * Host-side scheduler. `start(timer)` receives ctx.timer, so the timer is
 * disposed with the plugin and never keeps the Host process alive on its own.
 */
export function createScanScheduler({ resolveCwd, config = readScanConfig(), onResult } = {}) {
  const runtime = {
    started: false,
    running: false,
    lastTickAt: '',
    lastError: '',
    results: [],
  }
  const resolve = () => (typeof resolveCwd === 'function' ? resolveCwd() : process.cwd())

  async function tick() {
    if (!config.enabled || runtime.running) return { skipped: true, runs: [] }
    runtime.running = true
    runtime.lastTickAt = new Date().toISOString()
    const runs = []
    try {
      const cwd = resolve()
      const store = loadStore(cwd)
      const state = scanScheduleState(store, config)
      for (const item of state.modules) {
        if (!item.due) continue
        const result = await executeScheduledScan(cwd, {
          module: item.module,
          intervalMs: config.intervalMs,
          maxCases: config.maxCases,
        })
        const summary = {
          module: item.module,
          at: new Date().toISOString(),
          skipped: Boolean(result.skipped),
          ok: result.skipped ? true : Boolean(result.ok),
          eventId: result.event ? result.event.eventId : '',
          taskId: result.task ? result.task.taskId : '',
          counts: result.report ? result.report.counts : null,
          error: result.error || '',
        }
        runs.push(summary)
        runtime.results.push(summary)
        if (runtime.results.length > 20) runtime.results.shift()
        if (typeof onResult === 'function') onResult(summary)
      }
      runtime.lastTickAt = new Date().toISOString()
      runtime.lastError = ''
    } catch (error) {
      runtime.lastError = error instanceof Error ? error.message : String(error)
    } finally {
      runtime.running = false
    }
    return { runs }
  }

  return {
    config,
    tick,
    start(timer) {
      if (runtime.started || !config.enabled || !timer || typeof timer.interval !== 'function') {
        return () => {}
      }
      runtime.started = true
      const dispose = timer.interval(() => { void tick() }, config.tickMs)
      if (config.runOnStart) void tick()
      return () => {
        if (typeof dispose === 'function') dispose()
        runtime.started = false
      }
    },
    stop() {
      runtime.started = false
    },
    snapshot() {
      return {
        started: runtime.started,
        running: runtime.running,
        lastTickAt: runtime.lastTickAt,
        lastError: runtime.lastError,
        results: runtime.results.slice(-5),
      }
    },
  }
}

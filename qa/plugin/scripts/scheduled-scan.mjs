import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadStore } from '../src/store.mjs'
import {
  executeScheduledScan,
  readScanConfig,
  scanScheduleState,
} from '../src/services/workflow/scan-scheduler.mjs'

/**
 * One-shot scheduled scan for external cron / CI.
 *
 * The Host already runs this on ctx.timer. This CLI exists for environments
 * where the Host is not running, and for manual verification.
 *
 * Usage:
 *   node scripts/scheduled-scan.mjs
 *   node scripts/scheduled-scan.mjs --force --module M01
 */

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')

function parseArgs(argv) {
  const out = { force: false, modules: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--force') out.force = true
    else if (arg === '--module') {
      const value = String(argv[index + 1] || '').trim().toUpperCase()
      if (value) out.modules.push(value)
      index += 1
    }
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const config = readScanConfig()
if (args.modules.length) config.modules = args.modules
if (!config.enabled) {
  console.log(JSON.stringify({ enabled: false, scanned: [], note: 'RWA_QA_SCAN_ENABLED 已关闭' }, null, 2))
  process.exit(0)
}

const store = loadStore(root)
const state = scanScheduleState(store, config)
const scanned = []
for (const item of state.modules) {
  if (!args.force && !item.due) {
    scanned.push({ module: item.module, skipped: true, reason: '当前时间桶已扫描', nextRunAt: item.nextRunAt })
    continue
  }
  const result = await executeScheduledScan(root, {
    module: item.module,
    intervalMs: config.intervalMs,
    maxCases: config.maxCases,
  })
  scanned.push({
    module: item.module,
    skipped: Boolean(result.skipped),
    ok: result.skipped ? true : Boolean(result.ok),
    eventId: result.event ? result.event.eventId : '',
    taskId: result.task ? result.task.taskId : '',
    counts: result.report ? result.report.counts : null,
    error: result.error || '',
  })
}

console.log(JSON.stringify({
  enabled: true,
  intervalMs: config.intervalMs,
  modules: state.modules.map((item) => item.module),
  scanned,
}, null, 2))

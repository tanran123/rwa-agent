import fs from 'node:fs'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { ensureDir, writeJson } from './util.mjs'

function parseJsonOutput(text) {
  const trimmed = String(text || '').trim()
  if (!trimmed) return null
  try { return JSON.parse(trimmed) } catch { /* fall through */ }
  const start = trimmed.lastIndexOf('{')
  if (start < 0) return null
  try { return JSON.parse(trimmed.slice(start)) } catch { return null }
}

export function runCase({ root, worktree, task, item, mode, env, log = () => {} }) {
  const caseDir = ensureDir(path.join(path.resolve(root, task.evidenceDir), 'cases', item.caseId))
  const script = path.join(worktree, 'qa', 'plugin', 'scripts', 'run-case.mjs')
  const args = [script, '--case', item.caseId, '--mode', mode]
  const childEnv = {
    ...process.env,
    ...env,
    RWA_QA_TASK_ID: task.taskId,
    RWA_QA_STORE: path.join(root, 'qa', 'manager', 'data', 'store.json'),
    RWA_QA_EVIDENCE_DIR: caseDir,
    QA_REPORT_DIR: caseDir,
    QA_ENV_FILE: env.QA_ENV_FILE || path.join(root, 'qa', '.env.qa'),
  }
  log('执行案例 ' + item.caseId + '（' + mode + '）')
  const result = spawnSync(process.execPath, args, {
    cwd: worktree,
    env: childEnv,
    encoding: 'utf8',
    timeout: 300000,
  })
  const output = String(result.stdout || '')
  const parsed = parseJsonOutput(output)
  writeJson(path.join(caseDir, 'orchestrator-run.json'), {
    caseId: item.caseId,
    mode,
    exitCode: result.status,
    signal: result.signal || null,
    at: new Date().toISOString(),
    stdoutTail: output.slice(-4000),
    stderrTail: String(result.stderr || '').slice(-4000),
    parsed,
  })
  const run = parsed?.run || null
  return {
    caseId: item.caseId,
    title: item.title,
    status: run?.status || (result.status === 0 ? 'NOT_VERIFIED' : 'FAIL'),
    runId: run?.runId || '',
    evidence: run?.evidence || path.join(caseDir),
    note: run?.note || (result.error ? result.error.message : ''),
    recordedAt: new Date().toISOString(),
  }
}

export function runCases({ root, worktree, task, plan, mode, env, log = () => {} }) {
  const results = []
  for (const item of plan.selected) {
    results.push(runCase({ root, worktree, task, item, mode, env, log }))
  }
  return results
}

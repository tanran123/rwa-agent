import fs from 'node:fs'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { qaDir } from './paths.mjs'
import { ensureDir, uuid, writeJson } from './util.mjs'

export function buildTaskPrompt({ root, task, plan, taskDir, evidenceDir }) {
  const template = fs.readFileSync(path.join(qaDir(root), 'orchestrator', 'prompts', 'task.md'), 'utf8')
  return template
    .replaceAll('{{TASK_ID}}', task.taskId)
    .replaceAll('{{GOAL}}', task.goal)
    .replaceAll('{{MODULE}}', task.module)
    .replaceAll('{{MODE}}', plan.mode)
    .replaceAll('{{APP_SHA}}', task.appSha)
    .replaceAll('{{EVIDENCE_DIR}}', evidenceDir || taskDir)
    .replaceAll('{{AUTONOMY}}', task.autonomyLevel)
    .replaceAll('{{PLAN_JSON}}', JSON.stringify(plan, null, 2))
}

export function claudeArgs({ root, worktree, task, prompt, evidenceDir, budget, sessionId }) {
  const role = fs.readFileSync(path.join(qaDir(root), 'claude', 'QA-ROLE.md'), 'utf8')
  return [
    '-p', prompt,
    '--plugin-dir', 'qa/claude/plugin',
    '--agents', 'qa/claude/agents.json',
    '--settings', 'qa/claude/settings.qa.json',
    '--setting-sources', 'project,local',
    '--append-system-prompt', role,
    '--add-dir', evidenceDir,
    '--permission-mode', 'dontAsk',
    '--permission-prompts', 'none',
    '--output-format', 'stream-json',
    '--verbose',
    '--include-hook-events',
    '--max-budget-usd', String(budget),
    '--session-id', sessionId,
  ]
}

export function runClaudeSession({
  root,
  worktree,
  task,
  plan,
  taskDir,
  env,
  budget = 5,
  timeoutMinutes = 45,
  log = () => {},
}) {
  const sessionEvidenceDir = path.join(worktree, 'qa', 'reports', 'agent-tasks', task.taskId)
  const promptEvidenceDir = path.posix.join('qa', 'reports', 'agent-tasks', task.taskId)
  const prompt = buildTaskPrompt({ root, task, plan, taskDir, evidenceDir: promptEvidenceDir })
  const sessionId = uuid()
  const claudeDir = ensureDir(path.join(taskDir, 'claude'))
  const streamFile = path.join(claudeDir, 'stream.jsonl')
  const stderrFile = path.join(claudeDir, 'stderr.log')
  const args = claudeArgs({ root, worktree, task, prompt, evidenceDir: sessionEvidenceDir, budget, sessionId })

  fs.writeFileSync(path.join(claudeDir, 'prompt.md'), prompt)
  fs.writeFileSync(path.join(claudeDir, 'args.json'), JSON.stringify(args.map((item) => item.length > 200 ? item.slice(0, 200) + '…' : item), null, 2) + '\n')

  return new Promise((resolve) => {
    const child = spawn('claude', args, {
      cwd: worktree,
      env: {
        ...process.env,
        ...env,
        RWA_QA_TASK_ID: task.taskId,
        RWA_QA_APP_SHA: task.appSha,
        RWA_QA_HARNESS_SHA: task.harnessSha || task.appSha,
        RWA_QA_EVIDENCE_DIR: sessionEvidenceDir,
        RWA_QA_STORE: path.join(root, 'qa', 'manager', 'data', 'store.json'),
        RWA_QA_WORKTREE: worktree,
      },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    fs.writeFileSync(path.join(claudeDir, 'pid'), String(child.pid) + '\n')
    const stream = fs.createWriteStream(streamFile, { flags: 'a' })
    const stderr = fs.createWriteStream(stderrFile, { flags: 'a' })
    let buffer = ''
    let session = sessionId
    let costUsd = 0
    let turns = 0
    let resultType = ''
    let timedOut = false
    let lastOutput = ''

    const timer = setTimeout(() => {
      timedOut = true
      log('会话超时，停止：' + task.taskId)
      try { process.kill(-child.pid, 'SIGTERM') } catch { try { child.kill('SIGTERM') } catch { /* ignore */ } }
    }, Math.max(1, timeoutMinutes) * 60 * 1000)

    child.stdout.on('data', (chunk) => {
      const text = chunk.toString()
      lastOutput = (lastOutput + text).slice(-4000)
      stream.write(text)
      buffer += text
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (!line) continue
        try {
          const event = JSON.parse(line)
          if (event.type === 'system' && event.session_id) session = event.session_id
          if (event.type === 'result') {
            costUsd = Number(event.total_cost_usd || event.cost_usd || costUsd) || costUsd
            turns = Number(event.num_turns || turns) || turns
            resultType = String(event.subtype || event.result || '')
          }
        } catch {
          // 非 JSON 行忽略
        }
      }
    })
    child.stderr.on('data', (chunk) => { stderr.write(chunk) })
    child.on('error', (error) => {
      clearTimeout(timer)
      stream.end(); stderr.end()
      writeJson(path.join(claudeDir, 'result.json'), { error: error.message })
      resolve({ exitCode: -1, timedOut, sessionId: session, costUsd, turns, resultType, error: error.message })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      stream.end(); stderr.end()
      try { fs.rmSync(path.join(claudeDir, 'pid'), { force: true }) } catch { /* ignore */ }
      const result = { exitCode: code, timedOut, sessionId: session, costUsd, turns, resultType, at: new Date().toISOString(), lastOutput }
      writeJson(path.join(claudeDir, 'result.json'), result)
      resolve(result)
    })
  })
}

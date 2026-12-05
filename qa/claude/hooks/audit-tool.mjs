#!/usr/bin/env node
/**
 * PostToolUse 审计：把每次工具调用追加到 tool-audit.jsonl。
 * 永远退出 0，不影响工具结果。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

function hash(value) {
  try {
    return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16)
  } catch {
    return ''
  }
}

try {
  const raw = fs.readFileSync(0, 'utf8')
  const input = raw.trim() ? JSON.parse(raw) : {}
  const cwd = path.resolve(input.cwd || process.cwd())
  const dir = process.env.RWA_QA_EVIDENCE_DIR
    ? path.resolve(process.env.RWA_QA_EVIDENCE_DIR)
    : path.join(cwd, 'qa', 'reports', 'agent-tasks', '_unbound')
  fs.mkdirSync(dir, { recursive: true })
  fs.appendFileSync(path.join(dir, 'tool-audit.jsonl'), JSON.stringify({
    at: new Date().toISOString(),
    event: 'PostToolUse',
    sessionId: input.session_id || '',
    tool: input.tool_name || '',
    inputHash: hash(JSON.stringify(input.tool_input || {})),
    cwd,
  }) + '\n')
} catch {
  // 审计失败不影响会话
}
process.exit(0)

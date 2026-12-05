#!/usr/bin/env node
/**
 * PreToolUse 守卫：QA Claude Code 只能写证据/草案，不能改业务代码或测试代码。
 *
 * 用法：node guard-paths.mjs <write|bash|secret>
 * 约定：退出码 0 放行；退出码 2 阻断，原因写 stderr。
 * 输入：Claude Code 通过 stdin 传入的 hook JSON。
 */
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

const MODE = process.argv[2] || ''

function fail(message) {
  process.stderr.write(String(message || '操作被拒绝') + '\n')
  process.exit(2)
}

function readInput() {
  try {
    const raw = fs.readFileSync(0, 'utf8')
    if (!raw.trim()) return {}
    return JSON.parse(raw)
  } catch (error) {
    return { __parseError: error.message }
  }
}

function findRepoRoot(start) {
  let dir = path.resolve(start || process.cwd())
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) return path.resolve(start || process.cwd())
    dir = parent
  }
}

function isInside(child, parent) {
  const rel = path.relative(parent, child)
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))
}

function realOrSelf(file) {
  try {
    return fs.realpathSync.native(file)
  } catch {
    try {
      const parent = realOrSelf(path.dirname(file))
      return path.join(parent, path.basename(file))
    } catch {
      return path.resolve(file)
    }
  }
}

function allowedWriteRoots(repoRoot) {
  const roots = [
    path.join(repoRoot, 'qa', 'reports', 'agent-tasks'),
    path.join(repoRoot, 'qa', 'drafts'),
    path.join(repoRoot, 'qa', 'handoff'),
  ]
  const evidence = process.env.RWA_QA_EVIDENCE_DIR
  if (evidence) roots.push(path.resolve(evidence))
  const extra = process.env.RWA_QA_ALLOWED_WRITE_ROOTS
  if (extra) {
    for (const item of extra.split(path.delimiter)) {
      if (item.trim()) roots.push(path.resolve(item.trim()))
    }
  }
  return roots.map(realOrSelf)
}

function audit(repoRoot, entry) {
  try {
    const dir = process.env.RWA_QA_EVIDENCE_DIR
      ? path.resolve(process.env.RWA_QA_EVIDENCE_DIR)
      : path.join(repoRoot, 'qa', 'reports', 'agent-tasks', '_unbound')
    fs.mkdirSync(dir, { recursive: true })
    fs.appendFileSync(path.join(dir, 'tool-audit.jsonl'), JSON.stringify({
      at: new Date().toISOString(),
      ...entry,
    }) + '\n')
  } catch {
    // 审计失败不影响主流程
  }
}

function hash(value) {
  try {
    return crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, 16)
  } catch {
    return ''
  }
}

const input = readInput()
if (input.__parseError) fail('hook 输入无法解析：' + input.__parseError)

const cwd = path.resolve(input.cwd || process.cwd())
const repoRoot = findRepoRoot(cwd)
const tool = String(input.tool_name || '')
const toolInput = input.tool_input || {}

function checkWriteTarget(rawPath, label) {
  if (!rawPath) fail(label + '缺少目标路径，拒绝')
  const target = realOrSelf(path.resolve(cwd, String(rawPath)))
  const roots = allowedWriteRoots(repoRoot)
  const ok = roots.some((root) => isInside(target, root))
  if (!ok) {
    audit(repoRoot, { tool, decision: 'deny', reason: 'write-outside-allowed', target, inputHash: hash(JSON.stringify(toolInput)) })
    fail('禁止写入：' + target + '\nQA 只能写 qa/reports/agent-tasks、qa/drafts、qa/handoff 或 RWA_QA_EVIDENCE_DIR。')
  }
  audit(repoRoot, { tool, decision: 'allow', reason: 'write-allowed', target, inputHash: hash(JSON.stringify(toolInput)) })
}

function secretTargets(rawPath) {
  if (!rawPath) return false
  const value = String(rawPath)
  const base = path.basename(value)
  if (base === '.env' || base.startsWith('.env.')) return true
  if (base.endsWith('.pem') || base.endsWith('.key') || base === 'id_rsa') return true
  return false
}

if (MODE === 'write') {
  if (!['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) process.exit(0)
  const target = toolInput.file_path || toolInput.path || toolInput.notebook_path
  checkWriteTarget(target, tool)
  process.exit(0)
}

if (MODE === 'secret') {
  if (tool === 'Read') {
    const target = toolInput.file_path || toolInput.path
    const resolved = target ? path.resolve(cwd, String(target)) : ''
    if (secretTargets(resolved)) {
      audit(repoRoot, { tool, decision: 'deny', reason: 'secret-read', target: resolved })
      fail('禁止读取密钥/环境文件：' + resolved)
    }
  }
  if (tool === 'Grep' || tool === 'Glob') {
    const target = toolInput.path || ''
    const pattern = toolInput.pattern || toolInput.glob || ''
    if (secretTargets(target) || /(^|[\\/])\.env(\.|$)/.test(String(pattern))) {
      audit(repoRoot, { tool, decision: 'deny', reason: 'secret-search', target: String(target || pattern) })
      fail('禁止在密钥/环境文件上搜索或展开。')
    }
  }
  process.exit(0)
}

if (MODE === 'bash') {
  if (tool !== 'Bash') process.exit(0)
  const command = String(toolInput.command || '')
  if (!command.trim()) process.exit(0)

  const forbidden = [
    { re: /\bgit\s+(push|commit|reset|checkout|switch|restore|clean|stash|apply|am|rebase|cherry-pick|config)\b/i, why: '禁止改动 Git 状态（由编排器负责）' },
    { re: /\bgit\s+branch\s+(-D|-d|--delete)\b/i, why: '禁止删除分支' },
    { re: /\b(chmod|chown|chgrp)\b/i, why: '禁止修改权限/属主' },
    { re: /\b(rm|rmdir|unlink|truncate|dd)\b/i, why: '禁止删除或截断文件' },
    { re: /\bsudo\b/i, why: '禁止 sudo' },
    { re: /\b(mysql|mysqldump|mariadb|psql|sqlite3)\b/i, why: '禁止绕过应用直连数据库' },
    { re: /\b(curl|wget|nc|ncat|ssh|scp|rsync|ftp|telnet)\b/i, why: '禁止网络传输/远程访问' },
    { re: /\b(pm2|docker|kubectl|systemctl|launchctl)\b/i, why: '禁止操作宿主服务' },
    { re: /\b(npm\s+(install|i|add)|yarn\s+add|pnpm\s+add|pip3?\s+install)\b/i, why: '禁止安装依赖' },
    { re: /\b(sed|perl)\s+-[a-zA-Z]*i/i, why: '禁止原地编辑文件' },
    { re: /\b(python3?|node)\s+(-c|--eval|-e)\b/i, why: '禁止内联脚本写文件' },
    { re: /\b(bash|sh|zsh)\s+-c\b/i, why: '禁止嵌套 shell' },
    { re: /\bfind\b[^\n]*\s(-delete|-exec\s+(rm|mv|cp|chmod))\b/i, why: '禁止 find 删除/改写' },
    { re: /\bxargs\b[^\n]*\b(rm|mv|cp|chmod)\b/i, why: '禁止 xargs 改写' },
  ]
  for (const rule of forbidden) {
    if (rule.re.test(command)) {
      audit(repoRoot, { tool, decision: 'deny', reason: rule.why, commandHash: hash(command) })
      fail(rule.why + '：' + command)
    }
  }

  // 重定向/tee 的目标必须在允许写入目录内。
  const roots = allowedWriteRoots(repoRoot)
  const targets = []
  const redirect = /(?:^|[^>\d&])>{1,2}\s*(['"]?)([^\s'";|&]+)\1/g
  let match
  while ((match = redirect.exec(command)) !== null) {
    const target = match[2]
    if (target === '/dev/null' || target === '&1' || target === '&2') continue
    targets.push(target)
  }
  const tee = /\btee\b([^\n|;]*)/g
  while ((match = tee.exec(command)) !== null) {
    for (const part of match[1].split(/\s+/)) {
      if (part && !part.startsWith('-')) targets.push(part)
    }
  }
  for (const raw of targets) {
    const target = realOrSelf(path.resolve(cwd, raw.replace(/^['"]|['"]$/g, '')))
    if (!roots.some((root) => isInside(target, root))) {
      audit(repoRoot, { tool, decision: 'deny', reason: 'redirect-outside-allowed', target, commandHash: hash(command) })
      fail('禁止写入：' + target + '（只允许 qa/reports/agent-tasks、qa/drafts、qa/handoff）')
    }
  }

  // cp/mv 的目标参数
  const copy = /\b(cp|mv|install)\b([^\n|;]*)/g
  while ((match = copy.exec(command)) !== null) {
    const parts = match[2].split(/\s+/).filter((item) => item && !item.startsWith('-'))
    if (parts.length >= 2) {
      const dest = realOrSelf(path.resolve(cwd, parts[parts.length - 1]))
      if (!roots.some((root) => isInside(dest, root))) {
        audit(repoRoot, { tool, decision: 'deny', reason: 'copy-destination-outside-allowed', target: dest, commandHash: hash(command) })
        fail('禁止写入：' + dest + '（cp/mv 目标必须在允许目录内）')
      }
    }
  }

  audit(repoRoot, { tool, decision: 'allow', reason: 'bash-allowed', commandHash: hash(command) })
  process.exit(0)
}

process.exit(0)

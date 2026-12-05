#!/usr/bin/env node
/**
 * 从 plugin/agents/*.md 生成 --agents 所需的 JSON 文件。
 *
 *   node qa/claude/scripts/build-agents.mjs
 *   node qa/claude/scripts/build-agents.mjs --check
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const claudeDir = path.resolve(here, '..')
const agentsDir = path.join(claudeDir, 'plugin', 'agents')
const outputFile = path.join(claudeDir, 'agents.json')

function parseFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/)
  if (!match) return { meta: {}, body: text }
  const meta = {}
  for (const line of match[1].split(/\r?\n/)) {
    const item = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/)
    if (item) meta[item[1]] = item[2].trim()
  }
  return { meta, body: match[2].trim() }
}

const files = fs.readdirSync(agentsDir).filter((name) => name.endsWith('.md')).sort()
if (!files.length) {
  console.error('没有找到 agent 定义：' + agentsDir)
  process.exit(1)
}

const agents = {}
const problems = []
for (const file of files) {
  const text = fs.readFileSync(path.join(agentsDir, file), 'utf8')
  const { meta, body } = parseFrontmatter(text)
  const name = meta.name || file.replace(/\.md$/, '')
  if (!meta.description) problems.push(file + ' 缺少 description')
  if (!body) problems.push(file + ' 缺少正文 prompt')
  const entry = { description: meta.description || '', prompt: body }
  if (meta.tools) {
    const tools = meta.tools.split(',').map((item) => item.trim()).filter(Boolean)
    if (tools.length) entry.tools = tools
  }
  if (meta.model) entry.model = meta.model
  agents[name] = entry
}
if (problems.length) {
  console.error('Agent 定义有问题：\n- ' + problems.join('\n- '))
  process.exit(1)
}

// --agents 期望 { "<name>": { description, prompt, tools } }，不是 { agents: {...} }
const payload = JSON.stringify(agents, null, 2) + '\n'

if (process.argv.includes('--check')) {
  const current = fs.existsSync(outputFile) ? fs.readFileSync(outputFile, 'utf8') : ''
  if (current !== payload) {
    console.error('agents.json 不是最新，请运行：node qa/claude/scripts/build-agents.mjs')
    process.exit(1)
  }
  console.log('agents.json 已是最新（' + Object.keys(agents).length + ' 个 Agent）')
  process.exit(0)
}

fs.writeFileSync(outputFile, payload, 'utf8')
console.log('已生成 ' + path.relative(process.cwd(), outputFile) + '（' + Object.keys(agents).length + ' 个 Agent）')

import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
const hook = path.join(repoRoot, 'qa', 'claude', 'hooks', 'guard-paths.mjs')

function runHook(mode, payload, env = {}) {
  return spawnSync(process.execPath, [hook, mode], {
    cwd: repoRoot,
    input: JSON.stringify({ cwd: repoRoot, ...payload }),
    encoding: 'utf8',
    env: { ...process.env, RWA_QA_EVIDENCE_DIR: '', ...env },
  })
}

test('write：业务代码被拒绝', () => {
  const result = runHook('write', {
    tool_name: 'Edit',
    tool_input: { file_path: 'client/src/App.vue' },
  })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /禁止写入/)
})

test('write：测试代码被拒绝', () => {
  const result = runHook('write', {
    tool_name: 'Write',
    tool_input: { file_path: 'qa/tests/e2e/navigation.spec.js' },
  })
  assert.equal(result.status, 2)
})

test('write：证据目录放行', () => {
  const result = runHook('write', {
    tool_name: 'Write',
    tool_input: { file_path: 'qa/reports/agent-tasks/T-1/report.md' },
  })
  assert.equal(result.status, 0)
})

test('write：草案目录放行', () => {
  const result = runHook('write', {
    tool_name: 'Write',
    tool_input: { file_path: 'qa/drafts/M01-new-case.md' },
  })
  assert.equal(result.status, 0)
})

test('bash：重定向写业务代码被拒绝', () => {
  const result = runHook('bash', {
    tool_name: 'Bash',
    tool_input: { command: 'echo hacked > client/src/App.vue' },
  })
  assert.equal(result.status, 2)
  assert.match(result.stderr, /禁止写入/)
})

test('bash：直连数据库被拒绝', () => {
  const result = runHook('bash', {
    tool_name: 'Bash',
    tool_input: { command: 'mysql -u root -p rwa' },
  })
  assert.equal(result.status, 2)
})

test('bash：git 写操作被拒绝', () => {
  const result = runHook('bash', {
    tool_name: 'Bash',
    tool_input: { command: 'git checkout -- client/' },
  })
  assert.equal(result.status, 2)
})

test('bash：白名单脚本放行', () => {
  const result = runHook('bash', {
    tool_name: 'Bash',
    tool_input: { command: './qa/claude/bin/qa-agent health' },
  })
  assert.equal(result.status, 0)
})

test('bash：只读 git 放行', () => {
  const result = runHook('bash', {
    tool_name: 'Bash',
    tool_input: { command: 'git status --porcelain' },
  })
  assert.equal(result.status, 0)
})

test('secret：读取 .env.qa 被拒绝', () => {
  const result = runHook('secret', {
    tool_name: 'Read',
    tool_input: { file_path: 'qa/.env.qa' },
  })
  assert.equal(result.status, 2)
})

test('secret：读取普通文档放行', () => {
  const result = runHook('secret', {
    tool_name: 'Read',
    tool_input: { file_path: 'qa/README.md' },
  })
  assert.equal(result.status, 0)
})

test('write：证据目录由 RWA_QA_EVIDENCE_DIR 扩展', () => {
  const result = runHook('write', {
    tool_name: 'Write',
    tool_input: { file_path: 'qa/reports/agent-tasks/custom/run.json' },
  }, { RWA_QA_EVIDENCE_DIR: path.join(repoRoot, 'qa', 'reports', 'agent-tasks', 'custom') })
  assert.equal(result.status, 0)
})

import fs from 'node:fs'
import path from 'node:path'
import { git, isCommit } from './git.mjs'
import { qaWorktreePath } from './paths.mjs'

const DEPENDENCIES = [
  'node_modules',
  'client/node_modules',
  'server/node_modules',
  'qa/node_modules',
  'qa/plugin/node_modules',
  '.venv',
  'qa/.venv-qa',
  'docs',
]

const CLEAN_EXCLUDES = [
  'node_modules',
  '*/node_modules',
  '.venv',
  '.venv-qa',
  'qa/reports',
  'qa/.runtime',
  'reports',
  '.runtime',
]

export function listWorktrees(root) {
  const output = git(['worktree', 'list', '--porcelain'], { cwd: root }).stdout
  const items = []
  let current = null
  for (const line of output.split('\n')) {
    if (line.startsWith('worktree ')) {
      if (current) items.push(current)
      current = { path: line.slice('worktree '.length).trim() }
    } else if (line.startsWith('HEAD ') && current) {
      current.head = line.slice('HEAD '.length).trim()
    } else if (line.startsWith('branch ') && current) {
      current.branch = line.slice('branch '.length).trim()
    } else if (line === 'detached' && current) {
      current.detached = true
    }
  }
  if (current) items.push(current)
  return items
}

function assertSafeTarget(root, target) {
  const resolvedRoot = path.resolve(root)
  const resolvedTarget = path.resolve(target)
  if (resolvedRoot === resolvedTarget) throw new Error('QA Worktree 不能是主工作区')
  if (resolvedTarget.startsWith(resolvedRoot + path.sep)) throw new Error('QA Worktree 不能放在主工作区内部')
}

export function ensureDependencies(worktree, root) {
  const created = []
  for (const relative of DEPENDENCIES) {
    const source = path.join(root, relative)
    const target = path.join(worktree, relative)
    if (!fs.existsSync(source)) continue
    if (fs.existsSync(target) || isSymlink(target)) continue
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.symlinkSync(source, target, 'dir')
    created.push(relative)
  }
  return created
}

function isSymlink(file) {
  try {
    return fs.lstatSync(file).isSymbolicLink()
  } catch {
    return false
  }
}

export function ensureWorktree({ root, sha, target = qaWorktreePath(root), log = () => {} }) {
  if (!isCommit(root, sha)) throw new Error('commit 不存在或不是完整 SHA：' + sha)
  assertSafeTarget(root, target)
  const exists = fs.existsSync(path.join(target, '.git'))
  if (!exists) {
    fs.mkdirSync(path.dirname(target), { recursive: true })
    log('创建 Worktree：' + target)
    git(['worktree', 'add', '--detach', target, sha], { cwd: root })
  } else {
    const known = listWorktrees(root).some((item) => path.resolve(item.path) === path.resolve(target))
    if (!known) throw new Error('目标目录存在但不是本仓库的 worktree：' + target)
    log('重置 Worktree 到 ' + sha)
    const excludes = CLEAN_EXCLUDES.flatMap((item) => ['-e', item])
    // 先清理上一轮遗留的未跟踪文件，否则 checkout 会被 reports/isolation.json 之类挡住。
    git(['clean', '-ffd', ...excludes], { cwd: target })
    git(['checkout', '-f', '--detach', sha], { cwd: target })
    git(['reset', '--hard'], { cwd: target })
  }
  const created = ensureDependencies(target, root)
  if (linkAgentTasks(target, root)) created.push('qa/reports/agent-tasks')
  if (created.length) log('创建依赖软链：' + created.join(', '))
  return { path: target, sha, dependencies: created }
}

export function removeWorktree({ root, target = qaWorktreePath(root), force = true }) {
  if (!fs.existsSync(target)) return { removed: false, reason: 'not-found' }
  const known = listWorktrees(root).some((item) => path.resolve(item.path) === path.resolve(target))
  if (!known) throw new Error('目标目录不是本仓库的 worktree：' + target)
  git(['worktree', 'remove', ...(force ? ['--force'] : []), target], { cwd: root })
  return { removed: true, path: target }
}

export function worktreeStatus(root, target = qaWorktreePath(root)) {
  const known = listWorktrees(root).find((item) => path.resolve(item.path) === path.resolve(target))
  if (!known) return { exists: false, path: target }
  return { exists: true, path: target, head: known.head, branch: known.branch || '', detached: Boolean(known.detached) }
}

/** 让 QA 会话的 qa/reports/agent-tasks 指向主工作区，避免证据目录在项目外导致写入被拒。 */
function linkAgentTasks(worktree, root) {
  const source = path.join(root, 'qa', 'reports', 'agent-tasks')
  const target = path.join(worktree, 'qa', 'reports', 'agent-tasks')
  fs.mkdirSync(source, { recursive: true })
  try {
    const stat = fs.lstatSync(target)
    if (stat.isSymbolicLink()) {
      const current = fs.readlinkSync(target)
      if (path.resolve(path.dirname(target), current) === path.resolve(source)) return false
      fs.unlinkSync(target)
    } else if (stat.isDirectory()) {
      for (const name of fs.readdirSync(target)) {
        const from = path.join(target, name)
        const to = path.join(source, name)
        if (!fs.existsSync(to)) fs.cpSync(from, to, { recursive: true })
      }
      fs.rmSync(target, { recursive: true, force: true })
    }
  } catch {
    // 目标不存在，直接建软链
  }
  fs.mkdirSync(path.dirname(target), { recursive: true })
  fs.symlinkSync(source, target, 'dir')
  return true
}

import path from 'node:path'
import fs from 'node:fs'

export function findRepoRoot(start = process.cwd()) {
  let dir = path.resolve(start)
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) throw new Error('不在 Git 仓库内：' + start)
    dir = parent
  }
}

export function repoRoot() {
  return findRepoRoot(process.cwd())
}

export function qaDir(root = repoRoot()) {
  return path.join(root, 'qa')
}

export function qaWorktreePath(root = repoRoot()) {
  return process.env.RWA_QA_WORKTREE || path.join(path.dirname(root), 'rwa-agent-qa')
}

export function evidenceRoot(root = repoRoot()) {
  return process.env.RWA_QA_EVIDENCE_ROOT || path.join(qaDir(root), 'reports', 'agent-tasks')
}

export function taskEvidenceDir(root, taskId) {
  return path.join(evidenceRoot(root), taskId)
}

export function storePath(root = repoRoot()) {
  return process.env.RWA_QA_STORE || path.join(qaDir(root), 'manager', 'data', 'store.json')
}

export function lockPath(root = repoRoot()) {
  return path.join(qaDir(root), '.runtime', 'orchestrator.lock')
}

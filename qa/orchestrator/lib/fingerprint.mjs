import crypto from 'node:crypto'
import { git } from './git.mjs'

export const BUSINESS_PATHS = ['client', 'server', 'agent', 'sql', 'knowledge', 'app.py']

function sha256(text) {
  return crypto.createHash('sha256').update(String(text)).digest('hex')
}

export function dirtyPaths(worktree) {
  const result = git(['status', '--porcelain', '--', ...BUSINESS_PATHS], { cwd: worktree })
  return result.stdout.split('\n').map((line) => line.trimEnd()).filter(Boolean)
}

export function computeFingerprint(worktree) {
  const appSha = git(['rev-parse', 'HEAD'], { cwd: worktree }).stdout.trim()
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: worktree }).stdout.trim()
  const tree = git(['ls-tree', '-r', '--full-tree', 'HEAD', '--', ...BUSINESS_PATHS], { cwd: worktree }).stdout
  const dirty = dirtyPaths(worktree)
  return {
    appSha,
    branch,
    detached: branch === 'HEAD',
    dirty: dirty.length > 0,
    dirtyPaths: dirty,
    businessTreeHash: sha256(tree),
    recordedAt: new Date().toISOString(),
  }
}

export function compareFingerprints(before, after) {
  const reasons = []
  if (!before || !after) return { same: false, reasons: ['缺少指纹'] }
  if (before.appSha !== after.appSha) reasons.push('HEAD 变化：' + before.appSha + ' → ' + after.appSha)
  if (before.businessTreeHash !== after.businessTreeHash) reasons.push('业务树哈希变化')
  if (before.dirty !== after.dirty) reasons.push('工作区脏状态变化：' + before.dirty + ' → ' + after.dirty)
  if (JSON.stringify(before.dirtyPaths) !== JSON.stringify(after.dirtyPaths)) {
    reasons.push('业务路径变更集合不同')
  }
  return { same: reasons.length === 0, reasons }
}

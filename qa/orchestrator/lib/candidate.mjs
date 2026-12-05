import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { git } from './git.mjs'
import { qaDir } from './paths.mjs'

const BUSINESS_PATHS = ['client', 'server', 'agent', 'sql', 'knowledge', 'app.py']

/**
 * 从当前工作区创建一个不改变分支/索引的候选快照提交。
 * 用途：被测版本尚未正式提交时，仍能给出稳定的 40 位 SHA 并隔离测试。
 */
export function createSnapshotCandidate(root, { modules = [], note = '' } = {}) {
  const head = git(['rev-parse', 'HEAD'], { cwd: root }).stdout.trim()
  const indexFile = path.join(os.tmpdir(), 'rwa-qa-index-' + process.pid + '-' + Date.now())
  const env = { GIT_INDEX_FILE: indexFile }
  try {
    git(['read-tree', 'HEAD'], { cwd: root, env })
    git(['add', '-A', '--', '.'], { cwd: root, env })
    const tree = git(['write-tree'], { cwd: root, env }).stdout.trim()
    const message = 'QA candidate snapshot\n\n' + (note || 'created from working tree') + '\n'
    const commit = git(['commit-tree', tree, '-p', head, '-m', message], { cwd: root, env }).stdout.trim()
    git(['update-ref', 'refs/qa/candidates/' + commit, commit], { cwd: root })
    const changed = git(['diff', '--name-status', head, commit, '--', ...BUSINESS_PATHS], { cwd: root }).stdout
      .split('\n').filter(Boolean).map((line) => {
        const [status, ...rest] = line.split('\t')
        return { status, path: rest.join('\t') }
      })
    const record = {
      candidateId: 'CAND-' + commit.slice(0, 12),
      appSha: commit,
      parent: head,
      branch: git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root }).stdout.trim(),
      changedModules: modules,
      changedPaths: changed.map((item) => item.path),
      changes: changed,
      note,
      createdAt: new Date().toISOString(),
      source: 'working-tree-snapshot',
    }
    const dir = path.join(qaDir(root), 'reports', 'candidates')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, commit + '.json'), JSON.stringify(record, null, 2) + '\n')
    return record
  } finally {
    fs.rmSync(indexFile, { force: true })
  }
}

export function readCandidate(root, candidateIdOrSha) {
  const value = String(candidateIdOrSha || '')
  const dir = path.join(qaDir(root), 'reports', 'candidates')
  let sha = value.startsWith('CAND-') ? value.slice('CAND-'.length) : value
  if (sha.length < 40) {
    // 允许短 SHA：从候选目录或 Git 中补齐
    const result = git(['rev-parse', '--verify', sha + '^{commit}'], { cwd: root, allowFail: true })
    if (!result.ok) return null
    sha = result.stdout.trim()
  }
  const file = path.join(dir, sha + '.json')
  if (!fs.existsSync(file)) return { candidateId: 'CAND-' + sha.slice(0, 12), appSha: sha, changedPaths: [], source: 'sha' }
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

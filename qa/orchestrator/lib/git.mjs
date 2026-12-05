import { spawnSync } from 'node:child_process'

export function git(args, { cwd, allowFail = false, timeout = 30000, env = {} } = {}) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', timeout, env: { ...process.env, ...env } })
  if (result.error) {
    if (allowFail) return { ok: false, status: -1, stdout: '', stderr: String(result.error.message) }
    throw new Error('git ' + args.join(' ') + ' 失败：' + result.error.message)
  }
  const ok = result.status === 0
  if (!ok && !allowFail) {
    throw new Error('git ' + args.join(' ') + ' 失败（' + result.status + '）：' + String(result.stderr || '').trim())
  }
  return { ok, status: result.status, stdout: String(result.stdout || ''), stderr: String(result.stderr || '') }
}

export function fullSha(cwd) {
  return git(['rev-parse', 'HEAD'], { cwd }).stdout.trim()
}

export function shortSha(cwd) {
  return git(['rev-parse', '--short', 'HEAD'], { cwd }).stdout.trim()
}

export function isCommit(cwd, sha) {
  if (!/^[0-9a-f]{40}$/i.test(String(sha || ''))) return false
  return git(['cat-file', '-e', sha + '^{commit}'], { cwd, allowFail: true }).ok
}

export function branchOf(cwd) {
  return git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd }).stdout.trim()
}

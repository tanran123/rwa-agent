import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

/** 跨进程任务锁：同一时间只允许一个 QA 任务。 */
export function acquireLock(file, { timeoutMs = 5000, staleMs = 60 * 60 * 1000 } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const token = process.pid + '-' + Date.now() + '-' + crypto.randomBytes(4).toString('hex')
  const started = Date.now()
  for (;;) {
    try {
      const fd = fs.openSync(file, 'wx')
      fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, token, at: new Date().toISOString() }))
      fs.closeSync(fd)
      return { token, file, release: () => releaseLock(file, token) }
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        const stat = fs.statSync(file)
        if (Date.now() - stat.mtimeMs > staleMs) {
          fs.unlinkSync(file)
          continue
        }
      } catch {
        // retry
      }
      if (Date.now() - started > timeoutMs) {
        throw new Error('另一个 QA 任务正在运行（锁：' + file + '）')
      }
      const until = Date.now() + 100
      while (Date.now() < until) { /* spin */ }
    }
  }
}

export function releaseLock(file, token) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (data.token === token) fs.unlinkSync(file)
  } catch {
    // 锁已被释放或替换
  }
}

export function lockInfo(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'

export function now() {
  return new Date().toISOString()
}

export function uuid() {
  return crypto.randomUUID()
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

export function loadEnvFile(file) {
  const out = {}
  if (!file || !fs.existsSync(file)) return out
  for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
    const text = line.trim()
    if (!text || text.startsWith('#')) continue
    const index = text.indexOf('=')
    if (index <= 0) continue
    const key = text.slice(0, index).trim()
    let value = text.slice(index + 1).trim()
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1)
    }
    out[key] = value
  }
  return out
}

export function writeJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n')
}

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

export function relativeTo(root, file) {
  const rel = path.relative(root, file)
  return rel.startsWith('..') ? file : rel
}

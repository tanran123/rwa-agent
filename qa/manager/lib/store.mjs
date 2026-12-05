/**
 * RWA QA Manager · 存储层
 *
 * 单文件 JSON 存储，保证：
 *  - 数据不依赖会话上下文（PRD 16 章要求）；
 *  - 写入原子（先写临时文件再 rename）；
 *  - 结构可读、可 diff、可入版本库。
 */

import fs from 'node:fs'
import path from 'node:path'

const EMPTY = {
  schemaVersion: 1,
  project: null,
  modules: [],
  requirements: [],
  requirementVersions: [],
  testpoints: [],
  cases: [],
  runs: [],
  changes: [],
  counters: {},
}

export function storePath(root) {
  return path.join(root, 'data', 'store.json')
}

export function load(root) {
  const file = storePath(root)
  if (!fs.existsSync(file)) return structuredClone(EMPTY)
  return JSON.parse(fs.readFileSync(file, 'utf8'))
}

export function save(root, data) {
  const file = storePath(root)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.tmp'
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n')
  fs.renameSync(tmp, file)
  return file
}

export function nextId(data, kind, prefix) {
  const n = (data.counters[kind] || 0) + 1
  data.counters[kind] = n
  return prefix + String(n).padStart(3, '0')
}

export function now() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19)
}

export function requireProject(data) {
  if (!data.project) {
    throw new Error('尚未初始化：先运行 `node cli.mjs init`')
  }
  return data.project
}

export function findById(list, id) {
  return list.find((item) => item.id === id)
}

export function mustFind(list, id, label) {
  const hit = findById(list, id)
  if (!hit) throw new Error(label + ' 不存在：' + id)
  return hit
}

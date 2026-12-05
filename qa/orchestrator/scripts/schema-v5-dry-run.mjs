#!/usr/bin/env node
/**
 * 编排器数据集合 dry-run。
 *
 * 说明：DSH 插件 0.7.0-p1.13 的 store schemaVersion 固定为 4。
 * 为兼容已安装插件，本迁移不改 schemaVersion，只增加：
 *   - orchestratorSchemaVersion = 5
 *   - qaTasks / qaTaskEvents / defects 三个增量集合
 */
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot, qaDir } from '../lib/paths.mjs'
import { loadStore } from '../../plugin/src/store.mjs'

const root = repoRoot()
const store = loadStore(root)
const before = {
  schemaVersion: store.schemaVersion,
  orchestratorSchemaVersion: store.orchestratorSchemaVersion || 0,
  qaTasks: (store.qaTasks || []).length,
  qaTaskEvents: (store.qaTaskEvents || []).length,
  defects: (store.defects || []).length,
}
const after = {
  schemaVersion: store.schemaVersion,
  orchestratorSchemaVersion: 5,
  qaTasks: before.qaTasks,
  qaTaskEvents: before.qaTaskEvents,
  defects: before.defects,
}
const report = {
  at: new Date().toISOString(),
  store: process.env.RWA_QA_STORE || path.join(qaDir(root), 'manager', 'data', 'store.json'),
  before,
  after,
  changes: [
    before.orchestratorSchemaVersion === 5 ? '' : '设置 orchestratorSchemaVersion=5',
    Array.isArray(store.qaTasks) ? '' : '新增 qaTasks[]',
    Array.isArray(store.qaTaskEvents) ? '' : '新增 qaTaskEvents[]',
    Array.isArray(store.defects) ? '' : '新增 defects[]',
  ].filter(Boolean),
}
const dir = path.join(qaDir(root), 'reports')
fs.mkdirSync(dir, { recursive: true })
fs.writeFileSync(path.join(dir, 'schema-v5-dry-run.json'), JSON.stringify(report, null, 2) + '\n')
fs.writeFileSync(path.join(dir, 'schema-v5-dry-run.md'),
  '# 编排器集合迁移 dry-run\n\n```json\n' + JSON.stringify(report, null, 2) + '\n```\n')
console.log(JSON.stringify(report, null, 2))

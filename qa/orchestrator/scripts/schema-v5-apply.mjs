#!/usr/bin/env node
/**
 * 应用编排器增量集合（--yes 才执行）。写 store 前自动备份。
 */
import { repoRoot } from '../lib/paths.mjs'
import { mutateStore } from '../../plugin/src/store.mjs'

const root = repoRoot()
if (!process.argv.includes('--yes')) {
  console.error('拒绝执行：需要 --yes。先运行 schema-v5-dry-run.mjs 查看变更。')
  process.exit(2)
}

const result = await mutateStore(root, (store) => {
  const added = []
  if (Number(store.orchestratorSchemaVersion) !== 5) {
    store.orchestratorSchemaVersion = 5
    added.push('orchestratorSchemaVersion=5')
  }
  for (const key of ['qaTasks', 'qaTaskEvents', 'defects']) {
    if (!Array.isArray(store[key])) {
      store[key] = []
      added.push(key + '[]')
    }
  }
  return { added, counts: { qaTasks: store.qaTasks.length, qaTaskEvents: store.qaTaskEvents.length, defects: store.defects.length } }
}, { source: 'orchestrator', actor: 'orchestrator', action: 'schema_v5_apply' })

console.log(JSON.stringify(result, null, 2))

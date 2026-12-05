import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readRawStore } from '../src/store-maintenance.mjs'
import { planV4Migration, V4_ARRAYS } from '../src/schema-v4.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const raw = readRawStore(root)
const plan = planV4Migration(raw.data)
const after = readRawStore(root)
if (after.sha256 !== raw.sha256) throw new Error('dry-run changed store.json; refusing')

const lines = []
lines.push('# schema v4 dry-run')
lines.push('')
lines.push('| 项 | 值 |')
lines.push('| --- | --- |')
lines.push('| 时间 | ' + plan.at + ' |')
lines.push('| Store | `' + raw.file + '` |')
lines.push('| 迁移前 SHA-256 | `' + raw.sha256 + '` |')
lines.push('| 迁移后 SHA-256 | `' + after.sha256 + '` |')
lines.push('| schema | ' + plan.fromSchemaVersion + ' → ' + plan.toSchemaVersion + ' |')
lines.push('| 业务指纹 | `' + plan.businessFingerprintBefore + '` → `' + plan.businessFingerprintAfter + '` |')
lines.push('| 业务字段变化 | ' + (plan.businessChanged ? '**YES（拒绝）**' : 'NO') + ' |')
lines.push('| 是否写盘 | 否（dry-run） |')
lines.push('')
lines.push('## 新增顶层字段')
lines.push('')
lines.push(plan.addedArrays.length ? plan.addedArrays.map((key) => '- `' + key + '`').join('\n') : '- 无')
lines.push('')
lines.push('## 计数')
lines.push('')
lines.push('| 实体 | 迁移前 | 迁移后 |')
lines.push('| --- | ---: | ---: |')
for (const key of Object.keys(plan.countsBefore)) {
  lines.push('| ' + key + ' | ' + plan.countsBefore[key] + ' | ' + plan.countsAfter[key] + ' |')
}
lines.push('')
lines.push('## 警告')
lines.push('')
lines.push(plan.warnings.length ? plan.warnings.map((item) => '- ' + item).join('\n') : '- 无')
lines.push('')
lines.push('## 结论')
lines.push('')
lines.push(plan.businessChanged
  ? '业务指纹发生变化，禁止迁移。'
  : '只增加 P1 索引/元数据集合；未改需求、测试点、案例内容。')
lines.push('')
lines.push('本次 dry-run 未写 `store.json`。')
const reportPath = path.join(root, 'qa', 'reports', 'schema-v4-dry-run.md')
fs.writeFileSync(reportPath, lines.join('\n') + '\n', 'utf8')

const migrationDir = path.join(root, 'qa', 'manager', 'data', 'migrations')
fs.mkdirSync(migrationDir, { recursive: true })
const summary = { ...plan }
delete summary.nextStore
const jsonPath = path.join(migrationDir, new Date().toISOString().replace(/[:.]/g, '-') + '-schema-v4-dry-run.json')
fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2) + '\n', 'utf8')

console.log(JSON.stringify({
  ok: !plan.businessChanged,
  schema: plan.fromSchemaVersion + ' -> ' + plan.toSchemaVersion,
  addedArrays: plan.addedArrays,
  businessChanged: plan.businessChanged,
  storeUnchanged: after.sha256 === raw.sha256,
  reportPath,
  jsonPath,
}, null, 2))

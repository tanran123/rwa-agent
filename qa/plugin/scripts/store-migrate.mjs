import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  applyMigration,
  backupStore,
  planMigration,
  readRawStore,
  storePath,
  TARGET_SCHEMA_VERSION,
  verifyStore,
} from '../src/store-maintenance.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))

function findRoot(start) {
  let dir = path.resolve(start)
  for (let i = 0; i < 8; i += 1) {
    if (fs.existsSync(path.join(dir, 'qa', 'manager', 'data', 'store.json'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  return ''
}

function args() {
  const out = { dryRun: true, yes: false, root: '', report: '' }
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (item === '--yes') out.yes = true
    else if (item === '--dry-run') out.dryRun = true
    else if (item === '--root') out.root = argv[++i] || ''
    else if (item === '--report') out.report = argv[++i] || ''
    else if (item === '--json') out.json = true
    else if (item === '--help') out.help = true
  }
  if (out.yes) out.dryRun = false
  return out
}

function line(label, value) {
  return String(label).padEnd(28) + String(value)
}

function report(plan, raw, backup, options, afterHash) {
  const lines = []
  lines.push('# RWA QA Store migration dry-run')
  lines.push('')
  lines.push('| 项 | 值 |')
  lines.push('| --- | --- |')
  lines.push('| 时间 | ' + plan.at + ' |')
  lines.push('| Store | `' + raw.file + '` |')
  lines.push('| 迁移前 SHA-256 | `' + raw.sha256 + '` |')
  lines.push('| 迁移后 SHA-256 | `' + afterHash + '` |')
  lines.push('| schema | ' + plan.fromSchemaVersion + ' → ' + plan.toSchemaVersion + ' |')
  lines.push('| 备份 | `' + backup.file + '` |')
  lines.push('| 备份 SHA-256 | `' + backup.sha256 + '` |')
  lines.push('| 业务指纹 | `' + plan.businessFingerprintBefore + '` → `' + plan.businessFingerprintAfter + '` |')
  lines.push('| 业务字段变化 | ' + (plan.businessChanged ? '**YES（拒绝）**' : 'NO') + ' |')
  lines.push('| 是否写盘 | ' + (options.dryRun ? '否（dry-run）' : '是（已执行）') + ' |')
  lines.push('')
  lines.push('## 新增顶层字段')
  lines.push('')
  lines.push(plan.addedArrays.length ? plan.addedArrays.map((item) => '- `' + item + '`').join('\n') : '- 无')
  lines.push('')
  lines.push('## 实体计数')
  lines.push('')
  lines.push('| 实体 | 迁移前 | 迁移后 |')
  lines.push('| --- | ---: | ---: |')
  for (const key of Object.keys(plan.countsBefore)) {
    lines.push('| ' + key + ' | ' + plan.countsBefore[key] + ' | ' + plan.countsAfter[key] + ' |')
  }
  lines.push('')
  lines.push('## 新增元数据')
  lines.push('')
  lines.push('- version: requirements=' + plan.versionAdded.requirements + ', testpoints=' + plan.versionAdded.testpoints + ', cases=' + plan.versionAdded.cases)
  lines.push('- updatedAt: requirements=' + plan.updatedAtAdded.requirements + ', testpoints=' + plan.updatedAtAdded.testpoints + ', cases=' + plan.updatedAtAdded.cases)
  lines.push('- LEGACY_UNVERIFIED: requirements=' + plan.legacy.requirements.length + ', testpoints=' + plan.legacy.testpoints.length + ', cases=' + plan.legacy.cases.length)
  lines.push('')
  lines.push('## 已批准但无审批记录的实体')
  lines.push('')
  for (const [type, ids] of Object.entries(plan.legacy)) {
    lines.push('### ' + type)
    lines.push('')
    lines.push(ids.length ? ids.map((id) => '- `' + id + '`').join('\n') : '- 无')
    lines.push('')
  }
  lines.push('## 警告')
  lines.push('')
  lines.push(plan.warnings.length ? plan.warnings.map((item) => '- ' + item).join('\n') : '- 无')
  lines.push('')
  lines.push('## 结论')
  lines.push('')
  lines.push(plan.businessChanged
    ? '业务指纹发生变化，**禁止执行**；请检查迁移代码。'
    : '业务指纹未变化；本次只增加 schema/版本/确认状态元数据。')
  lines.push('')
  lines.push(options.dryRun
    ? '本次为 dry-run，`store.json` 未写盘。确认后再执行 `node scripts/store-migrate.mjs --yes`。'
    : '本次已写盘，并保留迁移前备份。')
  return lines.join('\n') + '\n'
}

async function main() {
  const options = args()
  if (options.help) {
    console.log('Usage: node scripts/store-migrate.mjs [--dry-run|--yes] [--root <repo>] [--report <file>] [--json]')
    return
  }
  const root = path.resolve(options.root || findRoot(process.cwd()) || findRoot(here) || process.cwd())
  const raw = readRawStore(root)
  const backup = backupStore(root, { reason: options.dryRun ? 'pre-migration-dry-run' : 'pre-migration' })
  const plan = planMigration(raw.data, { at: new Date().toISOString() })
  const afterHash = readRawStore(root).sha256
  if (afterHash !== raw.sha256) throw new Error('dry-run changed store.json; refusing to continue')

  const reportPath = path.resolve(options.report || path.join(root, 'qa', 'reports', 'store-migration-0.6.0-a-dry-run.md'))
  fs.mkdirSync(path.dirname(reportPath), { recursive: true })
  fs.writeFileSync(reportPath, report(plan, raw, backup, options, afterHash), 'utf8')
  const migrationDir = path.join(root, 'qa', 'manager', 'data', 'migrations')
  fs.mkdirSync(migrationDir, { recursive: true })
  const summary = { ...plan }
  delete summary.nextStore
  const jsonPath = path.join(migrationDir, new Date().toISOString().replace(/[:.]/g, '-') + (options.dryRun ? '-dry-run' : '-applied') + '.json')
  fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2) + '\n', 'utf8')

  console.log('RWA QA store migration ' + (options.dryRun ? 'dry-run' : 'apply'))
  console.log(line('store', raw.file))
  console.log(line('schema', plan.fromSchemaVersion + ' -> ' + plan.toSchemaVersion))
  console.log(line('backup', backup.file))
  console.log(line('added arrays', plan.addedArrays.join(', ') || '(none)'))
  console.log(line('cases', plan.countsBefore.cases))
  console.log(line('approvals', plan.countsBefore.approvals))
  console.log(line('caseVersions', plan.countsBefore.caseVersions))
  console.log(line('legacy unverified', plan.legacy.requirements.length + plan.legacy.testpoints.length + plan.legacy.cases.length))
  console.log(line('business changed', plan.businessChanged ? 'YES' : 'NO'))
  console.log(line('store unchanged', afterHash === raw.sha256 ? 'YES' : 'NO'))
  console.log(line('report', reportPath))
  console.log(line('json', jsonPath))
  if (options.json) console.log(JSON.stringify(summary, null, 2))

  if (plan.businessChanged) {
    console.error('Refusing: business fingerprint changed')
    process.exitCode = 2
    return
  }
  if (!options.dryRun) {
    const applied = applyMigration(root, plan, { expectedSha256: raw.sha256, backup })
    const verified = verifyStore(root)
    if (!verified.ok) throw new Error('post-migration verify failed: ' + verified.issues.join('; '))
    console.log(line('applied', applied.file))
    console.log(line('new schema', applied.schemaVersion))
    console.log(line('new sha256', applied.sha256))
    console.log(line('verify', verified.ok ? 'OK' : 'FAILED'))
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})

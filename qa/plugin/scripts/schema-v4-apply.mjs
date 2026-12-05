import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readRawStore, verifyStore } from '../src/store-maintenance.mjs'
import { applyV4Migration, businessFingerprintV4, planV4Migration } from '../src/schema-v4.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const yes = process.argv.includes('--yes')
const raw = readRawStore(root)
const plan = planV4Migration(raw.data)
if (plan.businessChanged) throw new Error('business fingerprint changed; refusing')
console.log(JSON.stringify({
  mode: yes ? 'apply' : 'dry-run',
  from: plan.fromSchemaVersion,
  to: plan.toSchemaVersion,
  addedArrays: plan.addedArrays,
  businessChanged: plan.businessChanged,
  counts: plan.countsAfter,
}, null, 2))
if (!yes) {
  console.log('dry-run only; pass --yes to apply')
  process.exit(0)
}
const applied = await applyV4Migration(root, { expectedSha256: raw.sha256 })
const verified = verifyStore(root)
const after = readRawStore(root)
const lines = [
  '# schema v4 applied',
  '',
  '| 项 | 值 |',
  '| --- | --- |',
  '| schema | ' + plan.fromSchemaVersion + ' → ' + plan.toSchemaVersion + ' |',
  '| backup | `' + applied.backup.file + '` |',
  '| pre SHA-256 | `' + raw.sha256 + '` |',
  '| post SHA-256 | `' + after.sha256 + '` |',
  '| business fingerprint | `' + businessFingerprintV4(after.data) + '` |',
  '| verify | ' + (verified.ok ? 'OK' : 'FAILED: ' + verified.issues.join('; ')) + ' |',
  '| added arrays | ' + plan.addedArrays.join(', ') + ' |',
  '',
  '本次只增加 P1 集合，未改需求/测试点/案例内容。',
]
const report = path.join(root, 'qa', 'reports', 'schema-v4-applied.md')
fs.writeFileSync(report, lines.join('\n') + '\n', 'utf8')
console.log(JSON.stringify({ applied, verify: verified, report }, null, 2))

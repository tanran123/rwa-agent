import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { backupStore, listBackups, restoreBackup, verifyStore } from '../src/store-maintenance.mjs'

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
  const out = { list: false, backup: false, verify: false, restore: '', to: '', reason: 'manual', root: '' }
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (item === '--list') out.list = true
    else if (item === '--backup') out.backup = true
    else if (item === '--verify') out.verify = true
    else if (item === '--restore') out.restore = argv[++i] || ''
    else if (item === '--to') out.to = argv[++i] || ''
    else if (item === '--reason') out.reason = argv[++i] || 'manual'
    else if (item === '--root') out.root = argv[++i] || ''
    else if (item === '--help') out.help = true
  }
  return out
}

function line(label, value) {
  return String(label).padEnd(22) + String(value)
}

function main() {
  const options = args()
  if (options.help) {
    console.log('Usage: node scripts/store-backup.mjs [--list|--backup|--verify|--restore <id> [--to <file>]] [--root <repo>]')
    return
  }
  const root = path.resolve(options.root || findRoot(process.cwd()) || findRoot(here) || process.cwd())
  if (options.list) {
    const rows = listBackups(root)
    console.log('backups: ' + rows.length)
    for (const row of rows) console.log(row.backupId + '  ' + row.sha256 + '  schema=' + row.schemaVersion + '  ' + row.createdAt)
    return
  }
  if (options.verify) {
    const result = verifyStore(root)
    console.log(JSON.stringify(result, null, 2))
    if (!result.ok) process.exitCode = 2
    return
  }
  if (options.restore) {
    const result = restoreBackup(root, options.restore, { targetFile: options.to })
    console.log(JSON.stringify(result, null, 2))
    return
  }
  if (options.backup) {
    const result = backupStore(root, { reason: options.reason })
    console.log(JSON.stringify(result, null, 2))
    return
  }
  console.log('Choose --list, --backup, --verify or --restore <id>. Use --help for usage.')
  process.exitCode = 1
}

main()

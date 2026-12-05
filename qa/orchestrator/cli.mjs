#!/usr/bin/env node
/**
 * RWA QA Task Orchestrator CLI。
 *
 * Phase 1：doctor / fingerprint / worktree
 * Phase 2：candidate / task / defect / regression
 */
import fs from 'node:fs'
import path from 'node:path'
import { repoRoot, qaWorktreePath, evidenceRoot, taskEvidenceDir, lockPath } from './lib/paths.mjs'
import { computeFingerprint } from './lib/fingerprint.mjs'
import { ensureWorktree, worktreeStatus, removeWorktree } from './lib/worktree.mjs'
import { runDoctor } from './lib/doctor.mjs'

function usage() {
  console.log(`用法：node qa/orchestrator/cli.mjs <命令> [选项]

  doctor [--json] [--repair]                 环境与配置自检
  fingerprint [--worktree <path>] [--json]   记录业务树指纹
  worktree ensure --sha <40位SHA> [--path <path>]
  worktree status [--path <path>]
  worktree remove [--path <path>]

  candidate create --sha <SHA> [--module M01,M03] [--note "..."]
  task create --goal "..." [--module M01] [--candidate CAND-...] [--sha <SHA>] [--autonomy A1] [--budget 5]
  task start <taskId> [--engine claude|deterministic]
  task status <taskId> [--json]
  task approve <taskId> --scope RUN|FORMAL_CONCLUSION --token <token>
  task cancel <taskId>
  task report <taskId>
  defect list [--status OPEN]
  defect show <defectId>
  defect close <defectId> --token <token>
  regression create --defect <defectId> --sha <SHA>
  help`)
}

function flag(args, name) {
  const index = args.indexOf(name)
  return index >= 0 ? args[index + 1] : ''
}

function has(args, name) {
  return args.includes(name)
}

async function main() {
  const argv = process.argv.slice(2)
  const command = argv[0] || 'help'
  const args = argv.slice(1)
  const root = repoRoot()

  if (command === 'help' || command === '--help' || command === '-h') {
    usage()
    return
  }

  if (command === 'doctor') {
    const report = await runDoctor({ root, repair: has(args, '--repair') })
    if (has(args, '--json')) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      for (const item of report.results) {
        console.log(item.status.padEnd(5) + ' ' + item.name.padEnd(18) + ' ' + item.detail)
      }
      console.log('\n结论：' + (report.ok ? '通过' : '存在失败项'))
    }
    process.exit(report.ok ? 0 : 1)
  }

  if (command === 'fingerprint') {
    const worktree = path.resolve(flag(args, '--worktree') || qaWorktreePath(root))
    if (!fs.existsSync(worktree)) throw new Error('Worktree 不存在：' + worktree)
    const fingerprint = computeFingerprint(worktree)
    if (has(args, '--json')) console.log(JSON.stringify(fingerprint, null, 2))
    else {
      console.log('appSha          ' + fingerprint.appSha)
      console.log('branch          ' + fingerprint.branch + (fingerprint.detached ? ' (detached)' : ''))
      console.log('dirty           ' + fingerprint.dirty)
      console.log('businessTreeHash' + ' ' + fingerprint.businessTreeHash)
      if (fingerprint.dirtyPaths.length) console.log('dirtyPaths      ' + fingerprint.dirtyPaths.join(', '))
    }
    process.exit(fingerprint.dirty ? 2 : 0)
  }

  if (command === 'worktree') {
    const sub = args[0] || ''
    const target = flag(args, '--path') || qaWorktreePath(root)
    if (sub === 'ensure') {
      const sha = flag(args, '--sha')
      if (!sha) throw new Error('worktree ensure 需要 --sha <40位SHA>')
      const result = ensureWorktree({ root, sha, target, log: (line) => console.error(line) })
      console.log(JSON.stringify(result, null, 2))
      return
    }
    if (sub === 'status') {
      console.log(JSON.stringify(worktreeStatus(root, target), null, 2))
      return
    }
    if (sub === 'remove') {
      console.log(JSON.stringify(removeWorktree({ root, target }), null, 2))
      return
    }
    throw new Error('未知 worktree 子命令：' + sub)
  }

  if (command === 'candidate') {
    const module = await import('./lib/tasks.mjs')
    return module.candidateCommand({ root, args })
  }

  if (command === 'task') {
    const module = await import('./lib/tasks.mjs')
    return module.taskCommand({ root, args })
  }

  if (command === 'defect') {
    const module = await import('./lib/defects.mjs')
    return module.defectCommand({ root, args })
  }

  if (command === 'regression') {
    const module = await import('./lib/defects.mjs')
    return module.regressionCommand({ root, args })
  }

  usage()
  process.exit(2)
}

main().catch((error) => {
  console.error('错误：' + (error.message || error))
  if (process.env.RWA_QA_DEBUG) console.error(error.stack)
  process.exit(1)
})

#!/usr/bin/env node
/**
 * RWA QA Manager · 命令行入口
 *
 * 覆盖 PRD 三个阶段的核心能力：
 *   Phase 1 需求 / 测试点 / 案例 / 追溯 / 覆盖缺口
 *   Phase 2 执行记录与证据索引（驱动现有 qa/ 自动化）
 *   Phase 3 Git 变更 → 影响分析 → 动态案例提案
 *
 * 用法：node cli.mjs <命令> [--参数 值]
 * 数据：qa/manager/data/store.json
 */

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { load, save, nextId, now, requireProject, findById, mustFind } from './lib/store.mjs'

const ROOT = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(ROOT, '..', '..')

const MODULES = [
  { id: 'M01', name: '监管规则配置', scope: '规则维护、版本、优先级、兜底' },
  { id: 'M02', name: '产品注册与产品配置', scope: '产品注册、产品属性及参数' },
  { id: 'M03', name: '产品标准字段配置', scope: '标准字段、类型、字典及字段组' },
  { id: 'M04', name: '字段映射', scope: '源字段识别、目标匹配、映射保存' },
  { id: 'M05', name: '资本充足率计算', scope: '暴露分类、风险权重、EAD、CRM、RWA' },
  { id: 'M06', name: '流动性规则配置', scope: 'LCR 参数、产品资格及计量规则' },
  { id: 'M07', name: 'HQLA 管理', scope: 'HQLA 分类、资格和折扣' },
  { id: 'M08', name: '流动性计量任务', scope: 'LCR 任务、计算和结果展示' },
  { id: 'M09', name: '智能体及分组生成向导', scope: 'Session、上下文、Proposal、Agent 工作流' },
  { id: 'M10', name: '跨模块集成及系统安全', scope: '端到端流程、权限和数据隔离' },
]

/** 文档模块 → PRD 模块 的映射（用于导入存量资产） */
const DOC_MODULE_MAP = {
  'module-01': 'M01',
  'module-02': 'M03',
  'module-03': 'M04',
}

/** 代码路径 → 业务模块（Phase 3 变更影响分析用） */
const PATH_MODULE_MAP = [
  { test: /^client\/src\/view\/config\/Exposure|ExposureOverview|exposureModel|exposureLanes/, module: 'M01' },
  { test: /^server\/src\/exposure/, module: 'M01' },
  { test: /^client\/src\/view\/config\/ProductConfigView|utils\/productCatalog/, module: 'M03' },
  { test: /^client\/src\/components\/FieldMappingWorkbench|components\/mapping\//, module: 'M04' },
  { test: /^server\/src\/ruleDocs\.js|server\/lib\/ruleset-validator\.cjs/, module: 'M01' },
  { test: /^server\/src\/refData\.js/, module: 'M04' },
  { test: /^agent\//, module: 'M09' },
]

function args() {
  const out = {}
  const rest = []
  const argv = process.argv.slice(2)
  for (let i = 0; i < argv.length; i += 1) {
    const item = argv[i]
    if (item.startsWith('--')) {
      const key = item.slice(2)
      const next = argv[i + 1]
      if (next && !next.startsWith('--')) {
        out[key] = next
        i += 1
      } else {
        out[key] = true
      }
    } else {
      rest.push(item)
    }
  }
  return { pos: rest, opt: out }
}

function open() {
  return { data: load(ROOT) }
}

function commit(data) {
  save(ROOT, data)
}

function print(title, rows) {
  console.log('\n' + title)
  if (!rows.length) {
    console.log('  （空）')
    return
  }
  rows.forEach((line) => console.log('  ' + line))
}

// ---------------------------------------------------------------- Phase 1

function cmdInit() {
  const { data } = open()
  data.project = {
    id: 'RWA',
    name: 'RWA 监管计量系统',
    path: REPO,
    defaultBranch: 'master',
    qaEnvironment: { frontend: 5174, koa: 8781, flask: 8767, database: 'rwa_qa' },
    createdAt: now(),
  }
  data.modules = MODULES.map((m) => ({ ...m, status: 'ACTIVE' }))
  commit(data)
  console.log('已初始化项目 ' + data.project.name)
  console.log('模块数：' + data.modules.length)
  console.log('数据文件：' + path.join(ROOT, 'data', 'store.json'))
}

/** 解析形如 `### TC-01 · 标题` / `### TC-01 标题 · P0` / `### SC-A1 · 标题` 的标题。 */
function parseHeadings(file, pattern) {
  const text = fs.readFileSync(file, 'utf8')
  const out = []
  for (const line of text.split('\n')) {
    const hit = line.match(pattern)
    if (!hit) continue
    let title = hit[2].trim()
    title = title.replace(/^·\s*/, '').replace(/\s+·\s+P\d\s*$/, '').trim()
    if (title) out.push({ id: hit[1], title })
  }
  return out
}

function cmdImportDocs() {
  const { data } = open()
  requireProject(data)
  const dir = path.join(REPO, 'qa', 'test-cases')
  let tpCount = 0
  let caseCount = 0

  const discover = (docModule, suffix) => {
    const files = fs.readdirSync(dir).filter((f) => f.startsWith(docModule) && f.endsWith(suffix))
    return files.length ? path.join(dir, files[0]) : ''
  }

  for (const [docModule, moduleId] of Object.entries(DOC_MODULE_MAP)) {
    const pointsFile = discover(docModule, '-test-points.md')
    const casesFile = discover(docModule, '-test-cases.md')

    // 每个模块先落一条业务需求（候选，未批准），保证测试点有需求依据
    const reqId = `${moduleId}-BR-001`
    if (!findById(data.requirements, reqId)) {
      const mod = mustFind(data.modules, moduleId, '模块')
      data.requirements.push({
        id: reqId,
        type: 'BR',
        title: `${mod.name} 业务需求（待梳理）`,
        module: moduleId,
        status: 'PROPOSED',
        version: 1,
        source: 'import-docs',
        businessReason: '存量测试资产导入时自动生成的候选需求，需人工确认后批准。',
        acceptanceCriteria: [],
        createdAt: now(),
      })
      data.requirementVersions.push({ reqId, version: 1, at: now(), reason: '导入生成', diff: 'initial' })
    }

    if (pointsFile && fs.existsSync(pointsFile)) {
      const points = parseHeadings(pointsFile, /^####\s+(TP-[0-9A-Za-z-]+)\s+(.+)$/)
      for (const point of points) {
        const scopedId = moduleId + '-' + point.id
        if (findById(data.testpoints, scopedId)) continue
        data.testpoints.push({
          id: scopedId,
          sourceId: point.id,
          module: moduleId,
          title: point.title,
          requirementIds: [reqId],
          dimension: 'BUSINESS_FLOW',
          priority: 'P1',
          status: 'PROPOSED',
          source: docModule,
          createdAt: now(),
        })
        tpCount += 1
      }
    }

    if (casesFile && fs.existsSync(casesFile)) {
      const cases = parseHeadings(casesFile, /^###\s+((?:TC|SC)-[0-9A-Za-z0-9-]+)\s+(.+)$/)
      for (const item of cases) {
        const scopedId = moduleId + '-' + item.id
        if (findById(data.cases, scopedId)) continue
        // 案例与测试点的关联：按"同模块已有测试点"留作待确认候选
        const siblings = data.testpoints.filter((tp) => tp.module === moduleId)
        data.cases.push({
          id: scopedId,
          sourceId: item.id,
          module: moduleId,
          title: item.title,
          requirementIds: [reqId],
          testpointIds: [],
          priority: 'P1',
          status: 'PROPOSED',
          automation: null,
          source: docModule,
          siblingTestpoints: siblings.map((tp) => tp.id),
          createdAt: now(),
        })
        caseCount += 1
      }
    }
  }

  commit(data)
  console.log(`导入完成：测试点 +${tpCount}，案例 +${caseCount}`)
  console.log('注意：需求与案例状态均为 PROPOSED，需人工批准后进入基线。')
}

function cmdReq(sub, opt) {
  const { data } = open()
  requireProject(data)
  if (sub === 'add') {
    if (!opt.title) throw new Error('缺少 --title')
    if (!opt.module) throw new Error('缺少 --module')
    mustFind(data.modules, opt.module, '模块')
    const id = nextId(data, 'req', opt.module + '-' + (opt.type || 'FR') + '-')
    data.requirements.push({
      id,
      type: opt.type || 'FR',
      title: opt.title,
      module: opt.module,
      status: 'DRAFT',
      version: 1,
      source: opt.source || 'manual',
      businessReason: opt.reason || '',
      acceptanceCriteria: [],
      createdAt: now(),
    })
    data.requirementVersions.push({ reqId: id, version: 1, at: now(), reason: '创建', diff: 'initial' })
    commit(data)
    console.log('已创建需求 ' + id)
    return
  }
  if (sub === 'list') {
    const rows = data.requirements
      .filter((r) => !opt.module || r.module === opt.module)
      .map((r) => `${r.id}  [${r.type}/${r.status}]  ${r.module}  ${r.title}`)
    print('需求清单（' + rows.length + '）', rows)
    return
  }
  if (sub === 'approve') {
    const req = mustFind(data.requirements, opt.id, '需求')
    req.status = 'APPROVED'
    req.version += 1
    data.requirementVersions.push({ reqId: req.id, version: req.version, at: now(), reason: opt.reason || '批准', diff: 'status -> APPROVED' })
    commit(data)
    console.log('已批准需求 ' + req.id + '（版本 ' + req.version + '）')
    return
  }
  throw new Error('未知子命令：req ' + sub)
}

function cmdTp(sub, opt) {
  const { data } = open()
  requireProject(data)
  if (sub === 'list') {
    const rows = data.testpoints
      .filter((t) => !opt.module || t.module === opt.module)
      .map((t) => `${t.id}  [${t.status}]  ${t.module}  ${t.title}  需求=${t.requirementIds.join(',') || '无'}`)
    print('测试点清单（' + rows.length + '）', rows)
    return
  }
  if (sub === 'approve') {
    const tp = mustFind(data.testpoints, opt.id, '测试点')
    if (!tp.requirementIds.length) throw new Error('测试点没有关联需求，不能批准：' + tp.id)
    tp.status = 'APPROVED'
    commit(data)
    console.log('已批准测试点 ' + tp.id)
    return
  }
  throw new Error('未知子命令：tp ' + sub)
}

function cmdCase(sub, opt) {
  const { data } = open()
  requireProject(data)
  if (sub === 'list') {
    const rows = data.cases
      .filter((c) => !opt.module || c.module === opt.module)
      .map((c) => `${c.id}  [${c.status}]  ${c.module}  ${c.title}  自动化=${c.automation || '无'}`)
    print('案例清单（' + rows.length + '）', rows)
    return
  }
  if (sub === 'approve') {
    const item = mustFind(data.cases, opt.id, '案例')
    if (!item.requirementIds.length) throw new Error('案例没有关联需求，不能批准：' + item.id)
    item.status = 'APPROVED'
    commit(data)
    console.log('已批准案例 ' + item.id)
    return
  }
  if (sub === 'link') {
    const item = mustFind(data.cases, opt.case, '案例')
    const tp = mustFind(data.testpoints, opt.tp, '测试点')
    if (!item.testpointIds.includes(tp.id)) item.testpointIds.push(tp.id)
    commit(data)
    console.log('已关联 ' + item.id + ' ← ' + tp.id)
    return
  }
  if (sub === 'automate') {
    const item = mustFind(data.cases, opt.case, '案例')
    if (opt.file && !fs.existsSync(path.join(REPO, opt.file))) {
      throw new Error('自动化脚本不存在：' + opt.file)
    }
    item.automation = opt.file || item.automation
    item.status = 'AUTOMATED'
    commit(data)
    console.log('已登记自动化脚本：' + item.id + ' → ' + item.automation)
    return
  }
  throw new Error('未知子命令：case ' + sub)
}

function coverageReport(data) {
  const approvedReqs = data.requirements.filter((r) => r.status === 'APPROVED')
  const approvedTps = data.testpoints.filter((t) => t.status === 'APPROVED')
  const approvedCases = data.cases.filter((c) => c.status === 'APPROVED' || c.status === 'AUTOMATED')

  const gaps = []
  for (const req of approvedReqs) {
    const tps = approvedTps.filter((t) => t.requirementIds.includes(req.id))
    if (!tps.length) gaps.push({ kind: 'REQ_WITHOUT_TESTPOINT', id: req.id, detail: req.title })
  }
  for (const tp of approvedTps) {
    const cs = approvedCases.filter((c) => c.testpointIds.includes(tp.id))
    if (!cs.length) gaps.push({ kind: 'TESTPOINT_WITHOUT_CASE', id: tp.id, detail: tp.title })
  }
  for (const item of approvedCases) {
    if (!item.automation) gaps.push({ kind: 'CASE_WITHOUT_AUTOMATION', id: item.id, detail: item.title })
    else if (!fs.existsSync(path.join(REPO, item.automation))) {
      gaps.push({ kind: 'AUTOMATION_SCRIPT_MISSING', id: item.id, detail: item.automation })
    }
  }
  for (const mod of data.modules) {
    if (!data.cases.some((c) => c.module === mod.id)) {
      gaps.push({ kind: 'MODULE_WITHOUT_CASE', id: mod.id, detail: mod.name })
    }
  }
  return { approvedReqs, approvedTps, approvedCases, gaps }
}

function cmdTrace(opt) {
  const { data } = open()
  requireProject(data)
  const moduleId = opt.module
  const reqs = data.requirements.filter((r) => !moduleId || r.module === moduleId)
  console.log('\n追溯矩阵 · ' + (moduleId || '全部模块'))
  console.log('需求'.padEnd(18) + '测试点'.padEnd(16) + '案例'.padEnd(16) + '自动化')
  for (const req of reqs) {
    const tps = data.testpoints.filter((t) => t.requirementIds.includes(req.id))
    const cs = data.cases.filter((c) => c.requirementIds.includes(req.id))
    const auto = cs.filter((c) => c.automation).length
    console.log(
      (req.id + '[' + req.status[0] + ']').padEnd(18) +
      String(tps.length).padEnd(16) +
      String(cs.length).padEnd(16) +
      auto + '/' + cs.length
    )
  }
}

function cmdGaps(opt) {
  const { data } = open()
  requireProject(data)
  const { approvedReqs, approvedTps, approvedCases, gaps } = coverageReport(data)
  console.log('\n覆盖缺口（' + gaps.length + '）')
  if (!gaps.length) {
    console.log('  （无）')
  } else {
    for (const gap of gaps) console.log('  [' + gap.kind + '] ' + gap.id + '  ' + gap.detail)
  }
  console.log(
    '\n统计：已批准需求 ' + approvedReqs.length +
    ' · 已批准测试点 ' + approvedTps.length +
    ' · 有效案例 ' + approvedCases.length +
    ' · 其中已自动化 ' + approvedCases.filter((c) => c.automation).length
  )
  if (opt.json) fs.writeFileSync(path.join(ROOT, 'data', 'gaps.json'), JSON.stringify(gaps, null, 2))
}

// ---------------------------------------------------------------- Phase 2

function cmdRun(sub, opt) {
  const { data } = open()
  requireProject(data)
  if (sub === 'record') {
    const runId = 'RUN-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
    const run = {
      runId,
      planId: opt.plan || null,
      spec: opt.spec || null,
      status: opt.status || 'UNKNOWN',
      passed: Number(opt.passed || 0),
      failed: Number(opt.failed || 0),
      blocked: Number(opt.blocked || 0),
      evidence: opt.evidence || null,
      startedAt: opt.at || now(),
      recordedAt: now(),
    }
    data.runs.push(run)
    commit(data)
    console.log('已记录执行 ' + runId + '：' + run.status + '（通过 ' + run.passed + ' / 失败 ' + run.failed + '）')
    return
  }
  if (sub === 'list') {
    const rows = data.runs.slice(-20).map((r) => `${r.runId}  ${r.status}  pass=${r.passed} fail=${r.failed}  ${r.spec || ''}`)
    print('执行记录（最近 ' + rows.length + '）', rows)
    return
  }
  throw new Error('未知子命令：run ' + sub)
}

// ---------------------------------------------------------------- Phase 3

function gitDiff(base) {
  const out = execFileSync('git', ['diff', '--name-only', base || 'HEAD~1'], { cwd: REPO, encoding: 'utf8' })
  return out.split('\n').map((s) => s.trim()).filter(Boolean)
}

function cmdChange(sub, opt) {
  const { data } = open()
  requireProject(data)
  if (sub !== 'analyze') throw new Error('未知子命令：change ' + sub)

  const files = gitDiff(opt.base)
  const changeId = 'CHG-' + new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
  const affected = new Map()

  for (const file of files) {
    const rule = PATH_MODULE_MAP.find((r) => r.test.test(file))
    if (!rule) continue
    if (!affected.has(rule.module)) affected.set(rule.module, [])
    affected.get(rule.module).push(file)
  }

  const proposals = []
  for (const [moduleId, moduleFiles] of affected) {
    const cases = data.cases.filter((c) => c.module === moduleId)
    const automated = cases.filter((c) => c.automation)
    if (!cases.length) {
      proposals.push({ action: 'ADD', module: moduleId, reason: '该模块无任何案例，变更无法被覆盖' })
    } else if (!automated.length) {
      proposals.push({ action: 'ADD', module: moduleId, reason: '该模块有案例但没有自动化脚本，变更只能人工回归' })
    } else {
      proposals.push({ action: 'KEEP', module: moduleId, reason: '已有自动化案例，建议直接回归：' + automated.map((c) => c.id).join(', ') })
    }
  }

  const change = {
    changeId,
    base: opt.base || 'HEAD~1',
    at: now(),
    totalFiles: files.length,
    affectedModules: [...affected.keys()],
    files: Object.fromEntries(affected),
    proposals,
  }
  data.changes.push(change)
  commit(data)

  console.log('\n变更分析 ' + changeId + '（base=' + change.base + '）')
  console.log('变更文件 ' + files.length + ' 个，命中业务模块 ' + affected.size + ' 个')
  for (const [moduleId, list] of affected) {
    console.log('  ' + moduleId + '：' + list.length + ' 个文件')
    list.slice(0, 3).forEach((f) => console.log('      ' + f))
    if (list.length > 3) console.log('      … 另 ' + (list.length - 3) + ' 个')
  }
  console.log('\n动态提案')
  for (const p of proposals) console.log('  [' + p.action + '] ' + p.module + ' — ' + p.reason)
  if (!proposals.length) console.log('  （本次变更未命中已知业务模块，需人工确认影响面）')
}

// ---------------------------------------------------------------- 报告

function cmdReport() {
  const { data } = open()
  requireProject(data)
  const { approvedReqs, approvedTps, approvedCases, gaps } = coverageReport(data)
  const lines = []
  lines.push('# RWA QA Manager 质量报告')
  lines.push('')
  lines.push('生成时间：' + now())
  lines.push('')
  lines.push('| 指标 | 数值 |')
  lines.push('| --- | --- |')
  lines.push('| 业务模块 | ' + data.modules.length + ' |')
  lines.push('| 需求总数 | ' + data.requirements.length + ' |')
  lines.push('| 已批准需求 | ' + approvedReqs.length + ' |')
  lines.push('| 测试点总数 | ' + data.testpoints.length + ' |')
  lines.push('| 已批准测试点 | ' + approvedTps.length + ' |')
  lines.push('| 案例总数 | ' + data.cases.length + ' |')
  lines.push('| 有效案例 | ' + approvedCases.length + ' |')
  lines.push('| 已自动化案例 | ' + approvedCases.filter((c) => c.automation).length + ' |')
  lines.push('| 覆盖缺口 | ' + gaps.length + ' |')
  lines.push('')
  lines.push('## 覆盖缺口')
  lines.push('')
  if (!gaps.length) lines.push('- 无')
  else gaps.forEach((g) => lines.push('- [' + g.kind + '] ' + g.id + ' ' + g.detail))
  const file = path.join(ROOT, 'data', 'quality-report.md')
  fs.writeFileSync(file, lines.join('\n') + '\n')
  console.log('报告已生成：' + file)
}

// ---------------------------------------------------------------- 分发

function main() {
  const { pos, opt } = args()
  const [cmd, sub] = pos
  try {
    switch (cmd) {
      case 'init': return cmdInit()
      case 'import-docs': return cmdImportDocs()
      case 'req': return cmdReq(sub, opt)
      case 'tp': return cmdTp(sub, opt)
      case 'case': return cmdCase(sub, opt)
      case 'trace': return cmdTrace(opt)
      case 'gaps': return cmdGaps(opt)
      case 'run': return cmdRun(sub, opt)
      case 'change': return cmdChange(sub, opt)
      case 'report': return cmdReport()
      default:
        console.log('RWA QA Manager · 命令')
        console.log('  init                      初始化项目与模块')
        console.log('  import-docs               导入 qa/test-cases 下的存量测试点与案例')
        console.log('  req add|list|approve      需求管理')
        console.log('  tp list|approve           测试点管理')
        console.log('  case list|approve|link|automate  案例管理')
        console.log('  trace [--module M01]      追溯矩阵')
        console.log('  gaps [--json]             覆盖缺口')
        console.log('  run record|list           执行记录')
        console.log('  change analyze [--base X] 变更影响分析')
        console.log('  report                    生成质量报告')
    }
  } catch (err) {
    console.error('错误：' + err.message)
    process.exitCode = 1
  }
}

main()

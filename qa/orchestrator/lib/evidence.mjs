import fs from 'node:fs'
import path from 'node:path'
import { ensureDir, writeJson, now } from './util.mjs'

export function taskDir(root, task) {
  return path.resolve(root, task.evidenceDir)
}

export function ensureTaskEvidence(root, task) {
  const dir = taskDir(root, task)
  ensureDir(dir)
  ensureDir(path.join(dir, 'cases'))
  ensureDir(path.join(dir, 'claude'))
  return dir
}

export function writePlan(dir, plan) {
  writeJson(path.join(dir, 'plan.json'), plan)
  const lines = [
    '# 测试计划 · ' + plan.module,
    '',
    '- 模式：' + plan.mode,
    '- 自主等级：' + plan.level,
    '- 正式基线：' + (plan.baselineId || '无'),
    '- 生成时间：' + plan.generatedAt,
    '',
    '## 选中案例（' + plan.selected.length + '）',
    '',
    '| 案例 | 风险 | 版本 | 原因 |',
    '| --- | --- | --- | --- |',
    ...plan.selected.map((item) => '| ' + item.caseId + ' | ' + (item.riskLevel || '-') + ' | ' + item.caseVersion + ' | ' + item.reason + ' |'),
    '',
    '## 排除案例（' + plan.excluded.length + '）',
    '',
    '| 案例 | 原因 |',
    '| --- | --- |',
    ...plan.excluded.map((item) => '| ' + item.caseId + ' | ' + item.reason + ' |'),
    '',
    '## 覆盖',
    '',
    '- 测试点：' + plan.coverage.testpoints + '，已覆盖：' + plan.coverage.covered + '，缺口：' + plan.coverage.missing,
    '',
  ]
  fs.writeFileSync(path.join(dir, 'plan.md'), lines.join('\n'))
}

export function findCaseResult(caseDir) {
  if (!fs.existsSync(caseDir)) return null
  const runs = fs.readdirSync(caseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(caseDir, entry.name, 'case.json'))
    .filter((file) => fs.existsSync(file))
  if (!runs.length) return null
  const records = runs.map((file) => {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')) } catch { return null }
  }).filter(Boolean)
  records.sort((a, b) => String(b.recordedAt).localeCompare(String(a.recordedAt)))
  return records[0] || null
}

function walkCaseRecords(dir, depth = 0, out = []) {
  if (depth > 4 || !fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkCaseRecords(full, depth + 1, out)
    else if (entry.name === 'case.json') {
      try { out.push(JSON.parse(fs.readFileSync(full, 'utf8'))) } catch { /* ignore broken evidence */ }
    }
  }
  return out
}

export function collectCaseResults(root, task, plan) {
  const dir = taskDir(root, task)
  const byCase = new Map()
  for (const record of walkCaseRecords(dir)) {
    if (!record.caseId) continue
    const current = byCase.get(record.caseId)
    if (!current || String(record.recordedAt || '').localeCompare(String(current.recordedAt || '')) > 0) {
      byCase.set(record.caseId, record)
    }
  }
  return plan.selected.map((item) => {
    const result = byCase.get(item.caseId) || null
    return {
      caseId: item.caseId,
      title: item.title,
      expected: true,
      status: result ? result.status : 'NOT_VERIFIED',
      runId: result ? result.runId : '',
      evidence: result ? result.evidence : path.join(dir, 'cases', item.caseId),
      note: result ? (result.note || '') : '没有找到执行证据',
      recordedAt: result ? result.recordedAt : '',
    }
  })
}

export function writeSummary(dir, summary) {
  writeJson(path.join(dir, 'summary.json'), summary)
}

export function writeReport(dir, task, plan, results, summary, fingerprints) {
  const lines = [
    '# QA 任务报告 · ' + task.taskId,
    '',
    '| 项 | 内容 |',
    '| --- | --- |',
    '| 目标 | ' + task.goal.replace(/\|/g, '/') + ' |',
    '| 模块 | ' + task.module + ' |',
    '| 被测版本 appSha | `' + (task.appSha || '') + '` |',
    '| 测试工程 harnessSha | `' + (task.harnessSha || task.appSha || '') + '` |',
    '| 模式 | ' + plan.mode + ' |',
    '| 自主等级 | ' + task.autonomyLevel + ' |',
    '| 开始 | ' + (task.startedAt || '') + ' |',
    '| 结束 | ' + (summary.finishedAt || now()) + ' |',
    '| 结论 | **' + summary.state + '**' + (summary.formal ? '（正式）' : '（非正式）') + ' |',
    '',
    '## 计划',
    '',
    '- 选中：' + plan.selected.length + '，排除：' + plan.excluded.length,
    '- 正式基线：' + (plan.baselineId || '无'),
    '- 覆盖：测试点 ' + plan.coverage.testpoints + '，已覆盖 ' + plan.coverage.covered + '，缺口 ' + plan.coverage.missing,
    '',
    '### 选中案例',
    '',
    '| 案例 | 风险 | 版本 |',
    '| --- | --- | --- |',
    ...plan.selected.map((item) => '| ' + item.caseId + ' | ' + (item.riskLevel || '-') + ' | ' + item.caseVersion + ' |'),
    '',
    '### 排除案例',
    '',
    '| 案例 | 原因 |',
    '| --- | --- |',
    ...plan.excluded.map((item) => '| ' + item.caseId + ' | ' + item.reason + ' |'),
    '',
    '## 执行结果',
    '',
    '| 案例 | 状态 | runId | 证据 |',
    '| --- | --- | --- | --- |',
    ...results.map((item) => '| ' + item.caseId + ' | ' + item.status + ' | ' + (item.runId || '-') + ' | ' + (item.evidence || '-') + ' |'),
    '',
    '## 汇总',
    '',
    JSON.stringify(summary.counts, null, 2),
    '',
    '## 指纹',
    '',
    '- 开始：`' + (fingerprints.start.appSha || '') + '` / `' + (fingerprints.start.businessTreeHash || '') + '`',
    '- 结束：`' + (fingerprints.end.appSha || '') + '` / `' + (fingerprints.end.businessTreeHash || '') + '`',
    '- 一致：' + (fingerprints.same ? '是' : '否 — ' + fingerprints.reasons.join('；')),
    '',
    '## 剩余风险与未覆盖',
    '',
    ...(summary.risks || []).map((item) => '- ' + item),
    '',
    '## 业务口径',
    '',
    '- 测试目标：' + task.goal.replace(/\|/g, '/'),
    '- 模块：' + task.module,
    '- 模式：' + plan.mode + (plan.mode === 'formal' ? '（正式）' : '（日常检查，非正式）'),
    '- 业务人员阅读版：' + (fs.existsSync(path.join(dir, 'business-report.md')) ? '`business-report.md`' : '未生成（本次为编排器确定性执行）'),
    '- 逐条用例的前置/步骤/预期：见 `qa/test-cases/` 对应模块文档，或 `business-report.md`。',
    '',
    '## 执行过程',
    '',
    '- 环境：' + JSON.stringify(task.environment || {}),
    '- 开始：' + (task.startedAt || ''),
    '- 结束：' + (summary.finishedAt || ''),
    '- 引擎：' + (summary.engine || 'deterministic'),
    '- 证据目录：' + task.evidenceDir,
    '',
    '> 本报告由编排器按真实执行证据汇总；未执行/无证据的案例一律记为 NOT_VERIFIED。',
    '',
  ]
  fs.writeFileSync(path.join(dir, 'report.md'), lines.join('\n'))
}

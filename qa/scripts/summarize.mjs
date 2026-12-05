/**
 * 汇总报告：把三/四套测试产物折算成可核对的状态。
 *
 * 六态：PASS / FAIL / PARTIAL / BLOCKED / NOT_VERIFIED，另单列 SKIPPED / XFAILED / TODO。
 * 聚合优先级：FAIL > BLOCKED > NOT_VERIFIED > PARTIAL > PASS。
 *
 * 三条硬规则（P0-03）：
 *  1. 只有"全部执行且全部通过"才是 PASS；
 *  2. 关键用例未通过 → 该套件 BLOCKED；
 *  3. 产物早于本轮起始（或缺本轮上下文）→ NOT_VERIFIED，旧报告不得冒充。
 */

import fs from "node:fs";
import path from "node:path";
import { env } from "../fixtures/env.js";
import { parsePlaywrightJson } from "./lib/parse-playwright.mjs";
import { parseJunit } from "./lib/parse-junit.mjs";
import { countCases, suiteState, aggregateState, incompleteRatio } from "./lib/status.mjs";
import { missingRequired } from "./lib/required.mjs";
import { readCurrentRun, isStale } from "./lib/run-context.mjs";

const reportsDir = path.resolve(process.cwd(), env.reportDir);
const selfTestAssumeFresh = process.argv.includes("--self-test-assume-fresh");
const liveAgent = env.liveAgent;

function escapeHtml(value) {
  return String(value == null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function readArtifact(name) {
  const file = path.join(reportsDir, name);
  if (!fs.existsSync(file)) return { exists: false, text: "", mtimeMs: 0 };
  const stat = fs.statSync(file);
  return { exists: true, text: fs.readFileSync(file, "utf8"), mtimeMs: stat.mtimeMs };
}

function toIso(ms) {
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : "";
}

/** 组装一个套件结论。所有降级都记录原因，便于在报告里解释"为什么不是 PASS"。 */
function buildSuite({ key, label, cases, reportAt, runStartMs, error }) {
  const counts = countCases(cases);
  const criticalMissing = missingRequired(cases, key, { liveAgent });
  const noRunContext = !Number.isFinite(runStartMs);
  const stale = !selfTestAssumeFresh && (noRunContext || isStale(reportAt, runStartMs));
  const staleReason = error
    ? error
    : noRunContext
      ? "缺少本轮运行上下文（未运行 npm test 或 .current-run.json 缺失）"
      : stale
        ? "报告早于本轮起始时间：" + (reportAt || "无时间戳")
        : "";
  const state = suiteState(counts, { criticalMissing, stale });
  return {
    suite: key,
    label,
    state,
    counts,
    skipRatio: incompleteRatio(counts),
    criticalMissing,
    stale,
    staleReason,
    reportAt: reportAt || "",
    notPassed: cases
      .filter((item) => item.status !== "passed")
      .slice(0, 60)
      .map((item) => ({ name: item.name, status: item.status, reason: item.reason || "" }))
  };
}

function emptySuite(key, label, error) {
  return buildSuite({ key, label, cases: [], reportAt: "", runStartMs: NaN, error });
}

function buildSections(runStartMs) {
  const sections = [];

  // ---- unit：纯函数自测，node:test junit ----
  const unit = readArtifact("unit.xml");
  if (!unit.exists) {
    sections.push(emptySuite("unit", "QA 自测（报告解析与状态机）", "缺少 unit.xml"));
  } else {
    const parsed = parseJunit(unit.text);
    sections.push(buildSuite({
      key: "unit",
      label: "QA 自测（报告解析与状态机）",
      cases: parsed.cases,
      reportAt: toIso(unit.mtimeMs),
      runStartMs,
      error: parsed.malformed ? "unit.xml 无法解析出用例" : ""
    }));
  }

  // ---- api：node:test junit（Koa / SSE / 会话）----
  const api = readArtifact("api.xml");
  if (!api.exists) {
    sections.push(emptySuite("api", "Node node:test / API & 会话 & SSE", "缺少 api.xml"));
  } else {
    const parsed = parseJunit(api.text);
    if (parsed.cases.length) {
      fs.writeFileSync(
        path.join(reportsDir, "api.json"),
        JSON.stringify({ at: new Date().toISOString(), tests: parsed.cases }, null, 2)
      );
    }
    sections.push(buildSuite({
      key: "api",
      label: "Node node:test / API & 会话 & SSE",
      cases: parsed.cases,
      reportAt: toIso(api.mtimeMs),
      runStartMs,
      error: parsed.malformed ? "api.xml 无法解析出用例" : ""
    }));
  }

  // ---- playwright：E2E ----
  const pw = readArtifact("playwright.json");
  if (!pw.exists) {
    sections.push(emptySuite("playwright", "Playwright E2E", "缺少 playwright.json"));
  } else {
    try {
      const parsed = parsePlaywrightJson(pw.text);
      sections.push(buildSuite({
        key: "playwright",
        label: "Playwright E2E",
        cases: parsed.cases,
        reportAt: parsed.startTime || toIso(pw.mtimeMs),
        runStartMs,
        error: parsed.errors.length ? "Playwright 报告含全局错误：" + parsed.errors.length + " 条" : ""
      }));
    } catch (err) {
      sections.push(emptySuite("playwright", "Playwright E2E", "playwright.json 解析失败：" + err.message));
    }
  }

  // ---- python：pytest junit ----
  const py = readArtifact("python.xml");
  if (!py.exists) {
    sections.push(emptySuite("python", "pytest / Python 纯逻辑与规则契约", "缺少 python.xml"));
  } else {
    const parsed = parseJunit(py.text);
    sections.push(buildSuite({
      key: "python",
      label: "pytest / Python 纯逻辑与规则契约",
      cases: parsed.cases,
      reportAt: parsed.timestamp || toIso(py.mtimeMs),
      runStartMs,
      error: parsed.malformed ? "python.xml 无法解析出用例" : ""
    }));
  }

  return sections;
}

const runContext = readCurrentRun(reportsDir);
const runStartMs = runContext ? Date.parse(runContext.startedAt) : NaN;
const sections = buildSections(runStartMs);

const totalCounts = sections.reduce((acc, item) => {
  for (const key of Object.keys(acc)) acc[key] += item.counts[key] || 0;
  return acc;
}, { total: 0, passed: 0, failed: 0, skipped: 0, todo: 0, xfailed: 0, blocked: 0, notVerified: 0 });

const overall = aggregateState(sections.map((item) => item.state));

const summary = {
  at: new Date().toISOString(),
  runId: runContext ? runContext.runId : "",
  startedAt: runContext ? runContext.startedAt : "",
  freshnessOverridden: selfTestAssumeFresh,
  environment: {
    web: env.webBase,
    api: env.apiBase,
    agent: env.agentBase,
    version: env.version,
    family: env.family,
    database: process.env.QA_MYSQL_DATABASE || "(未配置)",
    dbTests: env.dbTests,
    sessionTests: env.sessionTests,
    liveAgent: env.liveAgent
  },
  state: overall,
  counts: totalCounts,
  skipRatio: incompleteRatio(totalCounts),
  sections
};

fs.mkdirSync(reportsDir, { recursive: true });
fs.writeFileSync(path.join(reportsDir, "summary.json"), JSON.stringify(summary, null, 2));

const SUITE_LABEL = { unit: "QA 自测", api: "Node API/SSE", playwright: "E2E", python: "pytest" };
const rows = sections.map((item) => {
  const c = item.counts;
  return `
  <tr class="${item.state.toLowerCase()}">
    <td>${escapeHtml(item.label)}</td>
    <td>${escapeHtml(item.state)}</td>
    <td>${c.total}</td>
    <td>${c.passed}</td>
    <td>${c.failed}</td>
    <td>${c.skipped}</td>
    <td>${c.xfailed}</td>
    <td>${c.todo}</td>
    <td>${c.blocked + c.notVerified}</td>
  </tr>`;
}).join("");

const details = sections
  .filter((item) => item.state !== "PASS")
  .map((item) => {
    const missing = item.criticalMissing.length
      ? `<p><b>关键用例未通过：</b>${escapeHtml(item.criticalMissing.join("；"))}</p>`
      : "";
    const reason = item.staleReason ? `<p><b>降级原因：</b>${escapeHtml(item.staleReason)}</p>` : "";
    const list = item.notPassed.length
      ? `<ul>${item.notPassed.slice(0, 20).map((row) =>
          `<li>${escapeHtml(row.status)} · ${escapeHtml(row.name)}${row.reason ? " — " + escapeHtml(row.reason.slice(0, 120)) : ""}</li>`
        ).join("")}</ul>`
      : "";
    return `<section><h2>${escapeHtml(item.label)} — ${escapeHtml(item.state)}</h2>${reason}${missing}${list}</section>`;
  })
  .join("");

const html = `<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><title>RWA QA Summary</title>
<style>
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;margin:32px;color:#0f172a}
h1{font-size:22px}h2{font-size:15px;margin:22px 0 6px}
table{border-collapse:collapse;width:100%;max-width:1080px}
th,td{border-bottom:1px solid #e2e8f0;padding:9px;text-align:left;font-size:13px}
th{background:#f8fafc;color:#64748b}
.pass td:nth-child(2){color:#0f5132;font-weight:700}
.fail td:nth-child(2){color:#be123c;font-weight:700}
.blocked td:nth-child(2){color:#b54708;font-weight:700}
.partial td:nth-child(2){color:#1d4ed8;font-weight:700}
.not_verified td:nth-child(2){color:#64748b;font-weight:700}
ul{font-size:12.5px;color:#475569}code{background:#f1f5f9;padding:1px 4px;border-radius:4px}
.warn{background:#fff7ed;border:1px solid #fed7aa;padding:10px 12px;border-radius:8px;font-size:13px}
</style>
<h1>RWA 自动化测试汇总 · ${escapeHtml(overall)}</h1>
<p>${escapeHtml(summary.at)} · runId <code>${escapeHtml(summary.runId || "无")}</code> · 版本 <code>${escapeHtml(env.version)}</code> · 产品族 <code>${escapeHtml(env.family)}</code> · 测试库 <code>${escapeHtml(process.env.QA_MYSQL_DATABASE || "未配置")}</code></p>
${selfTestAssumeFresh ? '<p class="warn">当前为自测模式（--self-test-assume-fresh）：已忽略产物时效校验，结果不可作为验收依据。</p>' : ""}
<table><thead><tr><th>套件</th><th>状态</th><th>总数</th><th>PASS</th><th>FAIL</th><th>SKIPPED</th><th>XFAILED</th><th>TODO</th><th>BLOCKED/NOT_VERIFIED</th></tr></thead>
<tbody>${rows}</tbody></table>
<p>合计 <code>${totalCounts.total}</code> 条：PASS <code>${totalCounts.passed}</code> · FAIL <code>${totalCounts.failed}</code> · SKIPPED <code>${totalCounts.skipped}</code> · XFAILED <code>${totalCounts.xfailed}</code> · TODO <code>${totalCounts.todo}</code> · BLOCKED/NOT_VERIFIED <code>${totalCounts.blocked + totalCounts.notVerified}</code></p>
${details}
<p>原始报告：<code>playwright.json</code>、<code>api.xml</code>、<code>unit.xml</code>、<code>python.xml</code>。Playwright HTML：<code>html/index.html</code>。</p>
</html>`;

fs.writeFileSync(path.join(reportsDir, "summary.html"), html);

console.log(JSON.stringify(summary, null, 2));

if (overall !== "PASS") process.exitCode = 1;

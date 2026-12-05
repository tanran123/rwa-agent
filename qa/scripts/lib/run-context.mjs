/**
 * 本轮运行上下文与旧报告归档。
 *
 * 目的（对应 P0-03）：旧报告不得参与本轮汇总。
 * run-all 在开跑前写 .current-run.json，summarize 据此判断每份产物的时效。
 */

import fs from "node:fs";
import path from "node:path";

export const CURRENT_RUN_FILE = ".current-run.json";
export const STALE_DIR = ".stale";

/** 需要归档的产物；unit.xml 也纳入，避免上一轮的 unit 冒充本轮。 */
export const REPORT_ARTIFACTS = [
  "playwright.json",
  "api.xml",
  "unit.xml",
  "python.xml",
  "python.html",
  "api.json",
  "summary.json",
  "summary.html",
  "isolation.json"
];

export function newRunId(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 6).toUpperCase();
  return "RUN-" + stamp + "-" + random;
}

export function currentRunPath(reportsDir) {
  return path.join(reportsDir, CURRENT_RUN_FILE);
}

export function writeCurrentRun(reportsDir, { runId, startedAt }) {
  fs.mkdirSync(reportsDir, { recursive: true });
  const payload = { runId, startedAt };
  fs.writeFileSync(currentRunPath(reportsDir), JSON.stringify(payload, null, 2));
  return payload;
}

export function readCurrentRun(reportsDir) {
  const file = currentRunPath(reportsDir);
  if (!fs.existsSync(file)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(file, "utf8"));
    if (!data || !data.runId || !data.startedAt) return null;
    return data;
  } catch {
    return null;
  }
}

/** 把上一轮产物移进 .stale/<runId>/，不删除，便于事后对比。 */
export function archiveStale(reportsDir, runId) {
  const target = path.join(reportsDir, STALE_DIR, runId);
  const moved = [];
  for (const name of REPORT_ARTIFACTS) {
    const from = path.join(reportsDir, name);
    if (!fs.existsSync(from)) continue;
    fs.mkdirSync(target, { recursive: true });
    fs.renameSync(from, path.join(target, name));
    moved.push(name);
  }
  return { target, moved };
}

/**
 * 判断产物是否早于本轮起始。
 * @param {string} reportAt ISO 字符串或空
 * @param {number} runStartMs 本轮起始毫秒
 * @param {number} toleranceMs 时钟容差
 */
export function isStale(reportAt, runStartMs, toleranceMs = 5000) {
  if (!Number.isFinite(runStartMs)) return true;
  if (!reportAt) return true;
  const ms = Date.parse(reportAt);
  if (!Number.isFinite(ms)) return true;
  return ms < runStartMs - toleranceMs;
}

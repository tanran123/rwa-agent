/**
 * 清理数据映射文档中的非法目标字段。
 *
 * 默认只预演，不修改；加 --yes 才执行。
 * 默认清理全部目标字段异常（找不到、calc、规则输出、外部输入）。
 *
 * 用法：
 *   node tools/cleanup-mapping-targets.mjs --version HK-SA-2026.1
 *   node tools/cleanup-mapping-targets.mjs --version HK-SA-2026.1 --yes --allow-published
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { query, pool } from "../server/src/db.js";
import { mappingTargetIssues } from "../server/src/mappingTargets.js";
import { recordRevision } from "../server/src/configAudit.js";
import { clearExposureCache } from "../server/src/exposureCache.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const expression = args.find((item) => item.startsWith("--version=")) || "";
const version = expression
  ? expression.split("=")[1] || ""
  : (args.includes("--version") ? String(args[args.indexOf("--version") + 1] || "") : "");
const execute = args.includes("--yes");
const allowPublished = args.includes("--allow-published");
const includeNotFound = !args.includes("--skip-not-found");

if (!version) {
  console.error("缺少 --version，例如 --version HK-SA-2026.1");
  process.exit(2);
}

function parse(value) {
  if (value == null) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return {}; }
}
function hashOf(value) {
  return createHash("sha256").update(JSON.stringify(value == null ? null : value)).digest("hex");
}
function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " +
    pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds());
}

const versionRows = await query("SELECT id, status, jurisdiction FROM rule_version WHERE version = ?", [version]);
if (!versionRows[0]) {
  console.error("没有这个监管版本：" + version);
  await pool.end();
  process.exit(2);
}
const versionRow = versionRows[0];
if (versionRow.status === "published" && execute && !allowPublished) {
  console.error("当前版本已发布。若要直接清理已发布文档，请加 --allow-published；更推荐先撤回发布。");
  await pool.end();
  process.exit(3);
}

const rows = await query(
  "SELECT id, kind, name, body, revision, doc_version FROM rule_document WHERE rule_version = ? AND kind IN ('exposure_classification', 'risk_weight', 'data_mapping') ORDER BY kind, name, revision DESC",
  [version]
);
const latest = new Map();
rows.forEach((row) => {
  const key = row.kind + "|" + row.name;
  if (!latest.has(key)) latest.set(key, row);
});
const targetDocs = [];
rows.forEach((row) => {
  if (latest.get(row.kind + "|" + row.name) !== row) return;
  if (row.kind === "exposure_classification" || row.kind === "risk_weight") targetDocs.push(parse(row.body));
});

const plan = [];
for (const row of rows) {
  if (row.kind !== "data_mapping") continue;
  if (latest.get(row.kind + "|" + row.name) !== row) continue;
  const body = parse(row.body);
  const issues = mappingTargetIssues(body, targetDocs).filter((issue) => (
    includeNotFound || issue.code !== "MAPPING_TARGET_NOT_FOUND"
  ));
  if (!issues.length) continue;
  const indexes = new Set(issues.map((issue) => issue.index));
  const removed = (body.mappings || []).filter((_, index) => indexes.has(index));
  const kept = (body.mappings || []).filter((_, index) => !indexes.has(index));
  plan.push({ row, body, issues, removed, kept });
}

console.log("版本", version, "状态", versionRow.status);
plan.forEach((item) => {
  const counts = {};
  item.issues.forEach((issue) => { counts[issue.code] = (counts[issue.code] || 0) + 1; });
  console.log("  " + item.row.name + "：将移除 " + item.removed.length + " 条映射 " + JSON.stringify(counts));
});
console.log("合计", plan.reduce((sum, item) => sum + item.removed.length, 0), "条");

if (!execute) {
  console.log("\n[dry-run] 未修改数据库。确认后加 --yes。");
  await pool.end();
  process.exit(0);
}

const backupDir = path.join(root, "output", "audit");
if (!existsSync(backupDir)) mkdirSync(backupDir, { recursive: true });
const backupFile = path.join(backupDir, "mapping-target-cleanup-" + version.replace(/[^A-Za-z0-9._-]/g, "_") + "-" + Date.now() + ".json");
writeFileSync(backupFile, JSON.stringify(plan.map((item) => ({
  document: item.row.name,
  revision: item.row.revision,
  issues: item.issues,
  removed: item.removed
})), null, 2), "utf8");
console.log("已备份被移除的映射：" + backupFile);

for (const item of plan) {
  const nextBody = Object.assign({}, item.body, { mappings: item.kept });
  await query(
    "UPDATE rule_document SET body = ?, revision = revision + 1, content_hash = ?, updated_at = ? WHERE id = ? AND revision = ?",
    [JSON.stringify(nextBody), hashOf(nextBody), stamp(), item.row.id, item.row.revision]
  );
  await recordRevision({
    ruleVersionId: versionRow.id,
    objectType: "rule_document",
    objectKey: item.row.kind + "|" + item.row.name,
    action: "UPDATE",
    before: { mappings: (item.body.mappings || []).length, hash: hashOf(item.body) },
    after: { mappings: item.kept.length, removed: item.removed.length, hash: hashOf(nextBody) },
    actor: "mapping-target-cleanup"
  });
  console.log("已清理 " + item.row.name + "：" + item.removed.length + " 条");
}
clearExposureCache(versionRow.id);
console.log("完成。已发布快照不会自动更新；如需生效请撤回发布后重新发布。");

await pool.end();

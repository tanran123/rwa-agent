/**
 * 扫描数据映射文档中的非法目标字段。
 *
 * 用法：
 *   node tools/audit-mapping-targets.mjs
 *   node tools/audit-mapping-targets.mjs --version HK-SA-2026.1
 *   node tools/audit-mapping-targets.mjs --json
 *
 * 只读；不会修改文档。
 */
import { query, pool } from "../server/src/db.js";
import { mappingTargetIssues } from "../server/src/mappingTargets.js";

const args = process.argv.slice(2);
const expression = args.find((item) => item.startsWith("--version=")) || "";
const versionArg = expression
  ? expression.split("=")[1] || ""
  : (args.includes("--version") ? String(args[args.indexOf("--version") + 1] || "") : "");
const asJson = args.includes("--json");

function parse(value) {
  if (value == null) return {};
  if (typeof value === "object") return value;
  try { return JSON.parse(value); } catch { return {}; }
}

const versions = versionArg
  ? [{ rule_version: versionArg }]
  : await query("SELECT DISTINCT rule_version FROM rule_document WHERE rule_version <> '' ORDER BY rule_version");

const report = [];
for (const item of versions) {
  const version = item.rule_version;
  const rows = await query(
    "SELECT kind, name, body, revision FROM rule_document WHERE rule_version = ? AND kind IN ('exposure_classification', 'risk_weight', 'data_mapping') ORDER BY kind, name, revision DESC",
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
  rows.forEach((row) => {
    if (row.kind !== "data_mapping") return;
    if (latest.get(row.kind + "|" + row.name) !== row) return;
    const body = parse(row.body);
    const issues = mappingTargetIssues(body, targetDocs);
    if (!issues.length) return;
    report.push({
      version,
      document: row.name,
      family: body.product_family || "",
      mappings: (body.mappings || []).length,
      issues
    });
  });
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  let total = 0;
  const byCode = {};
  report.forEach((item) => {
    total += item.issues.length;
    item.issues.forEach((issue) => { byCode[issue.code] = (byCode[issue.code] || 0) + 1; });
    const counts = {};
    item.issues.forEach((issue) => { counts[issue.code] = (counts[issue.code] || 0) + 1; });
    console.log(item.version, item.document, item.family, "mappings=" + item.mappings, JSON.stringify(counts));
  });
  console.log("\n合计异常映射", total, JSON.stringify(byCode));
}

await pool.end();

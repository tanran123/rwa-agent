/**
 * 为 HK-STC 的 7 张监管名单写入“模拟数据”，用于界面和流程验证。
 *
 * 重要：这些条目不是监管名册，不代表任何真实机构或国家。
 * 所有 entity_id / country_code / source_ref 都带 DEMO 标记，清单和行备注也会注明。
 *
 * 用法（仓库根目录）：
 *   node tools/seed-demo-lists.mjs
 *   node tools/seed-demo-lists.mjs --version HK-SA-2026.1
 */
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveVersionRef } from "../server/src/ruleVersion.js";
import { upsertReferenceList } from "../server/src/refData.js";
import { clearExposureCache } from "../server/src/exposureCache.js";
import { pool } from "../server/src/db.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const listDir = join(root, "docs", "信用风险规则", "lists");
const manifestPath = join(listDir, "LIST_MANIFEST.json");
const versionArg = process.argv.indexOf("--version");
const ruleVersion = versionArg >= 0 && process.argv[versionArg + 1] ? process.argv[versionArg + 1] : "HK-SA-2026.1";
const DEMO_NOTE = "模拟数据：仅用于界面与流程验证，不代表真实监管名册，不得用于正式计量";

const ENTITY_ROWS = {
  L_STC_SOVEREIGN: [
    ["DEMO-SOV-001", "", "DEMO SOVEREIGN A", "DEMO Sovereign A", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-SOV-002", "", "DEMO SOVEREIGN B", "DEMO Sovereign B", "NATIONAL", "US", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-SOV-003", "", "DEMO SUBNATIONAL A", "DEMO Subnational A", "SUBNATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ],
  L_STC_CENTRAL_BANK: [
    ["DEMO-CB-001", "", "DEMO CENTRAL BANK A", "DEMO Central Bank A", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-CB-002", "", "DEMO CENTRAL BANK B", "DEMO Central Bank B", "NATIONAL", "US", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-CB-003", "", "DEMO MONETARY AUTHORITY A", "DEMO Monetary Authority A", "NATIONAL", "SG", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ],
  L_STC_INTL_ORG: [
    ["DEMO-IO-001", "", "DEMO INTERNATIONAL ORGANISATION A", "DEMO International Organisation A", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-IO-002", "", "DEMO INTERNATIONAL ORGANISATION B", "DEMO International Organisation B", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ],
  L_STC_PSE_LOCAL: [
    ["DEMO-PSE-L-001", "", "DEMO LOCAL PSE A", "DEMO Local PSE A", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-PSE-L-002", "", "DEMO LOCAL PSE B", "DEMO Local PSE B", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-PSE-L-003", "", "DEMO LOCAL PSE C", "DEMO Local PSE C", "NATIONAL", "HK", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ],
  L_STC_PSE_NON_LOCAL: [
    ["DEMO-PSE-N-001", "", "DEMO NON LOCAL PSE A", "DEMO Non Local PSE A", "NATIONAL", "US", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE + "；模拟为视同主权"],
    ["DEMO-PSE-N-002", "", "DEMO NON LOCAL PSE B", "DEMO Non Local PSE B", "NATIONAL", "GB", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE + "；模拟为非视同主权"],
    ["DEMO-PSE-N-003", "", "DEMO NON LOCAL PSE C", "DEMO Non Local PSE C", "NATIONAL", "SG", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ],
  L_STC_PSE_EXCLUDED: [
    ["DEMO-PSE-X-001", "", "DEMO EXCLUDED PSE A", "DEMO Excluded PSE A", "NATIONAL", "US", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["DEMO-PSE-X-002", "", "DEMO EXCLUDED PSE B", "DEMO Excluded PSE B", "NATIONAL", "GB", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ]
};

const COUNTRY_ROWS = {
  L_STC_TYPE_B_HOME_COUNTRIES: [
    ["ZZ", "DEMO Country A", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["ZY", "DEMO Country B", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE],
    ["ZX", "DEMO Country C", "ACTIVE", "2026-01-01", "", "DEMO-SIMULATED", DEMO_NOTE]
  ]
};

function contentHash(columns, rows, entryKey) {
  const keyIndex = Math.max(0, columns.indexOf(entryKey));
  const sorted = rows.slice().sort((a, b) => String(a[keyIndex] || "").localeCompare(String(b[keyIndex] || "")));
  const text = [columns.join("\t"), ...sorted.map((row) => row.map((value) => String(value == null ? "" : value).trim()).join("\t"))].join("\n");
  return "sha256:" + createHash("sha256").update(text, "utf8").digest("hex");
}

function csvLine(values) {
  return values.map((value) => {
    const text = String(value == null ? "" : value);
    return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  }).join(",");
}

async function main() {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  const ruleVersionId = await resolveVersionRef(ruleVersion, "HK");
  if (!ruleVersionId) throw new Error("找不到监管版本 " + ruleVersion);
  const report = [];
  for (const item of manifest.lists || []) {
    const columns = item.columns || [];
    const rows = (ENTITY_ROWS[item.list_id] || COUNTRY_ROWS[item.list_id] || []).slice();
    if (!rows.length) continue;
    const width = columns.length;
    const normalized = rows.map((row) => {
      const copy = row.slice(0, width);
      while (copy.length < width) copy.push("");
      return copy;
    });
    const file = join(listDir, item.file || (item.list_id + ".v" + item.version + ".csv"));
    writeFileSync(file, "﻿" + [csvLine(columns), ...normalized.map(csvLine)].join("\r\n") + "\r\n", "utf8");
    item.row_count = normalized.length;
    item.source_status = "SIMULATED_DEMO";
    item.source_snapshot_date = "2026-12-06";
    item.content_hash = contentHash(columns, normalized, item.entry_key || columns[0]);
    item.demo_data = true;
    item.demo_note = DEMO_NOTE;
    await upsertReferenceList({
      jurisdiction: "HK",
      ruleVersionId,
      listId: item.list_id,
      version: item.version || manifest.version || "",
      title: item.title || item.list_id,
      listType: item.list_type || "positive",
      columns,
      rows: normalized,
      note: [item.note, DEMO_NOTE].filter(Boolean).join("；"),
      actor: "demo-seed"
    });
    report.push({ list_id: item.list_id, rows: normalized.length, file });
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + "\n", "utf8");
  clearExposureCache(ruleVersionId);
  console.log(JSON.stringify({
    version: ruleVersion,
    ruleVersionId,
    lists: report,
    note: "如 rwa-api 已运行，请重启 rwa-api 清理进程内 exposure cache"
  }, null, 2));
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});

#!/usr/bin/env node
/**
 * 同步命令入口。
 *
 *   node scripts/sync/cli.mjs dry-run
 *   node scripts/sync/cli.mjs preview
 *   node scripts/sync/cli.mjs validate
 *   node scripts/sync/cli.mjs apply --yes [--allow-delete]
 *   node scripts/sync/cli.mjs report [--batch SYNC-...]
 *   node scripts/sync/cli.mjs rollback --batch SYNC-...
 *
 * 退出码：0 成功；2 用法/前置问题；3 校验失败；4 执行失败。
 */

import path from "node:path";
import { runSync, runRollback, listBatches } from "./engine.mjs";
import { writeReport, reportFromBatch } from "./report.mjs";

const argv = process.argv.slice(2);
const command = argv[0] || "";
const has = (flag) => argv.includes(flag);
const valueOf = (flag) => {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : "";
};

const KNOWN = new Set(["dry-run", "preview", "validate", "apply", "report", "rollback"]);

async function main() {
  if (!KNOWN.has(command)) {
    console.error("用法：node scripts/sync/cli.mjs <dry-run|preview|validate|apply|report|rollback> [选项]");
    process.exit(2);
  }

  if (command === "rollback") {
    const batchId = valueOf("--batch");
    if (!batchId) { console.error("rollback 需要 --batch <SYNC-...>"); process.exit(2); }
    await runRollback(batchId);
    return;
  }

  if (command === "report") {
    let batchId = valueOf("--batch");
    if (!batchId) {
      const batches = listBatches();
      if (!batches.length) { console.error("没有任何同步批次"); process.exit(2); }
      batchId = batches[batches.length - 1].batchId;
    }
    const data = reportFromBatch(batchId);
    if (!data) { console.error("批次不存在或缺少 manifest:", batchId); process.exit(2); }
    const file = writeReport({
      batchId,
      plan: data.plan,
      applied: data.applied,
      result: data.result,
      warnings: [],
      errors: []
    });
    console.log("报告已生成:", path.relative(process.cwd(), file));
    return;
  }

  const result = await runSync({
    command,
    yes: has("--yes"),
    allowDelete: has("--allow-delete")
  });

  if (command === "validate") {
    if (result.errors.length) process.exitCode = 3;
    return;
  }

  if (command === "preview" || command === "dry-run") {
    const file = writeReport({
      batchId: result.batchId,
      plan: result.plan,
      applied: null,
      warnings: result.warnings,
      errors: result.errors,
      prefix: command === "preview" ? "sync-preview" : "sync-dryrun"
    });
    console.log("报告已生成:", path.relative(process.cwd(), file));
    if (result.errors.length) process.exitCode = 3;
    return;
  }

  if (command === "apply") {
    const file = writeReport({
      batchId: result.batchId,
      plan: result.plan,
      applied: result.applied,
      warnings: result.warnings,
      errors: result.errors,
      prefix: "sync-applied"
    });
    console.log("报告已生成:", path.relative(process.cwd(), file));
    return;
  }
}

main().catch((error) => {
  // 只打印 message，不打印 error.sql / 连接串
  console.error("同步失败：" + (error && error.message ? error.message : String(error)));
  process.exit(4);
});

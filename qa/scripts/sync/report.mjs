/** 同步报告生成（Markdown）。不输出任何凭据。 */

import fs from "node:fs";
import path from "node:path";
import { EXCLUDED_TABLES, SYNC_VERSION } from "./config.mjs";
import { readJson, batchDir, ensureDir } from "./util.mjs";

function table(rows, header) {
  const head = "| " + header.join(" | ") + " |\n| " + header.map(() => "---").join(" | ") + " |\n";
  return head + rows.map((row) => "| " + row.join(" | ") + " |").join("\n") + "\n";
}

export function renderReport({ batchId, plan, applied, result, warnings, errors }) {
  const lines = [];
  lines.push("# QA 配置同步报告 · " + batchId);
  lines.push("");
  lines.push("| 项 | 内容 |");
  lines.push("| --- | --- |");
  lines.push("| 批次 | `" + batchId + "` |");
  lines.push("| 同步版本 | `" + SYNC_VERSION + "` |");
  lines.push("| rule_version_id | `" + (plan.params.ruleVersionId || "(未找到)") + "` |");
  lines.push("| 生成时间 | " + new Date().toISOString() + " |");
  lines.push("| 是否已写入 | " + (applied ? "**是**" : "否（dry-run / preview）") + " |");
  if (applied) {
    lines.push("| 写入结果 | 新增 " + applied.inserted + " · 修改 " + applied.updated + " · 删除 " + applied.deleted + " |");
  }
  lines.push("| 校验 | error " + (errors || []).length + " · warning " + (warnings || []).length + " |");
  lines.push("");

  lines.push("## 1. 变更总览");
  lines.push("");
  lines.push(table([
    ["新增", plan.totals.added],
    ["修改", plan.totals.modified],
    ["删除候选", plan.totals.deleted],
    ["跨版本冲突", plan.totals.conflicts],
    ["源行数（白名单内）", plan.totals.sourceRows]
  ], ["类别", "数量"]));
  lines.push("");

  lines.push("## 2. 逐表明细");
  lines.push("");
  const rows = plan.tables.map((t) => [
    "`" + t.name + "`",
    t.counts.source,
    t.counts.targetScoped,
    t.counts.added,
    t.counts.modified,
    t.counts.deleted,
    t.counts.conflicts
  ]);
  lines.push(table(rows, ["表", "源行数", "目标行数", "新增", "修改", "删除候选", "冲突"]));
  lines.push("");

  lines.push("## 3. 删除候选（默认不执行）");
  lines.push("");
  const deletes = [];
  for (const t of plan.tables) {
    for (const item of t.deleted) {
      const blocked = (plan.blockedDeletes || []).find((b) => b.table === t.name && b.key === item.key);
      deletes.push([
        "`" + t.name + "`",
        "`" + item.key + "`",
        blocked ? "**被引用，禁止删除**" : "可删除（需 --allow-delete）",
        blocked ? blocked.blockers.join("；") : "—"
      ]);
    }
  }
  lines.push(deletes.length
    ? table(deletes, ["表", "业务主键", "结论", "引用情况"])
    : "无删除候选。\n");
  lines.push("");

  if (plan.params && plan.params.productCodes && plan.params.productCodes.length) {
    lines.push("## 4. 作用域");
    lines.push("");
    lines.push("- 产品族代码（" + plan.params.productCodes.length + "）：`" + plan.params.productCodes.join("`, `") + "`");
    lines.push("- 条款 id（" + plan.params.clauseIds.length + "）：`" + plan.params.clauseIds.join("`, `") + "`");
    lines.push("");
  }

  lines.push("## 5. 明确不同步的表");
  lines.push("");
  lines.push(table(EXCLUDED_TABLES.map((item) => ["`" + item.table + "`", item.reason]), ["表", "原因"]));
  lines.push("");

  if ((errors || []).length) {
    lines.push("## 6. 校验错误");
    lines.push("");
    for (const item of errors) lines.push("- ❌ " + item);
    lines.push("");
  }
  if ((warnings || []).length) {
    lines.push("## 7. 警告");
    lines.push("");
    for (const item of warnings) lines.push("- ⚠️ " + item);
    lines.push("");
  }

  lines.push("---");
  lines.push("");
  lines.push("> 本报告由 `npm run sync:report` 生成；不包含任何密码、Token 或完整连接串。");
  return lines.join("\n");
}

export function writeReport({ batchId, plan, applied, result, warnings, errors, prefix = "sync-report" }) {
  const reportsDir = path.resolve(process.cwd(), "reports");
  ensureDir(reportsDir);
  const file = path.join(reportsDir, prefix + "-" + batchId + ".md");
  fs.writeFileSync(file, renderReport({ batchId, plan, applied, result, warnings, errors }));
  return file;
}

export function reportFromBatch(batchId) {
  const dir = batchDir(batchId);
  const manifest = readJson(path.join(dir, "manifest.json"));
  if (!manifest) return null;
  const result = readJson(path.join(dir, "result.json"), null);
  const appliedFile = readJson(path.join(dir, "applied.json"), null);
  // 用 manifest 重建最小 plan 形状，供渲染
  const plan = {
    version: manifest.version,
    params: manifest.params,
    totals: manifest.totals,
    tables: manifest.tables.map((t) => ({
      name: t.name,
      naturalKey: t.naturalKey,
      order: t.order,
      counts: t.counts,
      duplicateSourceKeys: t.duplicateSourceKeys || [],
      duplicateTargetKeys: t.duplicateTargetKeys || [],
      added: [],
      modified: [],
      deleted: (t.deleted || []).map((key) => ({ key })),
      conflicts: t.conflicts || []
    })),
    blockedDeletes: result ? result.blockedDeletes : []
  };
  return { manifest, result, plan, applied: appliedFile ? appliedFile.applied : null };
}

/**
 * 风险权重规则 V3.5 → V4 迁移。
 *
 * V4 去掉三种独立语法：
 *   - parameter_lookup：把参数表每一行展开成带 when 的子规则，risk_weight 写成字面量；
 *   - adjustments：把 set / floor / cap / multiply / ladder_floor 展开成覆盖规则；
 *   - $context.xxx 变量引用：只保留 $input / $result。
 *
 * 用法：
 *   node tools/migrate-risk-weight-v4.mjs                 # 只生成并打印报告，不落盘
 *   node tools/migrate-risk-weight-v4.mjs --write         # 写 docs/信用风险规则/STC_RISK_WEIGHT.v1.3.0.json
 *   node tools/migrate-risk-weight-v4.mjs --write --out /tmp/x.json
 *
 * 参数表从开发库 rwa 的 rule_parameter_table 读取；默认版本 rv-hk-2026-1。
 * 本脚本不写数据库，也不触碰 QA 库。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(root, "docs/信用风险规则/STC_RISK_WEIGHT.v1.2.0.json");
const TARGET = join(root, "docs/信用风险规则/STC_RISK_WEIGHT.v1.3.0.json");
const SCHEMA_ID = "https://example.org/schemas/stc/stc-exposure-risk-weight-v4.0.schema.json";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};
const write = args.includes("--write");
const doImport = args.includes("--import");
const outFile = opt("--out", TARGET);
const versionId = opt("--version-id", "rv-hk-2026-1");
const targetVersion = opt("--version", "1.3.0");
// V3.3 遗留字段：它们实际是产品侧传入、供派生字段/规则使用的输入字段。
// 保留 source=calc 会被映射目标契约判为“派生字段不能映射”，因此迁移到 V4 时纠正为 column。
const LEGACY_CALC_INPUTS = {
  obligor_country: "产品侧传入的债务人所在国家或地区（V3.3 legacy calc 转为输入字段）",
  obligor_rating_symbol: "产品侧归一化后传入的评级符号（V3.3 legacy calc 转为输入字段）",
  is_individual_flag: "产品侧传入的个人债务人标识（V3.3 legacy calc 转为输入字段）"
};

const clone = (value) => JSON.parse(JSON.stringify(value));

function stable(value) {
  if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + stable(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

function sameValue(left, right) {
  if (typeof left === "boolean" || typeof right === "boolean") {
    return left === right || String(left).toLowerCase() === String(right).toLowerCase();
  }
  const number = (value) => {
    if (typeof value === "number") return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value.replace(/,/g, "").replace(/%/g, "").trim());
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  };
  const a = number(left);
  const b = number(right);
  if (a != null && b != null) return Math.abs(a - b) < 1e-9;
  return String(left == null ? "" : left).trim() === String(right == null ? "" : right).trim();
}

function numberValue(value) {
  if (typeof value === "boolean" || value == null) return null;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(/,/g, "").replace(/%/g, "").trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function flattenAll(conditions) {
  const out = [];
  for (const condition of conditions) {
    if (!condition) continue;
    if (condition && Object.keys(condition).length === 1 && Array.isArray(condition.all)) {
      out.push(...flattenAll(condition.all));
    } else {
      out.push(condition);
    }
  }
  return out;
}

function dedupeConditions(conditions) {
  const seen = new Set();
  return flattenAll(conditions).filter((condition) => {
    const key = stable(condition);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function combinedWhen(conditions) {
  const flat = dedupeConditions(conditions);
  if (!flat.length) return undefined;
  if (flat.length === 1) return flat[0];
  return { all: flat };
}

/** 只对 all / 叶子条件做保守的可满足性判断；any / not 直接当作“可能可满足”。 */
function leavesOf(condition, leaves) {
  if (!condition || typeof condition !== "object") return true;
  if (Array.isArray(condition.all)) {
    for (const item of condition.all) if (!leavesOf(item, leaves)) return false;
    return true;
  }
  if (condition.any != null || condition.not != null || condition.list_check != null) return false;
  if (condition.field != null) {
    leaves.push(condition);
    return true;
  }
  return false;
}

function satisfiable(conditions) {
  const leaves = [];
  for (const condition of conditions) {
    if (!leavesOf(condition, leaves)) return true;
  }
  const byField = new Map();
  for (const leaf of leaves) {
    const field = String(leaf.field || "");
    if (!byField.has(field)) byField.set(field, []);
    byField.get(field).push(leaf);
  }
  for (const [field, items] of byField.entries()) {
    const eqs = items.filter((item) => item.op === "eq").map((item) => item.match);
    for (let i = 0; i < eqs.length; i += 1) {
      for (let j = i + 1; j < eqs.length; j += 1) {
        if (!sameValue(eqs[i], eqs[j])) return false;
      }
    }
    const eq = eqs.length ? eqs[0] : undefined;
    const neqs = items.filter((item) => item.op === "neq").map((item) => item.match);
    if (eq !== undefined && neqs.some((value) => sameValue(eq, value))) return false;
    const inLists = items.filter((item) => item.op === "in" && Array.isArray(item.match)).map((item) => item.match);
    if (eq !== undefined && inLists.some((list) => !list.some((value) => sameValue(eq, value)))) return false;
    if (inLists.length > 1) {
      const intersection = inLists[0].filter((value) => inLists.slice(1).every((list) => list.some((item) => sameValue(value, item))));
      if (!intersection.length) return false;
      if (neqs.length && intersection.every((value) => neqs.some((item) => sameValue(value, item)))) return false;
    }
    if (eq === undefined && inLists.length === 1 && neqs.length) {
      const remaining = inLists[0].filter((value) => !neqs.some((item) => sameValue(value, item)));
      if (!remaining.length) return false;
    }
    void field;
  }
  return true;
}

function adjustmentGroups(adjustments, nodeId) {
  const groups = [];
  (adjustments || []).forEach((adjustment, index) => {
    if (!adjustment || typeof adjustment !== "object") return;
    if (adjustment.target !== "result.risk_weight") {
      throw new Error(nodeId + "：" + (adjustment.adjustment_id || "adjustment") + " 的 target 不是 result.risk_weight");
    }
    const operation = String(adjustment.operation || "");
    if (operation === "ladder_floor") {
      if (!Array.isArray(adjustment.ladder) || !adjustment.ladder.length) {
        throw new Error(nodeId + "：" + (adjustment.adjustment_id || "ladder") + " 没有内联 ladder，无法展开");
      }
      if (adjustment.ladder_table) throw new Error(nodeId + "：ladder_table 暂不支持");
      adjustment.ladder.forEach((step, stepIndex) => {
        const value = numberValue(step.value);
        if (value == null) throw new Error(nodeId + "：ladder 第 " + (stepIndex + 1) + " 档不是数值");
        groups.push({
          id: String(adjustment.adjustment_id || "A" + (index + 1)) + "_" + (stepIndex + 1),
          label: [adjustment.label, step.label].filter(Boolean).join(" · "),
          when: combinedWhen([adjustment.when, step.when]),
          operation: "floor",
          value,
          order: [index, stepIndex],
          source: adjustment
        });
      });
      return;
    }
    if (!["set", "floor", "cap", "add", "multiply"].includes(operation)) {
      throw new Error(nodeId + "：不支持的 adjustment operation " + operation);
    }
    const value = numberValue(adjustment.value);
    if (value == null) throw new Error(nodeId + "：" + (adjustment.adjustment_id || operation) + " 的 value 不是数值");
    groups.push({
      id: String(adjustment.adjustment_id || "A" + (index + 1)),
      label: String(adjustment.label || adjustment.adjustment_id || operation),
      when: adjustment.when ? clone(adjustment.when) : undefined,
      operation,
      value,
      order: [index, 0],
      source: adjustment
    });
  });
  return groups;
}

function applyOps(base, groups) {
  let value = base;
  for (const group of groups) {
    if (group.operation === "set") value = group.value;
    else if (group.operation === "floor") value = Math.max(value, group.value);
    else if (group.operation === "cap") value = Math.min(value, group.value);
    else if (group.operation === "add") value += group.value;
    else if (group.operation === "multiply") value *= group.value;
    else throw new Error("未知 operation " + group.operation);
  }
  return Number(value);
}

function subsetsOf(groups) {
  const count = groups.length;
  const subsets = [];
  for (let mask = 1; mask < (1 << count); mask += 1) {
    const selected = [];
    for (let index = 0; index < count; index += 1) {
      if (mask & (1 << index)) selected.push(groups[index]);
    }
    selected.sort((a, b) => (a.order[0] - b.order[0]) || (a.order[1] - b.order[1]));
    subsets.push(selected);
  }
  subsets.sort((a, b) => (b.length - a.length) || stable(a.map((item) => item.id)).localeCompare(stable(b.map((item) => item.id))));
  return subsets;
}

function keyConditions(lookup) {
  const conditions = [];
  for (const [column, reference] of Object.entries(lookup.key || {})) {
    if (typeof reference !== "string") throw new Error("lookup 键 " + column + " 不是字符串引用");
    if (reference.startsWith("$input.")) {
      const field = reference.slice("$input.".length);
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(field)) throw new Error("lookup 键 " + column + " 的引用 " + reference + " 不是简单字段");
      conditions.push({ field });
    } else if (reference.startsWith("$context.") || reference.startsWith("$result.")) {
      throw new Error("lookup 键 " + column + " 引用了 " + reference + "，无法改成 when");
    }
  }
  return conditions;
}

function rowKeyValues(lookup, row) {
  const values = [];
  for (const column of Object.keys(lookup.key || {})) {
    values.push(row[column] == null ? "" : row[column]);
  }
  return values;
}

function rowConditions(lookup, row) {
  const conditions = [];
  for (const [column, reference] of Object.entries(lookup.key || {})) {
    if (typeof reference !== "string") continue;
    if (reference.startsWith("$input.")) {
      conditions.push({
        field: reference.slice("$input.".length),
        op: "eq",
        match: row[column] == null ? "" : row[column]
      });
    }
  }
  return dedupeConditions(conditions);
}

function sanitizeId(text) {
  return String(text).replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "");
}

function walkNodes(nodes, visit) {
  (nodes || []).forEach((node) => {
    visit(node);
    if (Array.isArray(node.children)) walkNodes(node.children, visit);
    if (node.otherwise && typeof node.otherwise === "object" && (node.otherwise.id || node.otherwise.children || node.otherwise.when)) {
      walkNodes([node.otherwise], visit);
    }
  });
}

function scanContext(value, path, found) {
  if (typeof value === "string") {
    if (value.startsWith("$context.")) found.push(path + " = " + value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => scanContext(item, path + "[" + index + "]", found));
    return;
  }
  if (value && typeof value === "object") {
    Object.entries(value).forEach(([key, item]) => scanContext(item, path + "." + key, found));
  }
}

function tableRows(raw) {
  const columns = typeof raw.columns_json === "string" ? JSON.parse(raw.columns_json) : raw.columns_json;
  const rows = typeof raw.rows_json === "string" ? JSON.parse(raw.rows_json) : raw.rows_json;
  if (!Array.isArray(columns)) throw new Error(raw.table_id + "：columns_json 不是数组");
  return (rows || []).map((row) => {
    if (Array.isArray(row)) {
      const mapped = {};
      columns.forEach((column, index) => { mapped[column] = row[index]; });
      return mapped;
    }
    return row;
  });
}

async function loadTables(tableIds) {
  const { query } = await import("../server/src/db.js");
  const rows = await query(
    "SELECT table_id, table_version, columns_json, rows_json FROM rule_parameter_table WHERE rule_version_id = ? AND table_id IN (?) ORDER BY table_id, table_version",
    [versionId, tableIds]
  );
  const tables = new Map();
  for (const row of rows) {
    const current = tables.get(row.table_id);
    if (!current || String(row.table_version) > String(current.table_version)) tables.set(row.table_id, row);
  }
  const result = new Map();
  for (const tableId of tableIds) {
    const raw = tables.get(tableId);
    if (!raw) throw new Error("开发库中没有参数表 " + tableId + "（" + versionId + "）");
    result.set(tableId, tableRows(raw));
  }
  return result;
}

function buildOverrideRules(node, groups, baseWeight, extraConditions, idPrefix, labelPrefix) {
  const rules = [];
  for (const subset of subsetsOf(groups)) {
    const conditions = [...extraConditions, ...subset.map((group) => group.when).filter(Boolean)];
    if (!satisfiable(conditions)) continue;
    const when = combinedWhen(conditions);
    const weight = applyOps(baseWeight, subset);
    const suffix = subset.map((group) => sanitizeId(group.id)).join("_");
    const result = clone(node.result || {});
    result.risk_weight = weight;
    const label = labelPrefix + "；" + subset.map((group) => group.label).filter(Boolean).join("、");
    rules.push({
      id: idPrefix + "-" + suffix,
      label,
      when,
      result
    });
  }
  return rules;
}

function manualResult(node, lookup) {
  const base = clone(node.result || {});
  const policy = String(lookup.on_missing || "manual_review");
  if (policy === "use_default") {
    base.risk_weight = numberValue(lookup.default_value);
    base.attributes = {
      ...(base.attributes || {}),
      rw_status: "DETERMINED_USE_DEFAULT",
      table_id: lookup.table_id
    };
    return base;
  }
  if (policy === "fail") {
    throw new Error(node.id + "：on_missing=fail 无法用结果规则表达");
  }
  base.risk_weight = null;
  base.category = base.category || "MANUAL_REVIEW";
  base.attributes = {
    ...(base.attributes || {}),
    rw_status: "MANUAL_REVIEW",
    review_required: true,
    review_reason: "参数表 " + lookup.table_id + " 未找到匹配行"
  };
  return base;
}

function expandNode(node, tables, usedIds, stats) {
  if (Array.isArray(node.children)) {
    node.children = node.children.map((child) => expandNode(child, tables, usedIds, stats));
  }
  if (node.set != null) throw new Error(node.id + "：set 语法暂不支持自动展开");
  if (!node.parameter_lookup && !node.adjustments) return node;

  if (node.parameter_lookup) {
    const lookup = node.parameter_lookup;
    const rows = tables.get(String(lookup.table_id || ""));
    if (!rows) throw new Error(node.id + "：参数表 " + lookup.table_id + " 没有数据");
    const keyConds = keyConditions(lookup);
    const groups = adjustmentGroups(node.adjustments, node.id);
    const rowRules = [];
    const baseResult = node.result || {};
    const baseWeight = numberValue(baseResult.risk_weight);
    const hasLiteralBase = baseWeight != null && String(baseResult.risk_weight).startsWith("$context.") === false;
    void keyConds;
    void hasLiteralBase;

    rows.forEach((row, rowIndex) => {
      // 字面量键只用于筛选参数表行，不要求输入里存在同名字段。
      // 先按字面量过滤，再保留 $input 键作为 when 条件。
      const literalMatch = Object.entries(lookup.key || {}).every(([column, reference]) => {
        if (typeof reference === "string" && reference.startsWith("$")) return true;
        return sameValue(row[column], reference);
      });
      stats.tableRows += 1;
      if (!literalMatch) { stats.filteredRows += 1; return; }
      stats.baseRules += 1;
      const conds = rowConditions(lookup, row);
      const rowToken = "R" + String(rowIndex + 1).padStart(2, "0");
      const keyLabel = rowKeyValues(lookup, row).join(" / ");
      const rowBaseId = node.id + "-" + rowToken;
      const weight = numberValue(row.risk_weight);
      const labelPrefix = node.label + "（" + keyLabel + "）";
      if (weight != null && groups.length) {
        const override = buildOverrideRules(node, groups, weight, conds, rowBaseId, labelPrefix);
        override.forEach((rule) => rowRules.push(rule));
        stats.adjustmentRules += override.length;
      }
      const base = clone(node.result || {});
      base.risk_weight = weight;
      rowRules.push({
        id: rowBaseId,
        label: labelPrefix,
        when: combinedWhen(conds),
        result: base
      });
    });

    const existing = Array.isArray(node.children) ? node.children : [];
    if (existing.length || rowRules.length) node.children = [...existing, ...rowRules];
    else delete node.children;
    delete node.result;
    delete node.parameter_lookup;
    delete node.adjustments;
    node.otherwise = {
      id: node.id + "-MISSING",
      label: node.label + "（参数表未匹配，转人工复核）",
      result: manualResult({ ...node, result: baseResult }, lookup)
    };
    stats.lookups += 1;
    stats.generatedRules += rowRules.length;
  } else {
    const groups = adjustmentGroups(node.adjustments, node.id);
    const weight = numberValue(node.result && node.result.risk_weight);
    if (weight != null && groups.length) {
      const override = buildOverrideRules(node, groups, weight, [], node.id, node.label);
      const existing = Array.isArray(node.children) ? node.children : [];
      if (existing.length || override.length) node.children = [...existing, ...override];
      stats.adjustmentRules += override.length;
      stats.generatedRules += override.length;
    }
    delete node.adjustments;
    stats.literalAdjustmentNodes += 1;
  }

  // 去掉未使用的局部变量引用，避免留下旧语法。
  delete node.parameter_lookup;
  delete node.adjustments;
  void usedIds;
  return node;
}

/** V4 不保留参数表查询的来源标记；只删除规则树里的 table_id / table_ids / parameter_table。 */
function stripTableIds(value, stats) {
  if (Array.isArray(value)) {
    value.forEach((item) => stripTableIds(item, stats));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const key of Object.keys(value)) {
    if (key === "table_id" || key === "table_ids" || key === "parameter_table") {
      delete value[key];
      stats.removedTableIds += 1;
    } else {
      stripTableIds(value[key], stats);
    }
  }
}

async function importDocument(doc) {
  const { query } = await import("../server/src/db.js");
  const rows = await query(
    "SELECT id, revision FROM rule_document WHERE rule_version_id = ? AND kind = 'risk_weight' AND name = 'STC_RISK_WEIGHT'",
    [versionId]
  );
  if (!rows[0]) throw new Error("开发库中没有 STC_RISK_WEIGHT 文档（" + versionId + "），不能导入");
  const { saveRuleDocument } = await import("../server/src/ruleDocs.js");
  const saved = await saveRuleDocument(rows[0].id, {
    body: doc,
    baseRevision: rows[0].revision,
    actor: "migrate-risk-weight-v4"
  });
  return { id: saved.id, docVersion: saved.docVersion, revision: saved.revision };
}

async function main() {
  const source = readFileSync(SOURCE, "utf8");
  const doc = JSON.parse(source);
  const tableIds = [];
  walkNodes(doc.rules, (node) => {
    if (node.parameter_lookup && node.parameter_lookup.table_id) tableIds.push(String(node.parameter_lookup.table_id));
  });
  const uniqueTables = [...new Set(tableIds)].sort();
  const tables = await loadTables(uniqueTables);

  const stats = {
    lookups: 0,
    tableRows: 0,
    filteredRows: 0,
    baseRules: 0,
    adjustmentRules: 0,
    literalAdjustmentNodes: 0,
    generatedRules: 0,
    removedTableIds: 0
  };
  const usedIds = new Set();
  walkNodes(doc.rules, (node) => usedIds.add(node.id));
  const next = clone(doc);
  const legacyInputsFixed = [];
  (next.fields || []).forEach((field) => {
    const note = field && LEGACY_CALC_INPUTS[field.name];
    if (!note || field.source !== "calc") return;
    field.source = "column";
    delete field.legacy_calc;
    field.note = note;
    legacyInputsFixed.push(field.name);
  });
  next.rules = next.rules.map((node) => expandNode(node, tables, usedIds, stats));
  // 用户选择：V4 规则不保留参数表标签，结果属性中的 table_id 也删除。
  stripTableIds(next.rules, stats);

  next.$schema = SCHEMA_ID;
  next.$id = String(doc.$id || "").replace(/v\d+\.\d+\.\d+\.json$/, "v" + targetVersion + ".json")
    .replace("STC_RISK_WEIGHT.v1.2.0.json", "STC_RISK_WEIGHT.v" + targetVersion + ".json");
  if (!next.$id.includes("v" + targetVersion)) next.$id = "https://example.org/rulesets/stc/STC_RISK_WEIGHT.v" + targetVersion + ".json";
  next.version = targetVersion;
  next.status = "DRAFT";
  next.title = String(doc.title || "").replace(/（香港标准法）$/, "（香港标准法，V4 字面量规则）");
  next.note = [
    "V4：将 parameter_lookup 的参数表行、adjustments 的调整和 $context 引用全部展开为 when/result 规则；risk_weight 只保留数值、null 或 $input/$result 引用；结果属性不再保留 table_id 来源标记。",
    doc.note
  ].filter(Boolean).join("　");

  // 展开后做结构自检：旧语法必须清零，$input 引用必须保留。
  const leftovers = [];
  const walk = (value, path) => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => walk(item, path + "[" + index + "]"));
      return;
    }
    if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (key === "parameter_lookup" || key === "adjustments" || key === "set") leftovers.push(path + "." + key);
        walk(item, path + "." + key);
      }
    }
  };
  walk(next, "doc");
  const contextRefs = [];
  scanContext(next, "doc", contextRefs);
  if (leftovers.length) throw new Error("展开后仍残留旧语法：" + leftovers.slice(0, 10).join("、"));
  if (contextRefs.length) throw new Error("展开后仍残留 $context 引用：" + contextRefs.slice(0, 10).join("、"));

  const resultCount = [];
  walkNodes(next.rules, (node) => {
    if (node.result && Object.prototype.hasOwnProperty.call(node.result, "risk_weight")) {
      const weight = node.result.risk_weight;
      const isInputRef = typeof weight === "string" && /^\$(input|result)\./.test(weight);
      if (weight !== null && typeof weight !== "number" && !isInputRef) {
        throw new Error(node.id + "：risk_weight 不是数值、null 或 $input/$result 引用（" + JSON.stringify(weight) + "）");
      }
      resultCount.push(weight);
    }
  });

  const text = JSON.stringify(next, null, 2) + "\n";
  const seenIds = new Set();
  walkNodes(next.rules, (node) => {
    if (seenIds.has(node.id)) throw new Error("生成的规则 ID 重复：" + node.id);
    seenIds.add(node.id);
  });
  if (write) writeFileSync(outFile, text, "utf8");
  const database = doImport ? await importDocument(next) : null;
  console.log(JSON.stringify({
    source: SOURCE,
    output: write ? outFile : "(dry-run)",
    version: targetVersion,
    tables: uniqueTables.length,
    lookupNodes: stats.lookups,
    tableRowsRead: stats.tableRows,
    tableRowsFilteredByLiteralKey: stats.filteredRows,
    expandedBaseRowRules: stats.baseRules,
    literalAdjustmentNodes: stats.literalAdjustmentNodes,
    adjustmentOverrideRules: stats.adjustmentRules,
    removedTableIds: stats.removedTableIds,
    legacyCalcInputsFixed: legacyInputsFixed,
    generatedRules: stats.generatedRules,
    resultWeights: resultCount.length,
    ruleNodes: countNodes(next.rules),
    bytes: Buffer.byteLength(text),
    leftoverOldSyntax: leftovers.length,
    leftoverContextRefs: contextRefs.length,
    database,
    note: doImport ? "CLI 导入后请重启 rwa-api，清理运行进程内的 exposure cache" : ""
  }, null, 2));
}

function countNodes(nodes) {
  let count = 0;
  walkNodes(nodes, () => { count += 1; });
  return count;
}

main().then(() => {
  process.exit(0);
}).catch((error) => {
  console.error(error && error.stack ? error.stack : error);
  process.exit(1);
});

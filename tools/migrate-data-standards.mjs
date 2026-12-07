/**
 * 从现有产品注册、规则文档和映射文档生成数据标准，并把字段绑定到标准。
 *
 * 默认只做 dry-run，不写库：
 *   node tools/migrate-data-standards.mjs --version HK-SA-2026.1
 *
 * 确认后执行：
 *   node tools/migrate-data-standards.mjs --version HK-SA-2026.1 --apply
 */
import { query } from "../server/src/db.js";
import {
  createRuleDocument, saveRuleDocument
} from "../server/src/ruleDocs.js";
import { validateDataStandard } from "../server/lib/ruleset-validator.cjs";

const args = process.argv.slice(2);
function arg(name, fallback = "") {
  const at = args.indexOf(name);
  if (at < 0) return fallback;
  return args[at + 1] || fallback;
}
const VERSION = arg("--version");
const APPLY = args.includes("--apply");
const VALIDATE = args.includes("--validate");
if (!VERSION) {
  console.error("缺少 --version，例如 --version HK-SA-2026.1");
  process.exit(1);
}

const VALUE_TYPES = ["string", "number", "boolean", "date", "enum", "list"];
const MISSING_POLICIES = ["fail", "manual_review", "not_applicable", "default"];

function parse(value) {
  if (value == null) return null;
  if (typeof value === "string") {
    try { return JSON.parse(value); } catch { return null; }
  }
  return value;
}
function standardCodeOf(name) {
  const text = String(name || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_+|_+$/g, "").toUpperCase();
  return text ? "STD_" + text : "";
}
function valueTypeOf(type, warnings, label) {
  const value = String(type || "string");
  if (value === "constant" || value === "derived") {
    warnings.push(label + "：类型 " + value + " 已归一为 string");
    return "string";
  }
  return VALUE_TYPES.includes(value) ? value : "string";
}
function domainOf(field) {
  const dictionary = String(field.dictionary || "").trim();
  const options = Array.isArray(field.enum_values)
    ? field.enum_values
    : (Array.isArray(field.options) ? field.options : []);
  const normalized = options
    .filter((item) => item && (item.code != null || item.label != null))
    .map((item) => ({ code: String(item.code == null ? item.label : item.code), label: String(item.label == null ? item.code : item.label) }));
  if (dictionary) return { dictionary, options: normalized };
  return normalized.length ? { options: normalized } : {};
}
function candidateOf(field, source) {
  const type = String(field.type || "string");
  return {
    source,
    name: String(field.name || "").trim(),
    label: String(field.label || field.name || "").trim(),
    label_en: String(field.label_en || field.labelEn || "").trim(),
    value_type: type,
    dictionary: String(field.dictionary || "").trim(),
    options: domainOf(field).options || [],
    unit: String(field.unit || "").trim(),
    precision: field.precision == null ? null : Number(field.precision),
    scale: field.scale == null ? null : Number(field.scale),
    format: String(field.format || "").trim(),
    description: String(field.description || field.meaning || field.note || "").trim(),
    aliases: Array.isArray(field.aliases) ? field.aliases.slice() : [],
    missing_policy: String(field.missing_policy || "").trim()
  };
}

const rows = await query(
  "SELECT id, kind, name, body, revision, jurisdiction, rule_version, rule_version_id FROM rule_document WHERE rule_version = ?",
  [VERSION]
);
const registryRows = rows.filter((row) => row.kind === "product_registry");
const ruleRows = rows.filter((row) => row.kind === "exposure_classification" || row.kind === "risk_weight");
const mappingRows = rows.filter((row) => row.kind === "data_mapping");
const standardRow = rows.find((row) => row.kind === "data_standard") || null;
const jurisdiction = (registryRows[0] && registryRows[0].jurisdiction) || "HK";
const versionStatus = await query(
  "SELECT status FROM rule_version WHERE jurisdiction = ? AND version = ? LIMIT 1",
  [jurisdiction, VERSION]
);
const published = versionStatus[0] && versionStatus[0].status === "published";

const warnings = [];
const conflicts = [];
const candidates = new Map();
function addCandidate(field, source) {
  const item = candidateOf(field, source);
  if (!item.name) return;
  if (!candidates.has(item.name)) candidates.set(item.name, []);
  candidates.get(item.name).push(item);
}

registryRows.forEach((row) => {
  const body = parse(row.body) || {};
  (body.product_mappings || []).forEach((entry) => {
    (entry.standard_fields || []).forEach((field) => addCandidate(field, "standard_field"));
  });
});
ruleRows.forEach((row) => {
  const body = parse(row.body) || {};
  (body.fields || []).forEach((field) => addCandidate(field, "rule_field"));
});

const standardByName = new Map();
for (const [name, list] of candidates.entries()) {
  // derived / constant 不是值类型；有具体值类型的候选时优先使用具体值类型。
  const concreteTypes = list
    .map((item) => String(item.value_type || "string"))
    .filter((type) => VALUE_TYPES.includes(type));
  const valueType = concreteTypes[0] || "string";
  if (concreteTypes.some((type) => type !== valueType)) {
    conflicts.push({
      name,
      detail: "同名候选的值类型不一致：" + list.map((item) => item.source + "=" + item.value_type).join("；")
    });
    continue;
  }
  if (!concreteTypes.length) warnings.push(name + "：只有 derived / constant 候选，值类型按 string 处理");
  const dictionaries = Array.from(new Set(list.map((item) => item.dictionary || "").filter(Boolean)));
  if (dictionaries.length > 1) {
    conflicts.push({
      name,
      detail: "同名候选的字典不一致：" + list.map((item) => item.source + "=" + (item.dictionary || "无")).join("；")
    });
    continue;
  }
  const optionSets = list
    .map((item) => item.options || [])
    .filter((options) => options.length);
  const optionsKey = optionSets.length ? JSON.stringify(optionSets[0].map((item) => item.code).sort()) : "";
  if (optionSets.some((options) => JSON.stringify(options.map((item) => item.code).sort()) !== optionsKey)) {
    conflicts.push({
      name,
      detail: "同名候选的枚举值不一致：" + list.map((item) => item.source + "=" + (item.options || []).length).join("；")
    });
    continue;
  }
  const first = list.find((item) => item.label) || list[0];
  const options = optionSets[0] || [];
  const dictionary = dictionaries[0] || "";
  standardByName.set(name, {
    standard_code: standardCodeOf(name),
    name,
    label: first.label || name,
    label_en: first.label_en || "",
    value_type: valueType,
    domain: dictionary ? { dictionary, options } : (options.length ? { options } : {}),
    unit: first.unit || "",
    precision: first.precision,
    scale: first.scale,
    format: first.format || "",
    description: first.description || first.label || name,
    aliases: first.aliases,
    default_missing_policy: MISSING_POLICIES.includes(first.missing_policy) ? first.missing_policy : null,
    status: "ACTIVE"
  });
}

const existingStandards = standardRow ? ((parse(standardRow.body) || {}).standards || []) : [];
const existingByCode = new Map(existingStandards.map((item) => [item.standard_code, item]));
const standards = existingStandards.slice();
for (const item of standardByName.values()) {
  if (!existingByCode.has(item.standard_code)) {
    standards.push(item);
    existingByCode.set(item.standard_code, item);
  }
}
const standardCodeForName = new Map();
standardByName.forEach((item, name) => standardCodeForName.set(name, item.standard_code));
// 兼容标准字段大写、规则字段小写的同名映射：按映射关系补充 source/target 标准。
mappingRows.forEach((row) => {
  const body = parse(row.body) || {};
  (body.mappings || []).forEach((mapping) => {
    const source = String(mapping.source_field || "");
    const target = String(mapping.target_field || "");
    if (source && target && standardCodeForName.has(source) && standardCodeForName.has(target)) {
      // 同一映射两侧都有标准时，保留各自标准，不做强制合并。
    }
  });
});

const report = {
  version: VERSION,
  published,
  registryDocuments: registryRows.length,
  ruleDocuments: ruleRows.length,
  mappingDocuments: mappingRows.length,
  standardFields: registryRows.reduce((sum, row) => sum + ((parse(row.body) || {}).product_mappings || []).reduce((n, entry) => n + ((entry.standard_fields || []).length), 0), 0),
  ruleFields: ruleRows.reduce((sum, row) => sum + ((parse(row.body) || {}).fields || []).length, 0),
  standards: standards.length,
  newStandards: standards.length - existingStandards.length,
  boundStandardFields: 0,
  boundRuleFields: 0,
  boundMappings: 0,
  warnings,
  conflicts
};

report.boundStandardFields = 0;
report.boundRuleFields = 0;
report.boundMappings = 0;
registryRows.forEach((row) => {
  const body = parse(row.body) || {};
  (body.product_mappings || []).forEach((entry) => {
    (entry.standard_fields || []).forEach((field) => {
      if (standardCodeForName.has(field.name)) report.boundStandardFields += 1;
    });
  });
});
ruleRows.forEach((row) => {
  const body = parse(row.body) || {};
  (body.fields || []).forEach((field) => {
    if (standardCodeForName.has(field.name)) report.boundRuleFields += 1;
  });
});
mappingRows.forEach((row) => {
  const body = parse(row.body) || {};
  (body.mappings || []).forEach((mapping) => {
    if (standardCodeForName.has(String(mapping.source_field || "")) || standardCodeForName.has(String(mapping.target_field || ""))) {
      report.boundMappings += 1;
    }
  });
});

const standardBody = {
  $schema: "stc-data-standard/v1",
  standard_name: "STC_DATA_STANDARDS",
  title: "STC 数据标准",
  version: "1.0.0",
  status: "DRAFT",
  framework: "STC",
  jurisdiction,
  standards
};
const standardErrors = validateDataStandard(standardBody);
if (standardErrors.length) {
  console.error("数据标准结构校验未通过：");
  standardErrors.slice(0, 20).forEach((item) => console.error("- " + item));
  process.exit(1);
}

if (!APPLY || published) {
  console.log(JSON.stringify(report, null, 2));
  if (VALIDATE) console.log("数据标准结构校验通过：" + standards.length + " 个标准。");
  if (published) console.log("当前版本已发布，未写入任何文档。请先撤回发布。");
  else console.log("dry-run：未写入任何文档。确认后加 --apply。");
  process.exit(0);
}

let dataStandardId = standardRow ? standardRow.id : "";
if (standardRow) {
  await saveRuleDocument(standardRow.id, {
    body: standardBody,
    baseRevision: standardRow.revision,
    actor: "migrate-data-standards"
  });
} else {
  const created = await createRuleDocument({
    kind: "data_standard",
    jurisdiction,
    ruleVersion: VERSION,
    body: standardBody,
    actor: "migrate-data-standards"
  });
  dataStandardId = created.id;
}

report.boundStandardFields = 0;
report.boundRuleFields = 0;
report.boundMappings = 0;

for (const row of registryRows) {
  const body = parse(row.body) || {};
  (body.product_mappings || []).forEach((entry) => {
    (entry.standard_fields || []).forEach((field) => {
      const code = standardCodeForName.get(field.name);
      if (code) {
        field.standard_code = code;
        report.boundStandardFields += 1;
      }
    });
  });
  await saveRuleDocument(row.id, { body, baseRevision: row.revision, actor: "migrate-data-standards" });
}

for (const row of ruleRows) {
  const body = parse(row.body) || {};
  (body.fields || []).forEach((field) => {
    const code = standardCodeForName.get(field.name);
    if (code) {
      field.standard_code = code;
      report.boundRuleFields += 1;
    }
  });
  await saveRuleDocument(row.id, { body, baseRevision: row.revision, actor: "migrate-data-standards" });
}

for (const row of mappingRows) {
  const body = parse(row.body) || {};
  (body.mappings || []).forEach((mapping) => {
    if (mapping.source_type === "enum") mapping.source_type = "string";
    const sourceCode = standardCodeForName.get(String(mapping.source_field || ""));
    const targetCode = standardCodeForName.get(String(mapping.target_field || ""));
    if (sourceCode) mapping.source_standard = sourceCode;
    if (targetCode) mapping.target_standard = targetCode;
    if (sourceCode || targetCode) report.boundMappings += 1;
  });
  await saveRuleDocument(row.id, { body, baseRevision: row.revision, actor: "migrate-data-standards" });
}

console.log(JSON.stringify(Object.assign({}, report, {
  applied: true,
  dataStandardId
}), null, 2));
process.exit(0);

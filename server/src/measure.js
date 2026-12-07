import { spawn } from "child_process";
import { createHash } from "crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "fs";
import { createRequire } from "module";
import path from "path";
import { fileURLToPath } from "url";
import { pool, query } from "./db.js";
import { activeLlm } from "./admin.js";
import { requestContext } from "./requestContext.js";
import { eadConfigMap } from "./eadConfig.js";
import { resolveVersionRef } from "./ruleVersion.js";
import { latestPublishedSnapshot, loadRwaConfig } from "./ruleGovernance.js";
import { cellText, productGroups } from "./measureSampling.js";
import { configProducts, versionRuleDocuments } from "./productStandard.js";
import { buildV35Pack, classifyV35Pack, weightV35Pack, finalizeV35Pack, suggestionsFor } from "./measureV35.js";
import { buildMeasureSchema, selectedSchema } from "./measureSchema.js";
import { generateMeasureTemplate } from "./measureTemplate.js";
import { loansFromTemplate, parseTemplateWorkbook } from "./measureIngest.js";
import { validateTemplateLoans } from "./measureValidation.js";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const { writeXlsx } = require(path.join(root, "server/lib/xlsx-writer.cjs"));
let cached = null;

function friendlyModelError(err, fallback) {
  const text = String((err && err.message) || "");
  console.error("[model]", text);
  if (/timeout|timed out/i.test(text)) return "模型服务响应超时，请稍后重试或手工处理";
  if (/ECONN|network|fetch failed|socket/i.test(text)) return "模型服务连接失败，请检查网络或模型配置后重试";
  if (/api.?key|unauthorized|401|403/i.test(text)) return "当前账号的模型配置不可用，请到系统管理检查";
  if (/quota|rate.?limit|429/i.test(text)) return "模型调用额度不足或触发限流，请稍后重试";
  if (/parse|JSON|Unexpected token/i.test(text)) return "模型返回格式不正确，请重试或手工处理";
  return fallback || "模型服务暂不可用，请稍后重试或手工处理";
}

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function round4(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10000) / 10000;
}

function documentOf(value) {
  if (value == null) return null;
  if (typeof value === "string") return JSON.parse(value);
  return value;
}

function numOrNull(value) {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

const EMPTY_CELL = new Set(["", "—", "-", "－"]);

function cell(loan, column) {
  if (!column) return null;
  const raw = loan.raw || {};
  if (Object.prototype.hasOwnProperty.call(raw, column) && !EMPTY_CELL.has(String(raw[column] == null ? "" : raw[column]).trim())) {
    return raw[column];
  }
  const std = loan.std || {};
  if (Object.prototype.hasOwnProperty.call(std, column) && std[column] != null && !EMPTY_CELL.has(String(std[column]).trim())) {
    return std[column];
  }
  return null;
}

async function loadRuleset(name) {
  const tabs = await query(
    "SELECT name, title, label, seq FROM exposure_document WHERE seq > 0 ORDER BY seq, id"
  );
  const sql = name
    ? "SELECT id, name, title, body FROM exposure_document WHERE name = ? LIMIT 1"
    : "SELECT id, name, title, body FROM exposure_document WHERE id = 1";
  const rows = await query(sql, name ? [name] : []);
  if (!rows[0]) {
    const error = new Error(name ? "没有这份分类" : "分类 JSON 不在库里");
    error.status = name ? 400 : 404;
    throw error;
  }
  return {
    id: rows[0].id,
    name: rows[0].name,
    title: rows[0].title,
    doc: documentOf(rows[0].body),
    tabs: tabs.map((row) => ({ name: row.name, title: row.title, label: row.label, seq: Number(row.seq) }))
  };
}

async function tabsForVersion(version) {
  const ver = String(version || "");
  const columns = "id, name, title, label, seq, body, rule_version, source_file";
  if (ver) {
    const owned = await query(
      "SELECT " + columns + " FROM exposure_document WHERE seq > 0 AND rule_version = ? ORDER BY seq, id",
      [ver]
    );
    if (owned.length) return owned;
  }
  const anchor = await query(
    "SELECT rule_version FROM exposure_document WHERE seq > 0 AND label = ? ORDER BY id LIMIT 1",
    ["通用"]
  );
  const ruleVersion = anchor[0] ? anchor[0].rule_version : "";
  return query(
    "SELECT " + columns + " FROM exposure_document WHERE seq > 0 AND rule_version = ? ORDER BY seq, id",
    [ruleVersion]
  );
}

async function loadCatalog(version) {
  const [docs, products] = await Promise.all([
    tabsForVersion(version),
    query("SELECT code, label FROM product_type")
  ]);
  const parsed = docs.map((row) => ({
    id: row.id,
    name: row.name,
    title: row.title,
    label: row.label || "",
    seq: Number(row.seq),
    ruleVersion: row.rule_version || "",
    sourceFile: row.source_file || "",
    doc: documentOf(row.body)
  }));
  const tabs = parsed.filter((item) => item.seq > 0);
  const general = tabs.find((item) => item.label === "通用") || parsed.find((item) => item.id === 1) || parsed[0];
  const labels = {};
  products.forEach((row) => { labels[row.code] = row.label; });
  return { tabs, general, labels };
}

function documentMatchForProduct(label, tabs, general) {
  const text = String(label || "");
  const hits = tabs.filter((item) => item.label && item.label !== "通用" && text.includes(item.label));
  hits.sort((a, b) => b.label.length - a.label.length);
  if (hits[0]) {
    return { item: hits[0], matchedBy: "产品「" + text + "」的标签含规则文档标签「" + hits[0].label + "」" };
  }
  const fallback = general || {};
  return {
    item: general,
    matchedBy: "没有专属规则文档，使用通用规则「" + (fallback.label || fallback.title || fallback.name || "通用") + "」"
  };
}

function documentForProduct(label, tabs, general) {
  return documentMatchForProduct(label, tabs, general).item;
}

async function crmSnapshot(version = "") {
  const versionId = version ? await resolveVersionRef(version) : "";
  const load = (scoped) => Promise.all([
    query(
      scoped
        ? "SELECT product_code, needed, reason, max_slots, rule_version_id FROM crm_product_config WHERE rule_version_id = ? OR rule_version_id = ''"
        : "SELECT product_code, needed, reason, max_slots, rule_version_id FROM crm_product_config",
      scoped ? [versionId] : []
    ),
    query(
      scoped
        ? "SELECT product_code, attr, slot, column_name, target_fact_code, rule_version_id FROM crm_slot_column WHERE rule_version_id = ? OR rule_version_id = '' ORDER BY product_code, attr, slot"
        : "SELECT product_code, attr, slot, column_name, target_fact_code, rule_version_id FROM crm_slot_column ORDER BY product_code, attr, slot",
      scoped ? [versionId] : []
    ),
    query(
      scoped
        ? "SELECT product_code, code, name, note, seq, rule_version_id FROM crm_eligible_type WHERE rule_version_id = ? OR rule_version_id = '' ORDER BY product_code, seq, code"
        : "SELECT product_code, code, name, note, seq, rule_version_id FROM crm_eligible_type ORDER BY product_code, seq, code",
      scoped ? [versionId] : []
    )
  ]);
  let [configs, columns, types] = await load(!!versionId);
  if (versionId && !configs.length) [configs, columns, types] = await load(false);
  const byProduct = {};
  configs.forEach((row) => {
    if (!versionId && byProduct[row.product_code]) return;
    const own = versionId ? configs.find((item) => item.product_code === row.product_code && item.rule_version_id === versionId) : null;
    const picked = own || row;
    if (picked !== row) return;
    byProduct[row.product_code] = {
      code: row.product_code,
      needed: !!Number(picked.needed),
      reason: picked.reason || "",
      maxSlots: Number(picked.max_slots) || 1,
      columns: { crm_type: [], crm_value: [], crm_weight: [] },
      facts: { crm_type: [], crm_value: [], crm_weight: [] },
      types: [],
      ruleVersionId: picked.rule_version_id || ""
    };
  });
  columns.forEach((row) => {
    const item = byProduct[row.product_code];
    if (!item || !item.columns[row.attr]) return;
    if ((row.rule_version_id || "") !== item.ruleVersionId) return;
    item.columns[row.attr][Number(row.slot) - 1] = row.column_name;
    item.facts[row.attr][Number(row.slot) - 1] = row.target_fact_code || row.attr;
  });
  types.forEach((row) => {
    const item = byProduct[row.product_code];
    if (!item) return;
    if ((row.rule_version_id || "") !== item.ruleVersionId) return;
    item.types.push({ code: row.code, name: row.name, note: row.note || "" });
  });
  return byProduct;
}

function assessCrm(row, byProduct) {
  const cfg = byProduct[row.product];
  const debtorWeight = row.riskWeight == null ? null : Number(row.riskWeight);
  if (!cfg || !cfg.needed) {
    return {
      status: "off",
      applied: false,
      note: (cfg && cfg.reason) || "该产品未启用信用风险缓释",
      debtorWeight,
      slots: []
    };
  }
  const slots = [];
  const stdFacts = row.std || {};
  for (let i = 0; i < cfg.maxSlots; i += 1) {
    const typeColumn = cfg.columns.crm_type[i] || "";
    const valueColumn = cfg.columns.crm_value[i] || "";
    const weightColumn = cfg.columns.crm_weight[i] || "";
    const typeFact = (cfg.facts && cfg.facts.crm_type[i]) || "crm_type";
    const valueFact = (cfg.facts && cfg.facts.crm_value[i]) || "crm_value";
    const weightFact = (cfg.facts && cfg.facts.crm_weight[i]) || "crm_weight";
    if (!typeColumn && !valueColumn && !weightColumn) continue;
    const type = stdFacts[typeFact] == null ? cell(row, typeColumn) : stdFacts[typeFact];
    const value = stdFacts[valueFact] == null ? cell(row, valueColumn) : stdFacts[valueFact];
    const weight = stdFacts[weightFact] == null ? cell(row, weightColumn) : stdFacts[weightFact];
    const typeText = type == null ? "" : String(type);
    const eligible = cfg.types.find((item) => item.code === typeText || item.name === typeText);
    slots.push({
      slot: i + 1,
      typeColumn,
      valueColumn,
      weightColumn,
      type: typeText,
      value,
      weight,
      eligible: eligible ? eligible.code : ""
    });
  }
  const filled = slots.filter((item) => item.type);
  if (filled.length && filled.some((item) => !item.eligible)) {
    return {
      status: "ineligible",
      applied: false,
      note: "字典外的类型视为不合格，缓释不予认定。原债务人权重不变。",
      debtorWeight,
      slots
    };
  }
  const facts = row.std || {};
  const covered = numOrNull(facts.covered_amount);
  const uncovered = numOrNull(facts.uncovered_amount);
  const protection = numOrNull(facts.protection_weight);
  const missing = [];
  if (covered == null) missing.push("covered_amount");
  if (uncovered == null) missing.push("uncovered_amount");
  if (protection == null) missing.push("protection_weight");
  if (facts.same_currency == null || facts.same_currency === "") missing.push("same_currency");
  if (facts.collateral_kind == null || facts.collateral_kind === "") missing.push("collateral_kind");
  if (missing.length || debtorWeight == null) {
    return {
      status: "skipped",
      applied: false,
      note: "覆盖金额、未覆盖金额、保护方权重、币种是否相同、抵押品类型缺任何一项时，不拆分。原债务人权重不变。",
      missing,
      debtorWeight,
      slots
    };
  }
  const zero = facts.same_currency === "yes" && (
    facts.collateral_kind === "cash_deposit"
    || (facts.collateral_kind === "sovereign_debt" && Number(facts.sovereign_market_haircut) === 0.8)
  );
  const used = zero ? 0 : Math.max(protection, 0.2);
  const rwa = round2(covered * used + uncovered * debtorWeight);
  return {
    status: "applied",
    applied: true,
    note: "被覆盖部分按保护方权重，未覆盖部分仍用原债务人权重。",
    debtorWeight,
    protectionWeightUsed: used,
    rwa,
    slots
  };
}

function attachCrm(out, byProduct) {
  let changed = false;
  out.results.forEach((row) => {
    row.crm = assessCrm(row, byProduct);
    if (row.crm.applied && row.crm.rwa != null) {
      row.rwa = row.crm.rwa;
      changed = true;
    }
  });
  if (!changed) return;
  out.summary.rwa = round2(out.results.reduce((sum, row) => sum + (row.rwa || 0), 0));
  out.summary.rwaRate = out.summary.ead ? round4(out.summary.rwa / out.summary.ead) : 0;
}

function suggestMapping(productCode, headers, master) {
  const fields = (master.PRODUCT_FIELDS && master.PRODUCT_FIELDS[productCode]) || [];
  const preset = (master.FIELD_MAPPINGS && master.FIELD_MAPPINGS[productCode]) || [];
  const hs = (headers || []).map((item) => String(item));
  return fields.map((field) => {
    const pre = preset.find((item) => item.stdField === field.name);
    if (pre && pre.srcField && pre.srcField !== "—") {
      const needle = String(pre.srcField).toLowerCase();
      const col = hs.find((item) => item.toLowerCase() === needle);
      return {
        stdField: field.name,
        stdCode: field.code,
        ruleField: field.stdField,
        required: !!field.required,
        column: col || null,
        transform: pre.via,
        confidence: col ? 0.98 : 0,
        reason: col
          ? "命中产品预设映射：" + pre.srcSystem + "." + pre.srcField
          : "预设来源列「" + pre.srcField + "」不在这张表的表头里",
        needsReview: !col,
        source: col ? "preset" : "none"
      };
    }
    const hit = hs.find((item) => item === field.name)
      || hs.find((item) => item.includes(field.name) || field.name.includes(item));
    if (hit) {
      const exact = hit === field.name;
      return {
        stdField: field.name,
        stdCode: field.code,
        ruleField: field.stdField,
        required: !!field.required,
        column: hit,
        transform: "直接取值",
        confidence: exact ? 0.95 : 0.8,
        reason: exact ? "列名与标准字段名称完全一致" : "列名「" + hit + "」与标准字段名称近似",
        needsReview: !exact,
        source: "matched"
      };
    }
    return {
      stdField: field.name,
      stdCode: field.code,
      ruleField: field.stdField,
      required: !!field.required,
      column: null,
      transform: "—",
      confidence: 0,
      reason: field.required
        ? "未在表头中找到匹配列。该字段为必填，缺失会导致引用它的规则条件不命中。"
        : "未在表头中找到匹配列。该字段为选填，未映射时引用它的条件不命中。",
      needsReview: true,
      source: "none"
    };
  });
}

const COUNTERPARTY_CODE = {
  C: "corporate",
  P: "individual",
  B: "commercial_bank",
  "公司": "corporate",
  "个人": "individual",
  "自然人": "individual",
  "商业银行": "commercial_bank"
};

function storedValue(ruleField, value) {
  if (ruleField !== "counterparty_type" || value == null) return value;
  const text = String(value).trim();
  return COUNTERPARTY_CODE[text] || COUNTERPARTY_CODE[text.toUpperCase()] || value;
}

const RATING_RANK = [
  "AAA", "AA+", "AA", "AA-", "A+", "A", "A-",
  "BBB+", "BBB", "BBB-", "BB+", "BB", "BB-", "B+", "B", "B-",
  "CCC", "CC", "C", "D"
];
const MOODY_SCALE = [
  ["Aaa", "AAA"], ["Aa1", "AA+"], ["Aa2", "AA"], ["Aa3", "AA-"],
  ["A1", "A+"], ["A2", "A"], ["A3", "A-"],
  ["Baa1", "BBB+"], ["Baa2", "BBB"], ["Baa3", "BBB-"],
  ["Ba1", "BB+"], ["Ba2", "BB"], ["Ba3", "BB-"],
  ["B1", "B+"], ["B2", "B"], ["B3", "B-"],
  ["Caa", "CCC"], ["Ca", "CC"]
];

function optionCodes(doc, field) {
  const found = ((doc && doc.fields) || []).find((item) => item.name === field);
  return new Set(((found && found.options) || []).map((item) => item.code).filter(Boolean));
}

function rawEntries(raw) {
  return Object.entries(raw || {}).map(([key, value]) => [String(key).trim(), value]);
}

function headerExact(raw, ...names) {
  const wanted = new Set(names.map((name) => name.toUpperCase()));
  for (const [key, value] of rawEntries(raw)) {
    if (!wanted.has(key.toUpperCase())) continue;
    if (value == null || String(value).trim() === "") continue;
    return value;
  }
  return undefined;
}

function hasHeader(raw, name) {
  const wanted = name.toUpperCase();
  return rawEntries(raw).some(([key]) => key.toUpperCase() === wanted);
}

function countryText(raw) {
  for (const [key, value] of rawEntries(raw)) {
    const upper = key.toUpperCase();
    if (!upper.includes("COUNTRY") && !key.includes("国别") && !key.includes("國別")) continue;
    if (upper.includes("CODE")) continue;
    if (typeof value === "string" && value.trim() && Number.isNaN(Number(value))) return value.trim();
  }
  return "";
}

function isPrc(country) {
  const upper = String(country || "").toUpperCase().trim();
  if (["CN", "CHN", "PRC", "CHINA"].includes(upper) || upper.startsWith("CN ") || upper.startsWith("CHINA")) return true;
  return String(country || "").includes("中国") || String(country || "").includes("中國");
}

function firstCode(codes, candidates) {
  return candidates.find((code) => codes.has(code)) || "";
}

function counterpartyCode(text, country, codes) {
  const raw = String(text == null ? "" : text).trim();
  if (!raw || !codes.size) return "";
  const upper = raw.toUpperCase();
  let candidates = [];
  if (["P", "INDIVIDUAL"].includes(upper) || raw.includes("个人") || raw.includes("自然人")) candidates = ["individual"];
  else if (upper === "BANK" || raw.includes("银行") || raw.includes("同业") || raw.includes("同業")) candidates = ["commercial_bank", "bank"];
  else if (["MDBS", "MDB"].includes(upper)) candidates = ["mdb"];
  else if (["PSES", "PSE", "MUNICIPAL", "GOV"].includes(upper)) candidates = ["pse"];
  else if (upper === "SOVEREIGN" || raw.includes("主权") || raw.includes("主權") || raw.includes("财政部") || raw.includes("財政部")) {
    const inCell = ["CN", "MO"].some((token) => upper.includes(token)) || raw.includes("中国") || raw.includes("澳门") || raw.includes("我國");
    candidates = [inCell ? "cn_central_government" : "foreign_sovereign"];
    if (candidates[0] === "cn_central_government" || candidates[0] === "foreign_sovereign") {
      if (isPrc(country)) candidates = ["cn_central_government"];
      else if (country) candidates = ["foreign_sovereign"];
    }
  } else if (["C", "CORP", "CORPORATE"].includes(upper) || raw.includes("公司") || raw.includes("企业")) {
    candidates = ["corporate"];
  }
  return firstCode(codes, candidates);
}

function industryCode(text, codes) {
  const raw = String(text == null ? "" : text).trim();
  if (!raw || !codes.size) return "";
  const table = {
    BANK: ["bank", "commercial_bank"],
    MDBS: ["mdbs", "mdb"],
    MDB: ["mdbs", "mdb"],
    CORP: ["corp", "corporate"],
    CORPORATE: ["corp", "corporate"],
    PSES: ["pses", "pse"],
    PSE: ["pses", "pse"],
    MUNICIPAL: ["municipal", "pse"],
    GOV: ["gov", "pse"],
    SOVEREIGN: ["sovereign", "foreign_sovereign"]
  };
  return firstCode(codes, table[raw.toUpperCase()] || []);
}

function ratingCodes(text) {
  const cleaned = String(text || "").replace(/／/g, "/").replace(/\s+/g, " ").trim();
  const found = [];
  const keep = (code) => {
    const token = String(code || "").replace(/\s/g, "");
    if (RATING_RANK.includes(token) && !found.includes(token)) found.push(token);
  };
  for (const pattern of [/(?:標普|标普|S&P|SP)\s*([A-D]{1,3}\s*[+-]?)/g, /(?:惠譽|惠誉|Fitch)\s*([A-D]{1,3}\s*[+-]?)/g]) {
    for (const match of cleaned.matchAll(pattern)) keep(match[1]);
  }
  for (const match of cleaned.matchAll(/(?:穆迪|Moody's|Moodys)\s*([A-C][a-z0-9]+)/g)) {
    const token = match[1];
    const scale = MOODY_SCALE.find(([raw]) => token.startsWith(raw));
    if (scale) keep(scale[1]);
  }
  if (!found.length && /^[A-D]{1,3}[+-]?$/.test(cleaned)) keep(cleaned);
  if (!found.length) {
    const scale = MOODY_SCALE.find(([raw]) => cleaned.includes(raw));
    if (scale) keep(scale[1]);
  }
  if (found.length) return found;
  if (["NR", "N/A", "NA", "UNRATED", "无", "無"].includes(cleaned.toUpperCase())) return ["unrated"];
  return [];
}

function worstRating(codes) {
  const ranked = codes.filter((code) => RATING_RANK.includes(code));
  const pool = ranked.length ? ranked : codes;
  return pool.slice().sort((a, b) => RATING_RANK.indexOf(b) - RATING_RANK.indexOf(a))[0] || "";
}

function countHit(count, when) {
  if (!when || when.field !== "assessment_count") return false;
  const expected = Number(when.match);
  if (!Number.isFinite(expected)) return false;
  const op = when.op || "eq";
  if (op === "eq") return count === expected;
  if (op === "gte") return count >= expected;
  if (op === "gt") return count > expected;
  if (op === "lte") return count <= expected;
  if (op === "lt") return count < expected;
  return false;
}

function chooseAssessment(pairs, rule) {
  const distinct = new Set(pairs.map((item) => item[0]));
  if (pairs.length === 1 || distinct.size === 1) return pairs[0][1];
  let use = "";
  for (const item of (rule && rule.pick) || []) {
    if (item && countHit(pairs.length, item.when)) {
      use = item.use || "";
      break;
    }
  }
  if (use === "higher_weight") return pairs.slice().sort((a, b) => b[0] - a[0])[0][1];
  if (use === "higher_of_two_lowest_weights") {
    const ordered = pairs.slice().sort((a, b) => a[0] - b[0]).slice(0, 2);
    return ordered.sort((a, b) => b[0] - a[0])[0][1];
  }
  return worstRating(pairs.map((item) => item[1]));
}

function chooseIssuerRating(engine, doc, facts, codes) {
  const rule = ((doc && doc.rules) || []).find((item) => item.name === "multiple_assessments");
  const applies = new Set((rule && rule.applies_to) || []);
  if (!rule || !applies.has("issuer_rating")) return worstRating(codes);
  const pairs = [];
  codes.forEach((code) => {
    const hit = engine.classify(doc, { ...facts, issuer_rating: code });
    const weight = hit.result && hit.result.riskWeight;
    if (typeof weight === "number") pairs.push([weight, code]);
  });
  if (!pairs.length) return worstRating(codes);
  return chooseAssessment(pairs, rule);
}

export const MDB_OFFICIAL = [
  ["IBRD", "世界银行集团"],
  ["IFC", "世界银行集团"],
  ["ASIAN DEVELOPMENT", "亚洲开发银行"],
  ["ASIA ", "亚洲开发银行"],
  ["EBRD", "欧洲复兴开发银行"],
  ["IADB", "泛美开发银行"],
  ["EIB", "欧洲投资银行"],
  ["NIB", "北欧投资银行"],
  ["ISDB", "伊斯兰开发银行"],
  ["COE", "欧洲理事会开发银行"]
];

function mdbOfficialName(raw) {
  const blob = rawEntries(raw).map(([, value]) => (typeof value === "string" ? value : "")).join(" ").toUpperCase();
  const found = MDB_OFFICIAL.find(([token]) => blob.includes(token));
  return found ? found[1] : "";
}

function seedAmount(std, raw) {
  if (std.balance != null && std.balance !== "") return;
  const value = headerExact(raw, "Value Balance(MOP)", "Equiv to MOP", "O/S BAL_MOP");
  if (value == null || value === "") return;
  const n = Number(String(value).replace(/,/g, ""));
  if (Number.isFinite(n)) std.balance = n;
}

export function seedSheetFacts(loan, doc, engine) {
  const std = loan.std || (loan.std = {});
  const raw = loan.raw || {};
  seedAmount(std, raw);
  const industries = optionCodes(doc, "industry");
  if (industries.size && !industries.has(String(std.industry || ""))) {
    const code = industryCode(headerExact(raw, "INDUSTRY"), industries);
    if (code) std.industry = code;
  }
  const grades = optionCodes(doc, "credit_quality_grade");
  if (grades.size && !grades.has(String(std.credit_quality_grade || ""))) {
    const gradeCell = headerExact(raw, "RATING GRADES");
    const grade = gradeCell == null ? "" : String(gradeCell).trim();
    if (grades.has(grade)) std.credit_quality_grade = grade;
    else if (grades.has("unrated") && ratingCodes(String(headerExact(raw, "RATING") || "")).includes("unrated")) {
      std.credit_quality_grade = "unrated";
    }
  }
  const places = optionCodes(doc, "issuer_jurisdiction");
  if (places.size && !places.has(String(std.issuer_jurisdiction || ""))) {
    const country = countryText(raw).toUpperCase();
    let place = "";
    if (country === "MO" || country.includes("MACAU") || country.includes("澳门")) place = "mo";
    else if (isPrc(country)) place = "cn";
    else if (country === "HK" || country.includes("HONG KONG") || country.includes("香港")) place = "hk";
    else if (country) place = "other";
    if (places.has(place)) std.issuer_jurisdiction = place;
  }
  const parties = optionCodes(doc, "counterparty_type");
  const current = std.counterparty_type == null ? "" : String(std.counterparty_type);
  if (!parties.has(current)) {
    const code = counterpartyCode(headerExact(raw, "Cust Type", "INDUSTRY"), countryText(raw), parties);
    if (code) std.counterparty_type = code;
  }
  const ratingNow = std.issuer_rating == null ? "" : String(std.issuer_rating);
  const ratingOptions = optionCodes(doc, "issuer_rating");
  const ratingKnown = ratingOptions.size
    ? ratingOptions.has(ratingNow)
    : RATING_RANK.includes(ratingNow) || ratingNow === "unrated";
  if (ratingKnown || !hasHeader(raw, "RATING")) return;
  const cell = headerExact(raw, "RATING");
  if (cell == null || String(cell).trim() === "") {
    std.issuer_rating = "unrated";
    return;
  }
  const found = ratingCodes(String(cell)).filter((code) => code !== "unrated");
  if (found.length >= 2) {
    std.issuer_rating = chooseIssuerRating(engine, doc, { ...std, instrument_type: std.instrument_type || "claim" }, found);
  } else if (found.length === 1) {
    std.issuer_rating = found[0];
  } else {
    const one = ratingCodes(String(cell));
    if (one.length === 1) std.issuer_rating = one[0];
  }
  if (std.counterparty_type === "mdb" && !std.counterparty_name) {
    const official = mdbOfficialName(raw);
    if (official) std.counterparty_name = official;
  }
  const zeroList = optionCodes(doc, "is_mdb_zero_list");
  if (zeroList.has("yes") && std.industry === "mdbs" && !std.is_mdb_zero_list && mdbOfficialName(raw)) {
    std.is_mdb_zero_list = "yes";
  }
}

const RAW_ALIAS = {
  "Product Code": "productCode",
  "GL A/C No.": "glAcct",
  "Facility Type": "facilityType",
  "Customer": "customer",
  "Customer Name": "name"
};

const uploads = new Map();

function rememberUpload(id, item) {
  uploads.set(id, item);
  if (uploads.size <= 4) return;
  const oldest = [...uploads.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  uploads.delete(oldest[0]);
}

const READ_XLSX = `
import json, sys, unicodedata
from io import BytesIO
import openpyxl
sheet_name = sys.argv[1] if len(sys.argv) > 1 else ""
try:
    header_row = int(sys.argv[2]) if len(sys.argv) > 2 and sys.argv[2] else 0
except ValueError:
    header_row = 0
amount_column = sys.argv[3] if len(sys.argv) > 3 else ""
AMOUNT_ALIASES = (
    "value balance(mop)", "equiv to mop", "o/s bal_mop",
    "信贷敞口", "信貸敞口", "剩余可使用额度",
    "贷款余额", "貸款餘額", "余额", "餘額", "账面价值", "賬面價值",
    "账面余额", "賬面餘額", "本金余额", "本金餘額", "未偿余额", "未償餘額",
    "敞口金额", "敞口金額", "风险暴露", "風險暴露",
    "outstanding balance", "loan balance", "principal", "amount", "balance", "exposure", "ead"
)

def norm(text):
    value = unicodedata.normalize("NFKC", "" if text is None else str(text)).lower()
    return "".join(ch for ch in value if ch.isalnum())

AMOUNT_NORM = [norm(item) for item in AMOUNT_ALIASES]

def has_amount(headers):
    for header in headers:
        value = norm(header)
        if value and any(alias in value or value in alias for alias in AMOUNT_NORM):
            return True
    return False

def amount_header_of(headers):
    for header in headers:
        value = norm(header)
        if value and any(alias in value or value in alias for alias in AMOUNT_NORM):
            return header
    return ""

def headers_of(raw_header):
    while raw_header and (raw_header[-1] is None or str(raw_header[-1]).strip() == ""):
        raw_header = raw_header[:-1]
    headers = []
    seen = {}
    for idx, cell in enumerate(raw_header):
        text = "" if cell is None else str(cell).strip()
        if not text:
            text = "列" + str(idx + 1)
        if text in seen:
            seen[text] += 1
            text = text + "_" + str(seen[text])
        else:
            seen[text] = 1
        headers.append(text)
    return headers

def header_score(raw_header):
    headers = headers_of(raw_header)
    meaningful = sum(1 for header in headers if header and not header.startswith("列"))
    amount = amount_header_of(headers)
    return meaningful + (50 if amount else 0), headers, amount

def cell_value(value):
    if hasattr(value, "isoformat"):
        return value.isoformat()
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return "" if value is None else value

wb = openpyxl.load_workbook(BytesIO(sys.stdin.buffer.read()), data_only=True, read_only=True)
names = list(wb.sheetnames)
if not names:
    print(json.dumps({"error": "工作簿里没有工作表"}, ensure_ascii=False))
    raise SystemExit(0)
chosen = [sheet_name] if sheet_name in names else ([] if sheet_name == "" else [names[0]])
if not chosen:
    chosen = names

grids = {}
for name in chosen:
    ws = wb[name]
    grid = []
    for row in ws.iter_rows(values_only=True):
        grid.append(list(row))
        if len(grid) > max(header_row, 1) + 2001:
            break
    grids[name] = grid

candidates = []
first_name = chosen[0]
for idx, raw in enumerate(grids.get(first_name, [])[:50]):
    score, row_headers, amount = header_score(raw)
    if score <= 0:
        continue
    candidates.append({"row": idx + 1, "headers": row_headers[:12], "score": score, "amountColumn": amount})
candidates.sort(key=lambda item: (-item["score"], item["row"]))

if header_row <= 0:
    header_row = candidates[0]["row"] if candidates else 1

body = []
headers = []
read = []
skipped = []
truncated = False
used_amount_column = amount_column
for name in chosen:
    grid = grids.get(name) or []
    if header_row < 1 or header_row > len(grid):
        skipped.append(name)
        continue
    sheet_headers = headers_of(grid[header_row - 1])
    sheet_amount = amount_column if amount_column in sheet_headers else amount_header_of(sheet_headers)
    if sheet_name == "" and not sheet_amount:
        skipped.append(name)
        continue
    if not used_amount_column:
        used_amount_column = sheet_amount
    read.append(name)
    for text in sheet_headers:
        if text not in headers:
            headers.append(text)
    for offset, raw in enumerate(grid[header_row:]):
        cells = raw[:len(sheet_headers)]
        if all(v is None or str(v).strip() == "" for v in cells):
            continue
        if len(body) >= 2000:
            truncated = True
            break
        item = {"__sheet": name, "__row": header_row + 1 + offset}
        for i, header in enumerate(sheet_headers):
            item[header] = cell_value(raw[i] if i < len(raw) else None)
        body.append(item)
    if truncated:
        break
if not read:
    print(json.dumps({
        "error": "没有读到带金额列的明细表",
        "sheets": names,
        "headerCandidates": candidates,
        "headerRow": header_row,
        "amountColumn": amount_column
    }, ensure_ascii=False))
    raise SystemExit(0)
print(json.dumps({
    "sheets": names,
    "sheet": read[0],
    "sheetsRead": read,
    "skipped": skipped,
    "headerRow": header_row,
    "headerCandidates": candidates,
    "amountColumn": used_amount_column,
    "amountMatched": bool(used_amount_column),
    "headers": headers,
    "rows": body,
    "rowCount": len(body),
    "truncated": truncated
}, ensure_ascii=False))
`;

const WRITE_XLSX = `
import json, sys, base64
from io import BytesIO
import openpyxl
from openpyxl.styles import Font, PatternFill

payload = json.load(sys.stdin)
columns = payload.get("columns") or []
header_row = int(payload.get("headerRow") or 1)
book = openpyxl.load_workbook(BytesIO(base64.b64decode(payload.get("xlsx") or "")))
fill = PatternFill("solid", fgColor="1A5F4A")
font = Font(bold=True, color="FFFFFF")
written = 0
for name, items in (payload.get("sheets") or {}).items():
    if name not in book.sheetnames:
        continue
    ws = book[name]
    start = 0
    last = 1
    if header_row >= 1 and header_row <= ws.max_row:
        for cell in ws[header_row]:
            if cell.value not in (None, ""):
                last = cell.column
            if cell.value == columns[0] if columns else False:
                following = [ws.cell(header_row, cell.column + i).value for i in range(len(columns))]
                if following == columns:
                    start = cell.column
    if start < 1:
        start = last + 1
        for offset, title in enumerate(columns):
            cell = ws.cell(header_row, start + offset, title)
            cell.fill = fill
            cell.font = font
    for item in items:
        excel_row = int(item.get("row") or 0)
        if excel_row < 1:
            continue
        values = item.get("values") or []
        for offset, value in enumerate(values):
            ws.cell(excel_row, start + offset, None if value is None else value)
        written += 1
buf = BytesIO()
book.save(buf)
print(json.dumps({"content": base64.b64encode(buf.getvalue()).decode("ascii"), "written": written}, ensure_ascii=False))
`;

function pythonBin() {
  const local = path.join(root, ".venv/bin/python");
  return existsSync(local) ? local : "python3";
}

/** Forward the account's active model to the Python step that calls it. */
async function llmEnv() {
  const owner = requestContext.getStore()?.owner || "";
  const llm = await activeLlm(owner);
  if (!llm) return {};
  const values = {
    MODEL_PROVIDER: llm.provider,
    MODEL_BASE_URL: llm.base_url,
    MODEL_API_KEY: llm.api_key,
    MODEL_NAME: llm.model,
    MODEL_TEMPERATURE: llm.temperature == null ? "" : String(llm.temperature),
    MODEL_MAX_TOKENS: llm.max_tokens ? String(llm.max_tokens) : "",
    MODEL_TIMEOUT: llm.timeout ? String(llm.timeout) : ""
  };
  const env = {};
  Object.entries(values).forEach(([key, value]) => {
    // Empty values stay out of the environment so .env can still fill them in.
    if (value !== "" && value != null) env[key] = String(value);
  });
  return env;
}

const MAP_FIELDS = `
import json, sys
from agent.llm.capabilities.field_mapping import standard_fields as suggest_standard_fields
payload = json.load(sys.stdin)
print(json.dumps(suggest_standard_fields(payload.get("headers") or [], payload.get("fields") or [], payload.get("samples") or [], payload.get("columnValues") or {}), ensure_ascii=False))
`;

const DETECT_PRODUCTS = `
import json, sys
from agent.llm.capabilities.product_type import suggest as suggest_product_types
payload = json.load(sys.stdin)
print(json.dumps(suggest_product_types(payload.get("groups") or [], payload.get("products") or []), ensure_ascii=False))
`;

function rowsForSampling(body) {
  const stored = body && body.uploadId && uploads.get(String(body.uploadId));
  const loans = stored && stored.pack && stored.pack.intake && stored.pack.intake.loans;
  if (Array.isArray(loans) && loans.length) return loans.map((loan) => loan.raw || {});
  return Array.isArray(body && body.samples) ? body.samples : [];
}

const COLUMN_VALUES_MAX = 10;

function sampleForModel(headers, rows) {
  const columnValues = {};
  headers.forEach((header) => { columnValues[header] = []; });
  const samples = [];
  const limit = Math.min(rows.length, 120);
  for (let i = 0; i < limit; i += 1) {
    const row = rows[i] || {};
    const next = {};
    headers.forEach((header) => {
      const text = cellText(row[header]);
      if (!text) return;
      if (samples.length < 3) next[header] = row[header];
      const bag = columnValues[header];
      if (bag.length < COLUMN_VALUES_MAX && !bag.includes(text)) bag.push(text);
    });
    if (Object.keys(next).length && samples.length < 3) samples.push(next);
  }
  Object.keys(columnValues).forEach((header) => {
    if (!columnValues[header].length) delete columnValues[header];
  });
  return { samples, columnValues };
}

async function detectWithModel(groups, products) {
  const env = await llmEnv();
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", DETECT_PRODUCTS], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: root, ...env }
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const error = new Error((err || "模型没有识别产品").trim().split("\n").pop() || "模型没有识别产品");
        error.status = 400;
        reject(error);
        return;
      }
      try { resolve(JSON.parse(out).mapping || {}); }
      catch (parseError) { reject(parseError); }
    });
    child.stdin.write(JSON.stringify({ groups, products }));
    child.stdin.end();
  });
}

export async function detectMeasureProducts(body) {
  const version = body && body.version ? String(body.version) : "";
  const snapshotId = body && body.snapshotId ? String(body.snapshotId) : "";
  const config = snapshotId ? await loadRwaConfig({ snapshotId, mode: "formal" }) : null;
  const standard = config ? (config.products || []) : (version ? await configProducts(version) : []);
  let catalog;
  if (standard.length) {
    catalog = standard.map((item) => ({
      code: item.code,
      label: item.label,
      description: "产品族 " + item.code + "，适用产品代码 " + (item.productCodes || []).join("、")
        + "；候选暴露类型 " + (item.candidateExposureClasses || []).join("、")
    }));
  } else {
    let products = await query("SELECT code, label, description, rule_version FROM product_type ORDER BY code");
    if (version && products.some((item) => item.rule_version === version)) {
      products = products.filter((item) => item.rule_version === version);
    }
    catalog = products.map((item) => ({ code: item.code, label: item.label, description: item.description }));
  }
  const groups = productGroups(rowsForSampling(body), {
    seed: String((body && body.uploadId) || (body && body.version) || "")
  });
  if (!groups.length || !catalog.length) return { groups: [], modelError: catalog.length ? "" : "没有已配置的产品" };
  try {
    const mapped = await detectWithModel(groups, catalog);
    return {
      groups: groups.map((group) => {
        const slot = mapped[group.id] || {};
        return { id: group.id, count: group.count, product: slot.product || "", reason: slot.reason || "" };
      }),
      modelError: ""
    };
  } catch (err) {
    return {
      groups: groups.map((group) => ({ id: group.id, count: group.count, product: "", reason: "" })),
      modelError: friendlyModelError(err, "产品识别服务暂不可用，请稍后重试或手工选择产品"),
      modelErrorCode: "MODEL_UNAVAILABLE",
      retryable: true
    };
  }
}

async function mapWithModel(headers, fields, samples, columnValues) {
  const env = await llmEnv();
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", MAP_FIELDS], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: root, ...env }
    });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const error = new Error((err || "模型没有对上").trim().split("\n").pop() || "模型没有对上");
        error.status = 400;
        reject(error);
        return;
      }
      try { resolve(JSON.parse(out).mapping || {}); }
      catch (parseError) { reject(parseError); }
    });
    child.stdin.write(JSON.stringify({ headers, fields, samples, columnValues }));
    child.stdin.end();
  });
}

function headerKey(value) {
  return String(value == null ? "" : value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s_\-—/\\.,，、:：;；()（）\[\]]+/g, "");
}

function localHeader(field, headers) {
  const wanted = [field.name, field.code, field.std_field, field.source_field].filter((item) => item && item !== "—");
  const list = headers.map((header) => ({ raw: header, key: headerKey(header) })).filter((item) => item.key);
  for (const name of wanted) {
    const key = headerKey(name);
    if (!key) continue;
    const hit = list.find((item) => item.key === key);
    if (hit) return { column: hit.raw, by: name };
  }
  for (const name of wanted) {
    const key = headerKey(name);
    if (key.length < 3) continue;
    const hit = list.find((item) => item.key.includes(key) || key.includes(item.key));
    if (hit) return { column: hit.raw, by: name };
  }
  return null;
}

export async function mapMeasureFields(body) {
  const headers = Array.isArray(body && body.headers) ? body.headers.map((item) => String(item)) : [];
  const codes = [...new Set(((body && body.products) || []).filter(Boolean).map((item) => String(item)))];
  const drawn = sampleForModel(headers, rowsForSampling(body));
  const samples = drawn.samples;
  const columnValues = drawn.columnValues;
  if (!codes.length) return { mappings: {}, modelError: "" };
  const version = body && body.version ? String(body.version) : "";
  const snapshotId = body && body.snapshotId ? String(body.snapshotId) : "";
  const jurisdiction = body && body.jurisdiction ? String(body.jurisdiction) : "";
  const config = snapshotId ? await loadRwaConfig({ snapshotId, mode: "formal" }) : null;
  const standard = config ? (config.products || []) : (version ? await configProducts(version) : []);
  let schema = null;
  if (version || snapshotId) {
    try {
      schema = await buildMeasureSchema({ version: version || (config && config.version) || "", jurisdiction, snapshotId });
    } catch (err) {
      schema = null;
    }
  }
  const schemaByCode = new Map(((schema && schema.products) || []).map((item) => [item.code, item]));
  if (standard.length) {
    const productByCode = new Map(standard.map((item) => [item.code, item]));
    const docs = config ? (config.docs || {}) : await versionRuleDocuments(version);
    const mappingByName = new Map((docs.mappings || []).map((item) => [item.name, item.doc]));
    const mappings = {};
    const pending = [];
    const unknownCodes = [];
    const mappingDocs = [];
    let standardFieldCount = 0;
    codes.forEach((code) => {
      const product = productByCode.get(code);
      if (!product) {
        unknownCodes.push(code);
        mappings[code] = [];
        return;
      }
      standardFieldCount += (product.fields || []).length;
      if (product.dataMappingRef) mappingDocs.push({ name: product.dataMappingRef, found: mappingByName.has(product.dataMappingRef) });
      const mappingDoc = mappingByName.get(product.dataMappingRef) || {};
      const suggestions = suggestionsFor(product, mappingDoc, headers, schemaByCode.get(code) || null);
      suggestions.forEach((item) => {
        if (!item.column && !item.constant) pending.push({ code, item, field: product.fields.find((row) => row.code === item.stdCode) || {} });
      });
      mappings[code] = suggestions;
    });
    let modelError = "";
    if (pending.length && headers.length) {
      try {
        const mapped = await mapWithModel(headers, pending.map((row) => ({
          id: row.code + "." + row.item.stdCode,
          name: row.item.stdField,
          meaning: row.field.name || "",
          source: row.item.stdCode,
          options: []
        })), samples, columnValues);
        pending.forEach((row) => {
          const slot = mapped[row.code + "." + row.item.stdCode];
          if (!slot || !slot.column) return;
          row.item.column = slot.column;
          row.item.reason = "模型对应：" + (slot.reason || row.item.stdField);
          row.item.source = "model";
          row.item.confidence = 0.7;
          row.item.needsReview = true;
          row.item.transform = "模型对应";
        });
      } catch (err) {
        modelError = friendlyModelError(err, "字段映射模型暂不可用，请重试或手工映射");
      }
    }
    const allSuggestions = Object.values(mappings).flat();
    const matchedCount = allSuggestions.filter((item) => item.column || item.constant).length;
    return {
      mappings,
      modelError,
      modelErrorCode: modelError ? "MODEL_UNAVAILABLE" : "",
      retryable: !!modelError,
      standard: true,
      diagnostics: {
        productCodes: codes,
        unknownCodes,
        standardFieldCount,
        mappingDoc: mappingDocs.map((item) => item.name + (item.found ? "" : "（未找到）")).join("、"),
        mappingDocFound: mappingDocs.length > 0 && mappingDocs.every((item) => item.found),
        matchedCount,
        pendingCount: allSuggestions.filter((item) => !item.column && !item.constant).length,
        modelCalled: pending.length > 0 && headers.length > 0,
        modelError,
        headers
      }
    };
  }
  const marks = codes.map(() => "?").join(", ");
  const rows = await query(
    `SELECT product_code, code, name, meaning, std_field, source_field, required, options_json
     FROM product_field WHERE product_code IN (${marks}) ORDER BY id`,
    codes
  );
  const byProduct = {};
  rows.forEach((row) => {
    if (!byProduct[row.product_code]) byProduct[row.product_code] = [];
    byProduct[row.product_code].push(row);
  });
  const mappings = {};
  const pending = [];
  codes.forEach((code) => {
    const fields = byProduct[code] || [];
    const suggestions = fields.map((field) => {
      const hit = localHeader(field, headers);
      return {
        stdField: field.name,
        stdCode: field.code,
        ruleField: field.std_field || "",
        required: !!Number(field.required),
        column: hit ? hit.column : null,
        transform: hit ? "直接取值" : "—",
        confidence: hit ? 0.98 : 0,
        reason: hit ? "与产品标准字段「" + hit.by + "」一致" : "产品标准字段没有对上表头",
        needsReview: !hit,
        source: hit ? "standard" : "none"
      };
    });
    suggestions.forEach((item) => {
      if (!item.column) pending.push({ code, item, field: fields.find((row) => row.code === item.stdCode) || {} });
    });
    mappings[code] = suggestions;
  });
  let modelError = "";
  if (pending.length && headers.length) {
    try {
      const mapped = await mapWithModel(headers, pending.map((row) => {
        let options = row.field.options_json;
        if (typeof options === "string") {
          try { options = JSON.parse(options); } catch { options = []; }
        }
        return {
          id: row.code + "." + row.item.stdCode,
          name: row.item.stdField,
          meaning: row.field.meaning || "",
          source: row.field.source_field || "",
          options: Array.isArray(options) ? options : []
        };
      }), samples, columnValues);
      pending.forEach((row) => {
        const slot = mapped[row.code + "." + row.item.stdCode];
        if (!slot || !slot.column) return;
        row.item.column = slot.column;
        row.item.reason = "模型对应：" + (slot.reason || row.item.stdField);
        row.item.source = "model";
        row.item.confidence = 0.7;
        row.item.needsReview = true;
        row.item.transform = "模型对应";
      });
    } catch (err) {
      modelError = friendlyModelError(err, "字段映射模型暂不可用，请重试或手工映射");
    }
  }
  const allSuggestions = Object.values(mappings).flat();
  return {
    mappings,
    modelError,
    modelErrorCode: modelError ? "MODEL_UNAVAILABLE" : "",
    retryable: !!modelError,
    diagnostics: {
      productCodes: codes,
      unknownCodes: codes.filter((code) => !(byProduct[code] || []).length),
      standardFieldCount: rows.length,
      mappingDoc: "legacy product_field",
      mappingDocFound: rows.length > 0,
      matchedCount: allSuggestions.filter((item) => item.column || item.constant).length,
      pendingCount: allSuggestions.filter((item) => !item.column && !item.constant).length,
      modelCalled: pending.length > 0 && headers.length > 0,
      modelError,
      headers
    }
  };
}

function parseXlsx(buffer, sheet, headerRow, amountColumn = "") {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", READ_XLSX, String(sheet || ""), String(headerRow || 0), String(amountColumn || "")]);
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const error = new Error("读不了这个工作簿");
        error.status = 400;
        error.cause = err;
        reject(error);
        return;
      }
      try { resolve(JSON.parse(out)); }
      catch (parseError) { reject(parseError); }
    });
    child.stdin.write(buffer);
    child.stdin.end();
  });
}

const LOAN_SHEETS = new Set(["term-Loan", "Mortgage", "BILLS"]);
const BOND_SHEETS = new Set(["Bonds"]);

function assignedProduct(sheet, loan, detected) {
  const name = String(sheet || "");
  if (BOND_SHEETS.has(name) || name.includes("债券") || name.includes("债权")) {
    return { product: "bond", basis: "工作表「" + name + "」对应债券投资" };
  }
  if (LOAN_SHEETS.has(name) || name.includes("贷款")) {
    if (detected.product === "corp_loan" || detected.product === "personal_loan") {
      return { product: detected.product, basis: detected.basis };
    }
    const cust = String(headerExact(loan.raw, "Cust Type") || "").trim().toUpperCase();
    if (cust === "P") return { product: "personal_loan", basis: "工作表「" + name + "」上 Cust Type 为 P，对应个人贷款" };
    return { product: "corp_loan", basis: "工作表「" + name + "」对应对公贷款" };
  }
  if (!detected.product) return null;
  return { product: detected.product, basis: detected.basis };
}

function loansFromRows(headers, rows, master, pipeline, detectRules) {
  const counts = {};
  return rows.map((row) => {
    const raw = {};
    headers.forEach((name) => {
      raw[name] = row[name];
      if (RAW_ALIAS[name]) raw[RAW_ALIAS[name]] = row[name];
    });
    const sheetName = row.__sheet ? String(row.__sheet) : "";
    if (sheetName) raw.sheet = sheetName;
    counts[sheetName] = (counts[sheetName] || 0) + 1;
    const loan = {
      id: (sheetName || "R") + "-" + counts[sheetName],
      customer: raw.customer == null ? "" : String(raw.customer),
      name: raw.name == null ? "" : String(raw.name),
      excelRow: Number(row.__row) || 0,
      raw,
      std: {}
    };
    const found = pipeline.detectProduct(loan, detectRules);
    const assigned = assignedProduct(sheetName, loan, found);
    if (assigned) {
      loan.productAssigned = assigned.product;
      loan.productBasis = assigned.basis;
    }
    const productCode = assigned ? assigned.product : found.product;
    const fields = (productCode && master.PRODUCT_FIELDS && master.PRODUCT_FIELDS[productCode]) || [];
    const suggestions = productCode ? suggestMapping(productCode, headers, master) : [];
    suggestions.forEach((item) => {
      if (!item.column || !item.ruleField) return;
      const value = row[item.column];
      if (value == null || value === "") return;
      loan.std[item.ruleField] = storedValue(item.ruleField, value);
    });
    fields.forEach((field) => {
      if (!field.stdField || loan.std[field.stdField] != null) return;
      const header = headers.find((name) => name === field.stdField || name === field.code || name === field.name);
      if (!header || row[header] == null || row[header] === "") return;
      loan.std[field.stdField] = storedValue(field.stdField, row[header]);
    });
    return loan;
  });
}

function choicesOf(body) {
  const products = body && body.products && typeof body.products === "object" ? body.products : {};
  const columns = body && body.columns && typeof body.columns === "object" ? body.columns : {};
  const productById = {};
  Object.entries(products).forEach(([id, code]) => {
    if (id && code) productById[String(id)] = String(code);
  });
  const columnsByProduct = {};
  Object.entries(columns).forEach(([product, map]) => {
    if (!product || !map || typeof map !== "object") return;
    const next = {};
    Object.entries(map).forEach(([stdCode, column]) => {
      if (stdCode && column) next[String(stdCode)] = String(column);
    });
    if (Object.keys(next).length) columnsByProduct[String(product)] = next;
  });
  return {
    rulesetName: body && body.rulesetName ? String(body.rulesetName) : "",
    version: body && body.version ? String(body.version) : "",
    productById,
    columnsByProduct
  };
}

function fillStd(loan, product, headers, master, columnsByProduct) {
  const suggestions = product ? suggestMapping(product, headers, master) : [];
  const overrides = (columnsByProduct && columnsByProduct[product]) || {};
  const std = {};
  suggestions.forEach((item) => {
    const column = Object.prototype.hasOwnProperty.call(overrides, item.stdCode) ? overrides[item.stdCode] : item.column;
    if (!column || !item.ruleField || !loan.raw) return;
    const value = loan.raw[column];
    if (value == null || value === "") return;
    std[item.ruleField] = storedValue(item.ruleField, value);
  });
  const fields = (product && master.PRODUCT_FIELDS && master.PRODUCT_FIELDS[product]) || [];
  fields.forEach((field) => {
    if (!field.stdField || std[field.stdField] != null || !loan.raw) return;
    const header = (headers || []).find((name) => name === field.stdField || name === field.code || name === field.name);
    if (!header || loan.raw[header] == null || loan.raw[header] === "") return;
    std[field.stdField] = storedValue(field.stdField, loan.raw[header]);
  });
  return Object.keys(std).length ? std : null;
}

async function measureLoans(loans, intakeMeta, choices) {
  const picked = choices || { rulesetName: "", productById: {}, columnsByProduct: {} };
  const master = require(path.join(root, "server/data/master_data.cjs"));
  const mock = require(path.join(root, "server/data/mock_loans.cjs"));
  const pipeline = require(path.join(root, "server/lib/pipeline.cjs"));
  global.MASTER = master;
  const headers = intakeMeta.headers;
  const prepared = loans.map((loan) => {
    const product = picked.productById[loan.id];
    const code = product || pipeline.detectProduct(loan, mock.PRODUCT_DETECT_RULES).product;
    if (!product && !(code && picked.columnsByProduct[code])) return loan;
    const std = fillStd(loan, code, headers, master, picked.columnsByProduct);
    return std ? { ...loan, std } : loan;
  });
  const catalog = await loadCatalog(picked.version);
  const engine = require(path.join(root, "server/lib/engine.cjs"));
  const rulesetByProduct = { "": catalog.general };
  const productOf = (loan) => picked.productById[loan.id] || loan.productAssigned || pipeline.detectProduct(loan, mock.PRODUCT_DETECT_RULES).product || "";
  prepared.forEach((loan) => {
    const code = productOf(loan);
    const chosen = documentForProduct(catalog.labels[code] || "", catalog.tabs, catalog.general);
    rulesetByProduct[code || ""] = chosen;
    seedSheetFacts(loan, chosen.doc, engine);
  });
  const doc = catalog.general.doc;
  const eadConfig = await eadConfigMap(picked.version);
  const crm = await crmSnapshot(picked.version);
  const out = pipeline.measureBatch(prepared, {
    ruleset: doc,
    rulesetByProduct,
    eadConfig,
    detectRules: mock.PRODUCT_DETECT_RULES,
    productById: picked.productById
  });
  attachCrm(out, crm);
  const products = {};
  (master.PRODUCT_TYPES || []).forEach((item) => { products[item.code] = item.label; });
  const detected = prepared.map((loan) => {
    const chosen = picked.productById[loan.id];
    const found = chosen
      ? { product: chosen, basis: "从产品配置中选择", confidence: "manual" }
      : loan.productAssigned
      ? { product: loan.productAssigned, basis: loan.productBasis || "按工作表对应产品", confidence: "high" }
      : pipeline.detectProduct(loan, mock.PRODUCT_DETECT_RULES);
    return {
      id: loan.id,
      customer: loan.customer,
      name: loan.name,
      excelRow: loan.excelRow || 0,
      raw: loan.raw || {},
      std: loan.std || {},
      anomaly: loan.anomaly || "",
      anomalyDetail: loan.anomalyDetail || "",
      product: found.product,
      basis: found.basis,
      confidence: found.confidence
    };
  });
  const mappings = {};
  detected.forEach((loan) => {
    if (loan.product && !mappings[loan.product]) {
      const suggestions = suggestMapping(loan.product, headers, master);
      const overrides = picked.columnsByProduct[loan.product] || {};
      suggestions.forEach((item) => {
        if (Object.prototype.hasOwnProperty.call(overrides, item.stdCode)) item.column = overrides[item.stdCode];
      });
      mappings[loan.product] = suggestions;
    }
  });
  const pack = {
    sourceFile: intakeMeta.sourceFile || "",
    intake: {
      sheets: intakeMeta.sheets,
      headerRow: intakeMeta.headerRow,
      headers,
      fieldCount: Array.isArray(doc.fields) ? doc.fields.length : 0,
      eadOn: Object.values(eadConfig).filter((c) => c.side === "on").reduce((n, c) => n + c.rules.length, 0),
      eadOff: Object.values(eadConfig).filter((c) => c.side === "off").reduce((n, c) => n + c.rules.length, 0),
      crmOn: Object.values(crm).filter((item) => item.needed).length,
      exposureTabs: catalog.tabs.map((item) => ({ name: item.name, title: item.title, label: item.label, seq: item.seq })),
      loans: detected,
      mappings
    },
    ruleset: catalog.general.name || "",
    rulesetTitle: catalog.general.title || "",
    productRulesets: [...new Set(prepared.map((loan) => productOf(loan) || ""))].map((code) => {
      const meta = rulesetByProduct[code] || catalog.general;
      return {
        product: code,
        label: catalog.labels[code] || (code ? code : "未识别"),
        ruleset: meta.name,
        rulesetLabel: meta.label || meta.title,
        rulesetTitle: meta.title
      };
    }),
    rules: {
      exposure: { id: catalog.general.id, name: catalog.general.name, title: catalog.general.title },
      exposureTabs: catalog.tabs.map((item) => ({ name: item.name, title: item.title, label: item.label, seq: item.seq })),
      ead: Object.entries(eadConfig).flatMap(([product, item]) => (item.rules || []).map((rule) => ({
        id: rule.id,
        product,
        name: rule.name,
        formula: rule.formula,
        side: item.side,
        clause: rule.clause,
        status: rule.status
      }))),
      crm: Object.values(crm).map((item) => ({
        code: item.code,
        needed: item.needed,
        reason: item.reason,
        maxSlots: item.maxSlots,
        columns: item.columns,
        types: item.types.map((type) => ({ code: type.code, name: type.name }))
      }))
    },
    summary: out.summary,
    byClass: out.byClass,
    byProduct: out.byProduct,
    products,
    results: out.results.map((row, index) => ({
      loanId: row.loanId,
      customer: row.customer,
      name: row.name,
      product: row.product,
      sheet: prepared[index] && prepared[index].raw ? prepared[index].raw.sheet || "" : "",
      excelRow: prepared[index] ? prepared[index].excelRow || 0 : 0,
      rulesetLabel: row.rulesetLabel || "",
      balance: row.std ? row.std.balance : null,
      exposureClass: row.exposureClass,
      exposureSubClass: row.exposureSubClass,
      matchedRule: row.matchedRule,
      riskWeight: row.riskWeight,
      onEad: row.onEad,
      offEad: row.offEad,
      ead: row.ead,
      rwa: row.rwa,
      status: row.status,
      reference: row.reference,
      exceptions: row.exceptions || [],
      eadFormula: row.stages && row.stages.ead && row.stages.ead.result ? row.stages.ead.result.formula : "",
      eadSteps: row.stages && row.stages.ead && row.stages.ead.result ? row.stages.ead.result.steps || [] : [],
      rwaSteps: row.stages && row.stages.rwa && row.stages.rwa.result ? row.stages.rwa.result.steps || [] : [],
      crm: row.crm || null
    })).map((row) => ({
      ...row,
      ead: row.ead == null ? null : round2(row.ead),
      onEad: row.onEad == null ? null : round2(row.onEad),
      offEad: row.offEad == null ? null : round2(row.offEad),
      rwa: row.rwa == null ? null : round2(row.rwa)
    }))
  };
  return pack;
}

export async function measureDemo() {
  if (cached) return cached;
  const mock = require(path.join(root, "server/data/mock_loans.cjs"));
  cached = await measureLoans(mock.MOCK_LOANS, {
    sheets: ["term-Loan", "Bonds", "Mortgage", "212 222 存放同业", "額度詳情表"],
    headerRow: 14,
    headers: mock.RAW_SHEET_HEADERS,
    sourceFile: ""
  });
  return cached;
}

function stampNow() {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function uid(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 6).toUpperCase();
}

function hashBuffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

export async function measureProductCatalog(body = {}) {
  const schema = await buildMeasureSchema({
    version: String(body.version || ""),
    jurisdiction: String(body.jurisdiction || ""),
    snapshotId: String(body.snapshotId || "")
  });
  return {
    source: schema.source,
    version: schema.version,
    jurisdiction: schema.jurisdiction,
    snapshotId: schema.snapshotId,
    layoutVersion: schema.layoutVersion,
    fingerprint: schema.fingerprint,
    contractVersion: schema.contractVersion || "",
    fingerprints: schema.fingerprints || {},
    products: schema.products
  };
}

export async function measureTemplateDownload(body = {}) {
  const products = Array.isArray(body.products) ? body.products.map(String).filter(Boolean) : [];
  if (!products.length) {
    const error = new Error("请先选择要导入的产品");
    error.status = 400;
    throw error;
  }
  const schema = await buildMeasureSchema({
    version: String(body.version || ""),
    jurisdiction: String(body.jurisdiction || ""),
    snapshotId: String(body.snapshotId || "")
  });
  const selected = selectedSchema(schema, products);
  const missing = products.filter((code) => !selected.products.some((product) => product.code === code));
  if (missing.length) {
    const error = new Error("产品不在当前监管配置中：" + missing.join("、"));
    error.status = 400;
    throw error;
  }
  const blocked = selected.products.filter((product) => product.readiness.status === "blocked");
  if (blocked.length) {
    const error = new Error("以下产品配置不完整，不能生成模板：" + blocked.map((product) => product.code + "（" + product.readiness.blockers.join("；") + "）").join("；"));
    error.status = 409;
    error.code = "TEMPLATE_NOT_READY";
    error.data = { products: blocked.map((product) => ({ code: product.code, readiness: product.readiness })) };
    throw error;
  }
  const buffer = await generateMeasureTemplate(selected);
  return {
    filename: "RWA计量模板_" + selected.products.map((product) => product.code).join("_") + ".xlsx",
    buffer,
    meta: {
      templateId: selected.templateId,
      templateFingerprint: selected.fingerprint,
      contractVersion: selected.contractVersion || "",
      layoutVersion: selected.layoutVersion,
      fingerprints: selected.fingerprints || {},
      version: selected.version,
      jurisdiction: selected.jurisdiction,
      snapshotId: selected.snapshotId,
      products: selected.products.map((product) => product.code)
    }
  };
}

async function persistImportBatch({ id, body, schema, templateMeta, productBySheet, file, fileHash, loans, validation }) {
  const issuesByLoan = new Map();
  (validation.issues || []).forEach((item) => {
    if (!item.loanId) return;
    if (!issuesByLoan.has(item.loanId)) issuesByLoan.set(item.loanId, []);
    issuesByLoan.get(item.loanId).push(item);
  });
  const dir = path.join(root, "output", "imports", id);
  let filePath = "";
  try {
    mkdirSync(dir, { recursive: true });
    filePath = path.join(dir, "source.xlsx");
    writeFileSync(filePath, file.buffer || file);
  } catch (err) {
    console.error("[measure-import-file]", err.message);
  }
  const createdAt = stampNow();
  const summary = {
    ...validation.summary,
    warnings: (validation.issues || []).filter((item) => item.severity === "WARNING").length,
    templateWarnings: (schema.products || []).flatMap((product) => product.readiness.warnings || []).slice(0, 30),
    contract: {
      contractVersion: templateMeta.contractVersion || "",
      layoutVersion: templateMeta.layoutVersion || "",
      layoutFingerprint: templateMeta.layoutFingerprint || "",
      schemaFingerprint: templateMeta.schemaFingerprint || "",
      configFingerprint: templateMeta.configFingerprint || "",
      templateFingerprint: templateMeta.templateFingerprint || ""
    }
  };
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO measure_import_batch
        (id, task_id, sub_id, rule_version_id, version, jurisdiction, snapshot_id, template_id, template_fingerprint,
         selected_products_json, product_by_sheet_json, file_name, file_hash, file_path, status,
         row_count, success_count, error_count, warning_count, summary_json, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, String(body.taskId || ""), String(body.subId || ""), "", String(schema.version || ""),
        String(schema.jurisdiction || ""), String(schema.snapshotId || ""), String(templateMeta.templateId || ""),
        String(templateMeta.templateFingerprint || ""),
        JSON.stringify((schema.products || []).map((product) => product.code)),
        JSON.stringify(productBySheet || {}),
        String(file.name || ""), fileHash, filePath,
        (validation.summary.error || 0) > 0 ? "invalid" : "validated",
        loans.length,
        loans.length - (validation.summary.rowsWithError || 0),
        validation.summary.error || 0,
        validation.summary.warning || 0,
        JSON.stringify(summary), String(body.actor || ""), createdAt, createdAt
      ]
    );
    for (const loan of loans) {
      const list = issuesByLoan.get(loan.id) || [];
      await conn.query(
        `INSERT INTO measure_import_row
          (import_batch_id, sheet_name, excel_row, loan_id, product_family, product_code,
           raw_json, normalized_json, issues_json, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, String(loan.sheet || ""), Number(loan.excelRow) || 0, String(loan.id || ""),
          String(loan.product || ""), String(loan.productCode || ""),
          JSON.stringify(loan.raw || {}), JSON.stringify(loan.templateValues || {}), JSON.stringify(list),
          list.some((item) => item.severity === "ERROR") ? "error" : list.some((item) => item.severity === "WARNING") ? "warning" : "ok"
        ]
      );
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    console.error("[measure-import-batch]", err.message);
    return { id, persisted: false, filePath, error: err.message };
  } finally {
    conn.release();
  }
  return { id, persisted: true, filePath };
}

async function buildTemplateImport({ body, stored, buffer, filename }) {
  const version = String(body.version || (stored && stored.version) || "");
  const jurisdiction = String(body.jurisdiction || (stored && stored.jurisdiction) || "");
  const snapshotId = String(body.snapshotId || (stored && stored.snapshotId) || "");
  const baseSchema = (stored && stored.schema) || await buildMeasureSchema({ version, jurisdiction, snapshotId });
  const selectedProducts = Array.isArray(body.selectedProducts)
    ? body.selectedProducts.map(String).filter(Boolean)
    : (stored && stored.selectedProducts) || (baseSchema.products || []).map((product) => product.code);
  const schema = selectedSchema(baseSchema, selectedProducts);
  if (!schema.products.length) {
    const error = new Error("没有可导入的产品，请重新选择产品并下载模板");
    error.status = 400;
    throw error;
  }
  const parsed = await parseTemplateWorkbook(buffer);
  const meta = parsed.meta || {};
  const templateMeta = {
    templateId: String(meta.templateId || (stored && stored.templateMeta && stored.templateMeta.templateId) || ""),
    templateFingerprint: String(meta.templateFingerprint || (stored && stored.templateMeta && stored.templateMeta.templateFingerprint) || ""),
    contractVersion: String(meta.contractVersion || ""),
    layoutVersion: String(meta.layoutVersion || ""),
    layoutFingerprint: String(meta.layoutFingerprint || ""),
    schemaFingerprint: String(meta.schemaFingerprint || ""),
    configFingerprint: String(meta.configFingerprint || ""),
    version: String(meta.version || version),
    jurisdiction: String(meta.jurisdiction || jurisdiction),
    snapshotId: String(meta.snapshotId || snapshotId)
  };
  const currentFingerprints = schema.fingerprints || {};
  if (templateMeta.layoutFingerprint && currentFingerprints.layoutFingerprint
    && templateMeta.layoutFingerprint !== currentFingerprints.layoutFingerprint) {
    const error = new Error("模板结构已变化，请重新下载模板后再导入");
    error.status = 409;
    error.code = "TEMPLATE_LAYOUT_CHANGED";
    return { error };
  }
  if (templateMeta.schemaFingerprint && currentFingerprints.schemaFingerprint
    && templateMeta.schemaFingerprint !== currentFingerprints.schemaFingerprint) {
    const error = new Error("模板字段或数据标准已变化，请重新下载模板后再导入");
    error.status = 409;
    error.code = "TEMPLATE_SCHEMA_CHANGED";
    return { error };
  }
  if (templateMeta.configFingerprint && currentFingerprints.configFingerprint
    && templateMeta.configFingerprint !== currentFingerprints.configFingerprint) {
    const error = new Error("模板对应的监管版本、快照或产品范围已变化，请重新下载模板后再导入");
    error.status = 409;
    error.code = "TEMPLATE_CONFIG_CHANGED";
    return { error };
  }
  if (templateMeta.templateFingerprint && templateMeta.templateFingerprint !== schema.fingerprint) {
    const error = new Error("模板与当前监管配置不一致，请重新下载模板后再导入");
    error.status = 409;
    error.code = "TEMPLATE_STALE";
    return { error };
  }
  if (templateMeta.version && version && templateMeta.version !== version) {
    const error = new Error("模板属于监管版本 " + templateMeta.version + "，与当前版本 " + version + " 不一致，请重新下载模板");
    error.status = 409;
    error.code = "TEMPLATE_VERSION_MISMATCH";
    return { error };
  }
  if (templateMeta.snapshotId && snapshotId && templateMeta.snapshotId !== snapshotId) {
    const error = new Error("模板绑定的配置快照与当前任务快照不一致，请重新下载模板");
    error.status = 409;
    error.code = "TEMPLATE_SNAPSHOT_MISMATCH";
    return { error };
  }
  const productBySheet = (body.productBySheet && typeof body.productBySheet === "object")
    ? body.productBySheet
    : (stored && stored.productBySheet) || meta.productBySheet || {};
  const built = loansFromTemplate(parsed, schema, productBySheet);
  if (body.columns && typeof body.columns === "object") {
    Object.entries(body.columns).forEach(([product, mapping]) => {
      if (!mapping || typeof mapping !== "object") return;
      built.columnsByProduct[product] = Object.assign({}, built.columnsByProduct[product] || {}, mapping);
    });
  }
  built.loans.forEach((loan) => {
    const mapping = built.columnsByProduct[loan.product] || {};
    const values = {};
    Object.entries(mapping).forEach(([fieldCode, header]) => {
      if (!fieldCode || !header) return;
      values[fieldCode] = loan.raw && loan.raw[header] != null ? loan.raw[header] : "";
    });
    loan.templateValues = values;
    loan.std = values;
    const explicitCode = values.product_code || values.productCode;
    if (explicitCode != null && explicitCode !== "") loan.productCode = String(explicitCode).trim();
  });
  if (!built.loans.length) {
    const error = new Error("模板里没有可导入的数据行，请检查数据 Sheet 和产品归属");
    error.status = 400;
    throw error;
  }
  const validation = validateTemplateLoans(built.loans, schema);
  (built.warnings || []).forEach((item) => {
    validation.issues.push({
      code: "SHEET_NOT_MAPPED",
      severity: "WARNING",
      category: "completeness",
      sheet: item.sheet || "",
      excelRow: 0,
      loanId: "",
      productFamily: "",
      productCode: "",
      fieldCode: "",
      fieldName: "",
      rawValue: "",
      expected: "",
      message: item.message || "工作表没有对应到已选产品",
      suggestion: "检查模板 Sheet 名称或产品选择",
      source: "template"
    });
    validation.summary.warning += 1;
  });
  const config = snapshotId ? await loadRwaConfig({ snapshotId, version, jurisdiction, mode: "formal" }) : null;
  const pack = await buildV35Pack({
    loans: built.loans,
    headers: built.headers,
    sheets: parsed.sheets.map((sheet) => sheet.sheet),
    headerRow: 1,
    sourceFile: filename,
    version,
    jurisdiction,
    choices: {
      productById: built.productById,
      columnsByProduct: built.columnsByProduct,
      schema
    },
    config
  });
  pack.intake = Object.assign({}, pack.intake, {
    headerRow: 1,
    headers: built.headers,
    sheets: parsed.sheets.map((sheet) => sheet.sheet),
    loans: pack.intake.loans.map((loan) => Object.assign({}, loan, {
      productCode: loan.productCode || "",
      sheet: loan.sheet || "",
      templateValues: loan.templateValues || {},
      fieldIssues: loan.fieldIssues || []
    }))
  });
  pack.template = {
    templateId: templateMeta.templateId,
    templateFingerprint: schema.fingerprint || templateMeta.templateFingerprint,
    layoutVersion: templateMeta.layoutVersion,
    productBySheet,
    meta
  };
  pack.validation = validation;
  pack.templateMode = true;
  pack.selectedProducts = schema.products.map((product) => product.code);
  const importBatchId = uid("IMP");
  const persisted = await persistImportBatch({
    id: importBatchId,
    body,
    schema,
    templateMeta: Object.assign({}, templateMeta, { templateFingerprint: schema.fingerprint || templateMeta.templateFingerprint }),
    productBySheet,
    file: { name: filename, buffer },
    fileHash: hashBuffer(buffer),
    loans: built.loans,
    validation
  });
  pack.importBatch = {
    id: importBatchId,
    persisted: persisted.persisted,
    filePath: persisted.filePath,
    error: persisted.error || ""
  };
  pack.templateMeta = Object.assign({}, templateMeta, {
    templateFingerprint: schema.fingerprint || templateMeta.templateFingerprint,
    selectedProducts: schema.products.map((product) => product.code),
    productBySheet
  });
  return { pack, schema, validation, productBySheet, importBatchId };
}

export async function readUploadedWorkbook(body) {
  const rawHeaderRow = body && body.headerRow;
  const headerRow = rawHeaderRow === 0 || rawHeaderRow === "0" ? 0 : (Number(rawHeaderRow) || 1);
  let id = String((body && body.uploadId) || "");
  let stored = id && uploads.get(id);
  let buffer = stored && stored.buffer;
  let filename = stored ? stored.filename : String((body && body.filename) || "上传.xlsx");
  if (!buffer) {
    const content = String((body && body.content) || "");
    if (!content) {
      const error = new Error("没有上传文件");
      error.status = 400;
      throw error;
    }
    buffer = Buffer.from(content, "base64");
    id = "UP-" + Date.now().toString(36);
  }
  if (!buffer.length || buffer.length > 20 * 1024 * 1024) {
    const error = new Error("文件是空的，或超过 20MB");
    error.status = 400;
    throw error;
  }
  const templateMode = body && body.templateMode === true
    ? true
    : !!(stored && stored.templateMode);
  if (templateMode) {
    const template = await buildTemplateImport({ body, stored, buffer, filename });
    if (template.error) throw template.error;
    let annotated = null;
    let workbookError = "";
    try {
      annotated = await annotateWorkbook(buffer, template.pack);
    } catch (err) {
      workbookError = err.message || "结果没有写进工作簿";
    }
    rememberUpload(id, {
      buffer,
      filename,
      pack: template.pack,
      annotated,
      workbookError,
      at: Date.now(),
      templateMode: true,
      version: template.pack.version,
      jurisdiction: template.pack.jurisdiction,
      snapshotId: String((body && body.snapshotId) || ""),
      selectedProducts: template.schema.products.map((product) => product.code),
      productBySheet: template.productBySheet,
      schema: template.schema,
      templateMeta: template.pack.templateMeta,
      validation: template.validation,
      importBatchId: template.importBatchId
    });
    return {
      uploadId: id,
      filename,
      sheet: (template.pack.intake.sheets || [])[0] || "",
      sheetsRead: template.pack.intake.sheets || [],
      skipped: [],
      rowCount: template.pack.intake.loans.length,
      truncated: false,
      ...template.pack,
      templateMode: true,
      importBatchId: template.importBatchId,
      templateMeta: template.pack.templateMeta,
      validation: template.validation,
      amountMatched: true,
      workbookReady: !!annotated,
      workbookError
    };
  }
  const parsed = await parseXlsx(buffer, body && body.sheet, headerRow, String((body && body.amountColumn) || ""));
  if (parsed.error) {
    const error = new Error(parsed.error);
    error.status = 400;
    error.data = parsed;
    throw error;
  }
  const master = require(path.join(root, "server/data/master_data.cjs"));
  const mock = require(path.join(root, "server/data/mock_loans.cjs"));
  const pipeline = require(path.join(root, "server/lib/pipeline.cjs"));
  const loans = loansFromRows(parsed.headers, parsed.rows, master, pipeline, mock.PRODUCT_DETECT_RULES);
  const snapshotId = String((body && body.snapshotId) || "");
  const config = snapshotId ? await loadRwaConfig({ snapshotId, mode: "formal" }) : null;
  const version = String((body && body.version) || (config && config.version) || "");
  const docs = config ? config.docs : (version ? await versionRuleDocuments(version) : null);
  let pack;
  if (docs && docs.registry && docs.classification) {
    pack = await buildV35Pack({
      loans,
      headers: parsed.headers,
      sheets: parsed.sheets,
      headerRow: parsed.headerRow,
      sourceFile: filename,
      version,
      jurisdiction: String((body && body.jurisdiction) || ""),
      choices: choicesOf(body),
      config
    });
  } else {
    pack = await measureLoans(loans, {
      sheets: parsed.sheets,
      headerRow: parsed.headerRow,
      headers: parsed.headers,
      sourceFile: filename
    }, choicesOf(body));
  }
  let annotated = null;
  let workbookError = "";
  try {
    annotated = await annotateWorkbook(buffer, pack);
  } catch (err) {
    workbookError = err.message || "结果没有写进工作簿";
  }
  rememberUpload(id, { buffer, filename, pack, annotated, workbookError, at: Date.now() });
  return {
    uploadId: id,
    filename,
    sheet: parsed.sheet,
    sheetsRead: parsed.sheetsRead || [parsed.sheet],
    skipped: parsed.skipped || [],
    rowCount: parsed.rowCount,
    truncated: parsed.truncated,
    ...pack,
    headerRow: parsed.headerRow,
    headerCandidates: parsed.headerCandidates || [],
    amountColumn: parsed.amountColumn || "",
    amountMatched: parsed.amountMatched !== false,
    workbookReady: !!annotated,
    workbookError
  };
}

const RESULT_TITLES = [
  "产品类型",
  "暴露分类",
  "暴露大类",
  "暴露子类",
  "命中规则",
  "风险权重",
  "表内 EAD",
  "表外 EAD",
  "EAD",
  "EAD 公式",
  "信用风险 RWA",
  "计量状态",
  "监管依据",
  "信用风险缓释",
  "EAD 计算步骤",
  "风险权重与 RWA",
  "提示"
];

const LINE_STATUS = { ok: "正常", warning: "待复核", exception: "异常" };

function stepText(steps) {
  return (steps || []).map((step) => {
    const shown = step.display != null ? step.display : (step.value == null ? "" : String(step.value));
    const head = step.n + ". " + step.label + (shown === "" ? "" : " " + shown);
    return step.note ? head + " " + step.note : head;
  }).join("\n");
}

function resultCells(row, products) {
  const ref = row.reference || {};
  const basis = [ref.doc, ref.clause].filter(Boolean).join(" ");
  return [
    (products && products[row.product]) || row.product || "未识别",
    row.rulesetLabel || "—",
    row.exposureClass || "未分类",
    row.exposureSubClass || "—",
    row.matchedRule || "—",
    weightText(row.riskWeight) || "—",
    row.onEad == null ? null : Number(row.onEad),
    row.offEad == null ? null : Number(row.offEad),
    row.ead == null ? null : Number(row.ead),
    row.eadFormula || "—",
    row.rwa == null ? null : Number(row.rwa),
    LINE_STATUS[row.status] || row.status || "",
    basis || "—",
    row.crm && row.crm.note ? row.crm.note : "—",
    stepText(row.eadSteps) || "—",
    stepText(row.rwaSteps) || "—",
    (row.exceptions || []).map((item) => item.text).filter(Boolean).join("\n")
  ];
}

function runPython(script, stdin) {
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", script]);
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        const error = new Error("结果没有写进工作簿");
        error.status = 400;
        error.cause = err;
        reject(error);
        return;
      }
      try { resolve(JSON.parse(out)); }
      catch (parseError) { reject(parseError); }
    });
    child.stdin.end(stdin);
  });
}

function annotateWorkbook(buffer, pack) {
  const sheets = {};
  (pack.results || []).forEach((row) => {
    if (!row.sheet || !row.excelRow) return;
    if (!sheets[row.sheet]) sheets[row.sheet] = [];
    sheets[row.sheet].push({ row: row.excelRow, values: resultCells(row, pack.products) });
  });
  if (!Object.keys(sheets).length) {
    const error = new Error("没有对上工作表行，结果没有写入");
    error.status = 400;
    throw error;
  }
  const payload = JSON.stringify({
    xlsx: buffer.toString("base64"),
    headerRow: Number(pack.intake && pack.intake.headerRow) || 1,
    columns: RESULT_TITLES,
    sheets
  });
  return runPython(WRITE_XLSX, payload).then((parsed) => {
    if (!parsed || parsed.error || !parsed.content) {
      const error = new Error((parsed && parsed.error) || "结果没有写进工作簿");
      error.status = 400;
      throw error;
    }
    return Buffer.from(parsed.content, "base64");
  });
}

export function annotatedUpload(uploadId) {
  const stored = uploads.get(String(uploadId || ""));
  if (!stored || !stored.annotated) {
    const error = new Error(stored && stored.workbookError ? stored.workbookError : "上传的工作簿已经不在，请重新导入后再下载");
    error.status = 400;
    throw error;
  }
  const filename = String(stored.filename || "上传.xlsx").replace(/\.(xlsx|xlsm)$/i, "");
  return { filename: filename + "_风险暴露分类.xlsx", buffer: stored.annotated };
}

const CLASSIFY_WEIGHT = `
import json, sys
from agent.steps.weight.program import run
done = run({"source": sys.argv[1], "dest": sys.argv[2]})
result = done.get("result") or {}
rows = []
for row in result.get("process_rows") or []:
    weight = row.get("weight")
    rows.append({
        "sheet": row.get("sheet") or "",
        "excelRow": row.get("excel_row"),
        "exposure": row.get("exposure") or "",
        "weight": weight if isinstance(weight, (int, float)) else None,
        "trace": row.get("trace") or ""
    })
print(json.dumps({
    "stopped": bool(done.get("stopped")),
    "stopReason": done.get("stop_reason") or "",
    "annotated": done.get("annotated") or "",
    "traceFile": done.get("trace_file") or "",
    "note": result.get("note") or "",
    "plan": result.get("sheet_plan") or [],
    "rows": rows
}, ensure_ascii=False))
`;

const CLASSIFY_LOANS = `
import json, sys
from agent.steps.weight.classify import classify_loans
payload = json.load(sys.stdin)
print(json.dumps(classify_loans(payload), ensure_ascii=False))
`;

async function runClassifyLoans(payload) {
  const env = await llmEnv();
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", CLASSIFY_LOANS], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: root + path.delimiter + (process.env.PYTHONPATH || ""), ...env }
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), 300000);
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const text = (err || out || "").trim();
        const line = text.split("\n").map((item) => item.trim()).filter((item) => item.startsWith("ValueError:") || item.startsWith("RuntimeError:")).pop();
        const message = line ? line.replace(/^(ValueError|RuntimeError):\s*/, "") : (text.slice(-300) || "逐笔分类没有完成");
        const error = new Error(message);
        error.status = 400;
        reject(error);
        return;
      }
      const line = out.trim().split("\n").filter((item) => item.startsWith("{")).pop() || out;
      try { resolve(JSON.parse(line)); }
      catch (parseError) { reject(new Error("逐笔分类没有返回结果")); }
    });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
  });
}

function mappingSnapshot(pack) {
  const out = {};
  Object.entries((pack && pack.intake && pack.intake.mappings) || {}).forEach(([code, suggestions]) => {
    const rows = [];
    (suggestions || []).forEach((item) => {
      if (!item) return;
      rows.push({
        stdField: item.stdField || "",
        stdCode: item.stdCode || "",
        ruleField: item.ruleField || "",
        required: !!item.required,
        column: item.column || "",
        source: item.source || ""
      });
    });
    if (rows.length) out[code] = rows;
  });
  return out;
}

function applyLoanClassification(pack, rows, uploadId) {
  const byId = new Map();
  (rows || []).forEach((row) => { if (row && row.loanId) byId.set(String(row.loanId), row); });
  let matched = 0;
  (pack.results || []).forEach((row) => {
    const hit = byId.get(String(row.loanId));
    if (!hit) {
      row.rulesetLabel = "风险暴露划分";
      row.exposureClass = "未分类";
      row.exposureSubClass = "";
      row.matchedRule = "";
      row.matchedRuleId = "";
      row.riskWeight = null;
      row.riskWeightText = "";
      row.rwa = null;
      row.status = "exception";
      row.exceptions = [{ level: "error", text: "分类结果没有这一笔" }];
      row.classificationTrace = "";
      row.classificationDocument = null;
      row.traceUrl = "";
      return;
    }
    matched += 1;
    row.rulesetLabel = (hit.document && hit.document.title) || "风险暴露划分";
    row.exposureClass = hit.exposureClass || "未分类";
    row.exposureSubClass = hit.exposureSubClass || "";
    row.matchedRule = hit.path || "";
    row.matchedRuleId = hit.ruleId || "";
    row.riskWeight = hit.weight == null ? null : Number(hit.weight);
    row.riskWeightText = hit.weightText || "";
    row.status = hit.status || "exception";
    row.classificationTrace = hit.traceFile || "";
    row.classificationDocument = hit.document || null;
    row.traceUrl = hit.traceFile
      ? "/api/measure/classify/trace/" + encodeURIComponent(String(uploadId || "")) + "/" + encodeURIComponent(String(hit.traceFile).split("/").pop())
      : "";
    const ead = row.ead == null ? hit.ead : Number(row.ead);
    row.rwa = ead == null || row.riskWeight == null ? null : round2(Number(ead) * row.riskWeight);
    const kept = (row.exceptions || []).filter((item) => !/风险暴露|未分类|未归类/.test(item.text || ""));
    if (hit.status === "exception") kept.push({ level: "error", text: "风险暴露划分没有命中，需要补齐字段或核对取值" });
    if (hit.status === "warning" && row.riskWeight == null) kept.push({ level: "warn", text: "风险暴露划分已命中，但权重需要人工确认" });
    row.exceptions = kept;
  });
  pack.ruleset = "exposure_document";
  pack.rulesetTitle = "风险暴露划分";
  refreshPackTotals(pack);
  return matched;
}

export function readClassifyTrace(uploadId, file) {
  const safeUpload = String(uploadId || "").replace(/[^\w.-]+/g, "_").slice(0, 100);
  const safeFile = path.basename(String(file || ""));
  if (!safeUpload || !safeFile.endsWith(".md")) {
    const error = new Error("留痕文件无效");
    error.status = 400;
    throw error;
  }
  const base = path.join(root, "output", "traces", "step5");
  const target = path.join(base, safeUpload, safeFile);
  if (!target.startsWith(base + path.sep)) {
    const error = new Error("留痕文件无效");
    error.status = 400;
    throw error;
  }
  if (!existsSync(target)) {
    const error = new Error("留痕文件不存在");
    error.status = 404;
    throw error;
  }
  return readFileSync(target, "utf8");
}

async function runWeight(source, dest) {
  const env = await llmEnv();
  return new Promise((resolve, reject) => {
    const child = spawn(pythonBin(), ["-c", CLASSIFY_WEIGHT, source, dest], {
      cwd: root,
      env: { ...process.env, PYTHONPATH: root + path.delimiter + (process.env.PYTHONPATH || ""), ...env }
    });
    let out = "";
    let err = "";
    const timer = setTimeout(() => child.kill(), 300000);
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { err += chunk; });
    child.on("error", reject);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        const text = (err || out || "").trim();
        const line = text.split("\n").map((item) => item.trim()).filter((item) => item.startsWith("ValueError:") || item.startsWith("RuntimeError:")).pop();
        const message = line ? line.replace(/^(ValueError|RuntimeError):\s*/, "") : (text.slice(-300) || "权重计算没有完成");
        const error = new Error(message);
        error.status = 400;
        reject(error);
        return;
      }
      const line = out.trim().split("\n").filter((item) => item.startsWith("{")).pop() || out;
      try { resolve(JSON.parse(line)); }
      catch (parseError) {
        const error = new Error("权重计算没有返回逐笔结果");
        error.status = 400;
        error.cause = parseError;
        reject(error);
      }
    });
  });
}

function refreshPackTotals(pack) {
  const results = pack.results || [];
  const summary = pack.summary || {};
  summary.total = results.length;
  summary.ok = results.filter((row) => row.status === "ok").length;
  summary.warning = results.filter((row) => row.status === "warning").length;
  summary.exception = results.filter((row) => row.status === "exception").length;
  summary.rwa = round2(results.reduce((sum, row) => sum + (Number(row.rwa) || 0), 0));
  summary.rwaRate = summary.ead ? round4(summary.rwa / summary.ead) : 0;
  const byClass = {};
  results.forEach((row) => {
    const key = row.exposureClass || "未分类";
    const item = byClass[key] || { count: 0, ead: 0, rwa: 0 };
    item.count += 1;
    item.ead += Number(row.ead) || 0;
    item.rwa += Number(row.rwa) || 0;
    byClass[key] = item;
  });
  Object.values(byClass).forEach((item) => {
    item.ead = round2(item.ead);
    item.rwa = round2(item.rwa);
  });
  pack.summary = summary;
  pack.byClass = byClass;
}

function applyWeightRows(pack, rows) {
  const byKey = new Map();
  rows.forEach((row) => {
    const excelRow = Number(row.excelRow);
    if (!row.sheet || !excelRow) return;
    byKey.set(row.sheet + "\n" + excelRow, row);
  });
  let matched = 0;
  (pack.results || []).forEach((row) => {
    const hit = byKey.get((row.sheet || "") + "\n" + Number(row.excelRow));
    row.rulesetLabel = "风险暴露分类";
    if (!hit) {
      row.exposureClass = "未分类";
      row.exposureSubClass = "";
      row.matchedRule = "";
      row.riskWeight = null;
      row.rwa = null;
      row.status = "exception";
      row.exceptions = [{ level: "error", text: "权重计算没有这一行" }];
      return;
    }
    matched += 1;
    const text = String(hit.exposure || "");
    const parts = text.split(" · ");
    row.exposureClass = parts[0] || "未分类";
    row.exposureSubClass = parts.length > 1 ? parts.slice(1).join(" · ") : "";
    row.matchedRule = hit.trace || "";
    if (hit.weight == null || Number.isNaN(Number(hit.weight))) {
      row.riskWeight = null;
      row.rwa = null;
      row.status = "exception";
      return;
    }
    row.riskWeight = Number(hit.weight);
    if (row.ead == null) {
      row.rwa = null;
      row.status = "exception";
      return;
    }
    row.rwa = round2(Number(row.ead) * row.riskWeight);
    const errors = (row.exceptions || []).filter((item) => item.level === "error" && !/风险权重|未归类|暴露分类/.test(item.text || ""));
    row.status = errors.length ? "exception" : ((row.exceptions || []).some((item) => item.level === "warn") ? "warning" : "ok");
  });
  pack.ruleset = "cn_sa_exposure_class";
  pack.rulesetTitle = "风险暴露分类";
  refreshPackTotals(pack);
  return matched;
}

export async function classifyUpload(uploadId, version = "", snapshotId = "") {
  const stored = uploads.get(String(uploadId || ""));
  if (!stored || !stored.buffer || !stored.pack) {
    const error = new Error("上传的工作簿已经不在，请重新导入后再执行分类");
    error.status = 400;
    throw error;
  }
  const config = snapshotId ? await loadRwaConfig({ snapshotId, mode: "formal" }) : null;
  const versionDocs = config ? config.docs : (version ? await versionRuleDocuments(version) : null);
  if (versionDocs && versionDocs.registry && versionDocs.classification) {
    const pack = await classifyV35Pack(stored.pack, version, stored.pack.jurisdiction || "", config);
    stored.pack = pack;
    try {
      stored.annotated = await annotateWorkbook(stored.buffer, stored.pack);
      stored.workbookError = "";
    } catch (err) {
      stored.workbookError = err.message || "结果没有写进工作簿";
      stored.annotated = null;
    }
    return {
      ...stored.pack,
      uploadId,
      workbookReady: !!stored.annotated,
      workbookError: stored.workbookError || "",
      classificationRows: stored.pack.results.map((row) => ({
        loanId: row.loanId,
        exposureClass: row.exposureClass,
        exposureSubClass: row.exposureSubClass,
        ruleId: row.matchedRuleId,
        path: row.matchedRule,
        status: row.status
      }))
    };
  }
  const catalog = await loadCatalog(version);
  const resultById = new Map(
    ((stored.pack.results || [])).map((row) => [String(row.loanId), row])
  );
  const loans = ((stored.pack.intake && stored.pack.intake.loans) || []).map((loan) => {
    const shown = resultById.get(String(loan.id)) || {};
    const raw = loan.raw || {};
    const std = loan.std || {};
    return {
      id: loan.id,
      sheet: raw.sheet || shown.sheet || "",
      excelRow: loan.excelRow || shown.excelRow || 0,
      customer: loan.customer || shown.customer || "",
      name: loan.name || shown.name || "",
      product: loan.product || "",
      productLabel: catalog.labels[loan.product] || loan.product || "",
      balance: std.balance == null || !Number.isFinite(Number(std.balance)) ? null : Number(std.balance),
      raw,
      std
    };
  });
  if (!loans.length) {
    const error = new Error("没有可以分类的债项");
    error.status = 400;
    throw error;
  }

  const productCodes = [...new Set(loans.map((loan) => loan.product).filter(Boolean))];
  const documents = {};
  productCodes.forEach((code) => {
    const match = documentMatchForProduct(catalog.labels[code] || "", catalog.tabs, catalog.general);
    const chosen = match.item;
    if (!chosen) return;
    documents[code] = {
      id: chosen.id,
      name: chosen.name,
      title: chosen.title,
      label: chosen.label || "",
      ruleVersion: chosen.ruleVersion || "",
      sourceFile: chosen.sourceFile || "",
      matchedBy: match.matchedBy,
      productLabel: catalog.labels[code] || code,
      body: chosen.doc
    };
  });
  let general = null;
  if (catalog.general) {
    general = {
      id: catalog.general.id,
      name: catalog.general.name,
      title: catalog.general.title,
      label: catalog.general.label || "通用",
      ruleVersion: catalog.general.ruleVersion || "",
      sourceFile: catalog.general.sourceFile || "",
      matchedBy: "通用规则，产品没有专属分类文档时使用",
      productLabel: "通用",
      body: catalog.general.doc
    };
  }

  const done = await runClassifyLoans({
    uploadId,
    version,
    loans,
    mappings: mappingSnapshot(stored.pack),
    documents,
    general
  });
  const matched = applyLoanClassification(stored.pack, done.rows || [], uploadId);
  if (!matched) {
    const error = new Error("逐笔分类没有对上上传的债项");
    error.status = 400;
    throw error;
  }

  let workbookError = "";
  try {
    stored.annotated = await annotateWorkbook(stored.buffer, stored.pack);
  } catch (err) {
    workbookError = err.message || "结果没有写进工作簿";
    stored.annotated = null;
  }
  stored.workbookError = workbookError;
  stored.traceDir = done.traceDir || "";
  stored.classificationRows = done.rows || [];
  return {
    ...stored.pack,
    workbookReady: !!stored.annotated,
    workbookError,
    traceDir: stored.traceDir,
    classificationRows: stored.classificationRows,
    classification: {
      summary: done.summary || {},
      traceDir: done.traceDir || "",
      version: done.version || version,
      documents: Object.fromEntries(Object.entries(documents).map(([code, item]) => [code, {
        id: item.id,
        name: item.name,
        title: item.title,
        label: item.label,
        ruleVersion: item.ruleVersion,
        matchedBy: item.matchedBy,
        productLabel: item.productLabel
      }]))
    }
  };
}

export async function weightUpload(uploadId, version = "", snapshotId = "") {
  const stored = uploads.get(String(uploadId || ""));
  if (!stored || !stored.pack) {
    const error = new Error("上传的工作簿已经不在，请重新导入后再计算风险权重");
    error.status = 400;
    throw error;
  }
  const config = snapshotId ? await loadRwaConfig({ snapshotId, mode: "formal" }) : null;
  const ruleVersion = version || (config && config.version) || stored.pack.version || "";
  const docs = config ? config.docs : (ruleVersion ? await versionRuleDocuments(ruleVersion) : null);
  if (!docs || !docs.registry || !docs.weight) {
    const error = new Error("当前监管版本没有 V3.5 风险权重规则文档");
    error.status = 400;
    throw error;
  }
  stored.pack = await weightV35Pack(stored.pack, ruleVersion, stored.pack.jurisdiction || "", config);
  stored.pack = await finalizeV35Pack(stored.pack, ruleVersion, config);
  try {
    stored.annotated = await annotateWorkbook(stored.buffer, stored.pack);
    stored.workbookError = "";
  } catch (err) {
    stored.workbookError = err.message || "结果没有写进工作簿";
    stored.annotated = null;
  }
  return {
    ...stored.pack,
    uploadId,
    workbookReady: !!stored.annotated,
    workbookError: stored.workbookError || ""
  };
}

function weightText(value) {
  if (value == null || Number.isNaN(Number(value))) return "";
  const pct = Math.round(Number(value) * 1000) / 10;
  return (Number.isInteger(pct) ? String(pct) : String(pct)) + "%";
}

function lineDetail(row) {
  return {
    productCode: row.productCode || "",
    source: row.source || {
      sheet: row.sheet || "",
      excelRow: row.excelRow || 0
    },
    fieldIssues: row.fieldIssues || [],
    validation: row.fieldIssues && row.fieldIssues.length
      ? {
        errors: row.fieldIssues.filter((item) => item.severity === "ERROR"),
        warnings: row.fieldIssues.filter((item) => item.severity === "WARNING")
      }
      : undefined,
    customer: row.customer,
    name: row.name,
    balance: row.balance,
    exposureSubClass: row.exposureSubClass,
    matchedRule: row.matchedRule,
    riskWeight: row.riskWeight,
    onEad: row.onEad,
    offEad: row.offEad,
    ead: row.ead,
    rwa: row.rwa,
    reference: row.reference,
    exceptions: row.exceptions || [],
    eadFormula: row.eadFormula || "",
    eadSteps: row.eadSteps || [],
    rwaSteps: row.rwaSteps || [],
    crm: row.crm || null,
    classification: row.classification || null,
    weight: row.weight || null,
    facts: row.facts || null
  };
}

let chosenDemo = null;

export async function applyMeasureChoices(body) {
  const choices = choicesOf(body);
  if (body && body.uploadId) return readUploadedWorkbook(body);
  const mock = require(path.join(root, "server/data/mock_loans.cjs"));
  const pack = await measureLoans(mock.MOCK_LOANS, {
    sheets: ["term-Loan", "Bonds", "Mortgage", "212 222 存放同业", "額度詳情表"],
    headerRow: 14,
    headers: mock.RAW_SHEET_HEADERS,
    sourceFile: ""
  }, choices);
  const choiceId = "CH-" + Date.now().toString(36);
  chosenDemo = { id: choiceId, pack };
  return { choiceId, ...pack };
}

export async function readMeasureImportBatch(id) {
  const rows = await query("SELECT * FROM measure_import_batch WHERE id = ? LIMIT 1", [String(id || "")]);
  const batch = rows[0];
  if (!batch) {
    const error = new Error("没有这个导入批次");
    error.status = 404;
    throw error;
  }
  const items = await query(
    `SELECT sheet_name AS sheetName, excel_row AS excelRow, loan_id AS loanId,
            product_family AS productFamily, product_code AS productCode,
            raw_json AS raw, normalized_json AS normalized, issues_json AS issues, status
     FROM measure_import_row WHERE import_batch_id = ? ORDER BY sheet_name, excel_row`,
    [String(id || "")]
  );
  const parse = (value, fallback) => {
    if (value == null) return fallback;
    if (typeof value === "object") return value;
    try { return JSON.parse(value); } catch { return fallback; }
  };
  return {
    id: batch.id,
    taskId: batch.task_id || "",
    subId: batch.sub_id || "",
    version: batch.version || "",
    jurisdiction: batch.jurisdiction || "",
    snapshotId: batch.snapshot_id || "",
    templateId: batch.template_id || "",
    templateFingerprint: batch.template_fingerprint || "",
    selectedProducts: parse(batch.selected_products_json, []),
    productBySheet: parse(batch.product_by_sheet_json, {}),
    fileName: batch.file_name || "",
    fileHash: batch.file_hash || "",
    status: batch.status || "",
    rowCount: Number(batch.row_count) || 0,
    successCount: Number(batch.success_count) || 0,
    errorCount: Number(batch.error_count) || 0,
    warningCount: Number(batch.warning_count) || 0,
    summary: parse(batch.summary_json, {}),
    rows: items.map((row) => ({
      ...row,
      raw: parse(row.raw, {}),
      normalized: parse(row.normalized, {}),
      issues: parse(row.issues, [])
    })),
    createdAt: batch.created_at || "",
    updatedAt: batch.updated_at || ""
  };
}

export async function saveMeasureRun(body) {
  const name = String((body && body.name) || "").trim();
  if (!name) {
    const error = new Error("请填写计量批次名称");
    error.status = 400;
    throw error;
  }
  const importBatchId = String((body && body.importBatchId) || "");
  const requestId = String((body && body.requestId) || "");
  if (importBatchId || requestId) {
    const existing = await query(
      "SELECT * FROM measure_batch WHERE (import_batch_id = ? AND import_batch_id <> '') OR (request_id = ? AND request_id <> '') LIMIT 1",
      [importBatchId, requestId]
    );
    if (existing[0]) {
      return {
        id: existing[0].id,
        name: existing[0].name,
        institution: existing[0].institution,
        jurisdiction: existing[0].jurisdiction,
        version: existing[0].version,
        baseDate: existing[0].base_date,
        imported: existing[0].imported,
        success: existing[0].success_count,
        exception: existing[0].exception_count,
        ead: Number(existing[0].ead),
        rwa: Number(existing[0].rwa),
        status: existing[0].status,
        snapshotId: existing[0].snapshot_id || "",
        importBatchId: existing[0].import_batch_id || "",
        idempotent: true
      };
    }
  }
  const taken = await query("SELECT id FROM measure_batch WHERE name = ? LIMIT 1", [name]);
  if (taken.length) {
    const error = new Error("已经有这个批次名称。每次执行要用不同的批次名称");
    error.status = 400;
    throw error;
  }
  const uploaded = body && body.uploadId && uploads.get(body.uploadId);
  const chosen = body && body.choiceId && chosenDemo && chosenDemo.id === body.choiceId ? chosenDemo.pack : null;
  const data = uploaded ? uploaded.pack : (chosen || await measureDemo());
  if (uploaded && uploaded.validation && Number(uploaded.validation.summary && uploaded.validation.summary.error) > 0) {
    const error = new Error("导入数据存在 " + uploaded.validation.summary.error + " 个阻断错误，请先修复数据质量问题");
    error.status = 409;
    error.code = "IMPORT_INVALID";
    error.data = { validation: uploaded.validation };
    throw error;
  }
  const effectiveImportBatchId = importBatchId || (uploaded && uploaded.importBatchId) || "";
  const templateMeta = (uploaded && uploaded.templateMeta) || {};
  const effectiveTemplateId = String((body && body.templateId) || templateMeta.templateId || "");
  const effectiveTemplateFingerprint = String((body && body.templateFingerprint) || templateMeta.templateFingerprint || "");
  const resultRows = Array.isArray(data.results) ? data.results : [];
  if (!resultRows.length) {
    const error = new Error("这批数据还没有计量结果，不能写入正式批次");
    error.status = 409;
    throw error;
  }
  const missingEad = resultRows.filter((row) => row.ead == null || row.ead === "" || Number.isNaN(Number(row.ead)));
  const missingWeight = resultRows.filter((row) => row.riskWeight == null || Number.isNaN(Number(row.riskWeight)));
  if (missingEad.length || missingWeight.length) {
    const parts = [];
    if (missingEad.length) parts.push(missingEad.length + " 笔没有 EAD");
    if (missingWeight.length) parts.push(missingWeight.length + " 笔没有风险权重");
    const error = new Error("计量结果不完整：" + parts.join("，") + "。请先在第七步核对 EAD 配置、在第六步核对风险权重，再写入正式批次");
    error.status = 409;
    error.code = "RESULT_INCOMPLETE";
    throw error;
  }
  const now = new Date();
  const id = "BATCH-" + now.toISOString().slice(0, 10).replace(/-/g, "") + "-" + Math.random().toString(36).slice(2, 6).toUpperCase();
  const createdAt = now.toISOString().slice(0, 19).replace("T", " ");
  const rules = {
    ...(data.rules || {}),
    products: data.products,
    ruleset: data.ruleset,
    rulesetTitle: data.rulesetTitle,
    summary: data.summary,
    sourceFile: data.sourceFile || "",
    importBatchId: effectiveImportBatchId,
    templateId: effectiveTemplateId,
    templateFingerprint: effectiveTemplateFingerprint
  };
  const header = {
    id,
    name,
    institution: (body && body.institution) || "",
    jurisdiction: (body && body.jurisdiction) || "MO",
    version: (body && body.version) || "",
    baseDate: (body && body.baseDate) || now.toISOString().slice(0, 10),
    imported: data.summary.total,
    success: data.summary.ok,
    exception: data.summary.exception,
    onEad: data.summary.onEad,
    offEad: data.summary.offEad,
    ead: data.summary.ead,
    rwa: data.summary.rwa,
    createdAt,
    status: "completed"
  };
  const ruleVersionId = await resolveVersionRef(header.version, header.jurisdiction);
  let snapshotId = String((body && body.snapshotId) || "");
  if (body && body.taskId) {
    const taskRows = await query("SELECT snapshot_id, rule_version_id FROM rwa_task WHERE id = ?", [String(body.taskId)]);
    if (taskRows[0] && taskRows[0].snapshot_id) snapshotId = taskRows[0].snapshot_id;
    if (taskRows[0] && taskRows[0].rule_version_id && ruleVersionId && taskRows[0].rule_version_id !== ruleVersionId) {
      const error = new Error("任务绑定的监管版本与本次计量版本不一致");
      error.status = 409;
      throw error;
    }
  }
  if (!snapshotId && ruleVersionId) {
    const snapshot = await latestPublishedSnapshot(ruleVersionId);
    if (snapshot) snapshotId = snapshot.id;
  }
  if (!snapshotId) {
    const error = new Error("当前监管版本尚未发布正式配置快照，不能写入正式计量批次");
    error.status = 409;
    throw error;
  }
  const snapshotRows = await query("SELECT * FROM rule_config_snapshot WHERE id = ?", [snapshotId]);
  if (!snapshotRows[0]) {
    const error = new Error("配置快照不存在");
    error.status = 404;
    throw error;
  }
  if (snapshotRows[0].rule_version_id !== ruleVersionId) {
    const error = new Error("配置快照不属于本次计量的监管版本");
    error.status = 409;
    throw error;
  }
  if (snapshotRows[0].status !== "PUBLISHED") {
    const error = new Error("正式计量只能使用已发布的配置快照");
    error.status = 409;
    throw error;
  }
  rules.snapshotId = snapshotId;
  rules.snapshotNo = snapshotRows[0].snapshot_no;
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `INSERT INTO measure_batch
        (id, name, institution, jurisdiction, version, base_date, imported, success_count, exception_count,
         on_ead, off_ead, ead, rwa, created_at, status, rules_json, rule_version_id, snapshot_id, engine_version,
         import_batch_id, template_id, template_fingerprint, request_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        header.id, header.name, header.institution, header.jurisdiction, header.version, header.baseDate,
        header.imported, header.success, header.exception, header.onEad, header.offEad, header.ead, header.rwa,
        header.createdAt, header.status, JSON.stringify(rules), ruleVersionId, snapshotId, "rwa-v3.5",
        effectiveImportBatchId, effectiveTemplateId, effectiveTemplateFingerprint, requestId
      ]
    );
    for (const row of data.results) {
      await conn.query(
        `INSERT INTO measure_line
          (batch_id, loan_id, customer_name, product_code, exposure_class, weight_text, ead, rwa, status, detail)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          header.id,
          row.loanId,
          row.name || "",
          row.product || "",
          row.exposureClass || "",
          weightText(row.riskWeight),
          row.ead == null ? 0 : row.ead,
          row.rwa == null ? 0 : row.rwa,
          row.status || "ok",
          JSON.stringify(lineDetail(row))
        ]
      );
    }
    await conn.commit();
    if (effectiveImportBatchId) {
      try {
        await query(
          "UPDATE measure_import_batch SET status = 'completed', updated_at = ? WHERE id = ?",
          [stampNow(), effectiveImportBatchId]
        );
      } catch (err) {
        console.error("[measure-import-status]", err.message);
      }
    }
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
  return {
    ...header,
    summary: data.summary,
    ruleset: data.ruleset,
    rulesetTitle: data.rulesetTitle,
    snapshotId,
    importBatchId: effectiveImportBatchId,
    templateId: effectiveTemplateId,
    templateFingerprint: effectiveTemplateFingerprint,
    engineVersion: "rwa-v3.5"
  };
}

function jsonNum(value) {
  if (value == null || value === "" || value === "null") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function weightFromText(text) {
  if (text == null || text === "") return null;
  const n = Number(String(text).replace("%", "").trim());
  return Number.isFinite(n) ? n / 100 : null;
}

function presentLine(row) {
  const detail = documentOf(row.detail) || {};
  const reference = detail.reference || documentOf(row.detail_reference) || null;
  const crmNote = row.detail_crm_note && row.detail_crm_note !== "null" ? row.detail_crm_note : "";
  return {
    loanId: row.loan_id,
    customer: detail.customer || (row.detail_customer && row.detail_customer !== "null" ? row.detail_customer : ""),
    name: detail.name || row.customer_name || (row.detail_name && row.detail_name !== "null" ? row.detail_name : ""),
    product: row.product_code,
    balance: detail.balance == null ? jsonNum(row.detail_balance) : Number(detail.balance),
    exposureClass: row.exposure_class,
    exposureSubClass: detail.exposureSubClass || (row.detail_sub && row.detail_sub !== "null" ? row.detail_sub : ""),
    matchedRule: detail.matchedRule || (row.detail_rule && row.detail_rule !== "null" ? row.detail_rule : ""),
    riskWeight: detail.riskWeight == null ? (jsonNum(row.detail_weight) == null ? weightFromText(row.weight_text) : jsonNum(row.detail_weight)) : Number(detail.riskWeight),
    onEad: detail.onEad == null ? jsonNum(row.detail_on_ead) : Number(detail.onEad),
    offEad: detail.offEad == null ? jsonNum(row.detail_off_ead) : Number(detail.offEad),
    ead: Number(row.ead),
    rwa: Number(row.rwa),
    status: row.status,
    reference,
    exceptions: detail.exceptions || [],
    eadFormula: detail.eadFormula || (row.detail_formula && row.detail_formula !== "null" ? row.detail_formula : ""),
    eadSteps: detail.eadSteps || [],
    rwaSteps: detail.rwaSteps || [],
    crm: detail.crm || (crmNote ? { note: crmNote } : null)
  };
}

export async function readMeasureRun(id) {
  const rows = await query("SELECT * FROM measure_batch WHERE id = ?", [id]);
  if (!rows[0]) return null;
  const batch = rows[0];
  const rules = documentOf(batch.rules_json) || {};
  const lines = await query(
    `SELECT loan_id, customer_name, product_code, exposure_class, weight_text, ead, rwa, status, detail
     FROM measure_line WHERE batch_id = ? ORDER BY id`,
    [id]
  );
  const summary = rules.summary || {
    total: lines.length,
    ok: lines.filter((row) => row.status === "ok").length,
    warning: lines.filter((row) => row.status === "warning").length,
    exception: Number(batch.exception_count) || 0,
    onEad: Number(batch.on_ead),
    offEad: Number(batch.off_ead),
    ead: Number(batch.ead),
    rwa: Number(batch.rwa),
    rwaRate: Number(batch.ead) ? round4(Number(batch.rwa) / Number(batch.ead)) : 0
  };
  return {
    batchId: batch.id,
    name: batch.name,
    institution: batch.institution,
    jurisdiction: batch.jurisdiction,
    version: batch.version,
    baseDate: String(batch.base_date).slice(0, 10),
    createdAt: batch.created_at,
    status: batch.status,
    ruleset: rules.ruleset || "",
    rulesetTitle: rules.rulesetTitle || "",
    products: rules.products || {},
    summary,
    results: lines.map(presentLine)
  };
}

function col(title, width) {
  return { title, width };
}

export async function auditWorkbook() {
  const data = await measureDemo();
  const label = (code) => data.products[code] || code || "未识别";
  const money = (value) => (value == null ? "" : Number(value));
  return Buffer.from(writeXlsx([
    {
      name: "ReadMe",
      freeze: 1,
      columns: [col("项目", 22), col("内容", 60)],
      rows: [
        ["规则", data.ruleset],
        ["债项", data.summary.total],
        ["表内 EAD", data.summary.onEad],
        ["表外 EAD", data.summary.offEad],
        ["EAD 合计", data.summary.ead],
        ["信用风险 RWA", data.summary.rwa],
        ["正常 / 待复核 / 异常", data.summary.ok + " / " + data.summary.warning + " / " + data.summary.exception],
        ["说明", "底稿里的业务数据是内置模拟债项，计算口径与计量结果明细相同。"]
      ]
    },
    {
      name: "原始债项数据",
      freeze: 1,
      columns: [col("债项编号", 12), col("客户编号", 12), col("客户名称", 28), col("产品代码", 16), col("币种", 10), col("余额", 16), col("客户类型", 12), col("押品", 16), col("逾期天数", 12), col("五级分类", 12)],
      rows: data.intake.loans.map((loan) => [
        loan.id, loan.customer, loan.name, loan.raw.productCode || "", loan.raw.ccy || "",
        money(loan.raw.balance), loan.raw.custType || "", loan.raw.collateralType || "",
        loan.raw.overdueDays ?? "", loan.raw.loanClass || ""
      ])
    },
    {
      name: "暴露分类结果",
      freeze: 1,
      columns: [col("债项编号", 12), col("客户名称", 28), col("产品类型", 14), col("暴露大类", 22), col("暴露子类", 28), col("命中规则", 28), col("风险权重", 12), col("状态", 10)],
      rows: data.results.map((row) => [
        row.loanId, row.name, label(row.product), row.exposureClass || "未分类",
        row.exposureSubClass || "", row.matchedRule || "", row.riskWeight, row.status
      ])
    },
    {
      name: "EAD计算明细",
      freeze: 1,
      columns: [col("债项编号", 12), col("产品类型", 14), col("表内 EAD", 16), col("表外 EAD", 16), col("EAD", 16), col("公式", 36)],
      rows: data.results.map((row) => [row.loanId, label(row.product), money(row.onEad), money(row.offEad), money(row.ead), row.eadFormula || ""])
    },
    {
      name: "RWA计算明细",
      freeze: 1,
      columns: [col("债项编号", 12), col("暴露大类", 22), col("风险权重", 12), col("EAD", 16), col("RWA", 16)],
      rows: data.results.map((row) => [row.loanId, row.exposureClass || "", row.riskWeight, money(row.ead), money(row.rwa)])
    }
  ]));
}

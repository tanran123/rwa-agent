/**
 * 计量向导 V1.1：产品字段 Schema。
 *
 * 模板生成、Excel 解析、字段映射、数据校验都从这里取同一份产品字段定义，
 * 避免产品配置、模板和导入模块各自维护一套字段口径。
 */
import { loadRwaConfig } from "./ruleGovernance.js";
import { canonicalJson, sha256, fingerprintParts, CONTRACT_VERSION } from "./measureContract.js";

export { canonicalJson, sha256, CONTRACT_VERSION };

export const TEMPLATE_LAYOUT_VERSION = "rwa-template-v2";

function text(value) {
  return value == null ? "" : String(value).trim();
}

function objectOf(value) {
  if (value == null) return {};
  if (typeof value === "object") return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function standardView(standard) {
  if (!standard || !standard.standard_code) return null;
  const domain = standard.domain || {};
  return {
    standard_code: standard.standard_code,
    label: standard.label || standard.name || standard.standard_code,
    value_type: standard.value_type || "",
    unit: standard.unit || "",
    precision: standard.precision == null ? null : standard.precision,
    scale: standard.scale == null ? null : standard.scale,
    format: standard.format || "",
    dictionary: domain.dictionary || "",
    options: (Array.isArray(domain.options) ? domain.options : []).slice(0, 100).map((option) => ({
      code: option && option.code != null ? String(option.code) : "",
      label: option && option.label != null ? String(option.label) : ""
    })).filter((option) => option.code),
    default_missing_policy: standard.default_missing_policy || "",
    description: text(standard.description || standard.label || "").slice(0, 300),
    status: standard.status || "ACTIVE"
  };
}

function standardMapOf(config, version) {
  const rows = Array.isArray(config && config.documents) ? config.documents : [];
  let doc = rows.find((row) => row && row.kind === "data_standard") || null;
  let body = doc ? (typeof doc.body === "object" ? doc.body : objectOf(doc.body)) : null;
  if (!body && config && config.docs && config.docs.dataStandard) {
    body = config.docs.dataStandard.doc || null;
  }
  if (!body) return new Map();
  const standards = Array.isArray(body.standards) ? body.standards : [];
  return new Map(standards.map((item) => [text(item && item.standard_code), standardView(item)]).filter(([code]) => code));
}

function dictionaryMapOf(config) {
  const registry = config && config.docs && config.docs.registry && config.docs.registry.doc;
  const dictionaries = registry && Array.isArray(registry.dictionaries) ? registry.dictionaries : [];
  return new Map(dictionaries.map((dictionary) => {
    const code = text(dictionary.dict_code || dictionary.code);
    return [code, {
      dict_code: code,
      dict_name: text(dictionary.dict_name || dictionary.name || code),
      items: (dictionary.items || []).filter((item) => item && item.status !== "DISABLED").slice(0, 200).map((item) => ({
        code: text(item.item_code || item.code),
        label: text(item.item_name || item.name || item.item_code || item.code)
      })).filter((item) => item.code)
    }];
  }).filter(([code]) => code));
}

function mappingDocMapOf(config) {
  const rows = Array.isArray(config && config.docs && config.docs.mappings) ? config.docs.mappings : [];
  return new Map(rows.map((row) => [text(row.name), row.doc || {}]));
}

function constantFieldsOf(mappingDoc) {
  const set = new Set();
  ((mappingDoc && mappingDoc.mappings) || []).forEach((item) => {
    if (!item || !item.source_field || !item.transform) return;
    if (item.transform.type === "constant") set.add(text(item.source_field));
  });
  return set;
}

function fieldView(field, product, standards, dictionaries, constants) {
  if (!field || typeof field !== "object") return null;
  const code = text(field && (field.code || field.name));
  const name = text(field && (field.name || field.label || field.code));
  const standardCode = text(field && (field.standardCode || field.standard_code));
  const standard = standards.get(standardCode) || null;
  const dictionary = dictionaries.get(text(field && field.dictionary)) || null;
  const type = text((standard && standard.value_type) || (field && field.type) || "string") || "string";
  const options = (standard && standard.options && standard.options.length)
    ? standard.options
    : (dictionary && dictionary.items && dictionary.items.length)
      ? dictionary.items
      : (Array.isArray(field && field.enumValues) ? field.enumValues.map((item) => ({ code: text(item.code || item), label: text(item.label || item.code || item) })) : []);
  const inputMode = text(field && field.inputMode) || (text(field && field.type) === "constant" ? "default" : "manual");
  const constant = constants.has(code);
  const status = text(field && field.status) || "ACTIVE";
  return {
    fieldCode: code,
    fieldName: name,
    labelEn: text(field && (field.labelEn || field.label_en)),
    standardCode,
    dataStandard: standard,
    dataType: type,
    required: !!(field && field.required),
    inputMode,
    unit: text((field && field.unit) || (standard && standard.unit)),
    precision: field && field.precision != null ? field.precision : (standard && standard.precision != null ? standard.precision : null),
    scale: field && field.scale != null ? field.scale : (standard && standard.scale != null ? standard.scale : null),
    format: text((field && field.format) || (standard && standard.format)),
    dictionary: text(field && field.dictionary),
    dictionaryName: dictionary ? dictionary.dict_name : "",
    options,
    defaultValue: field && field.defaultValue != null ? field.defaultValue : "",
    missingPolicy: text((field && field.missingPolicy) || (standard && standard.default_missing_policy)),
    group: text(field && field.group),
    groupLabel: text(field && field.groupLabel),
    description: text((field && field.description) || (standard && standard.description) || name),
    ruleFields: Array.isArray(field && field.ruleFields) ? field.ruleFields : [text(field && field.stdField)].filter(Boolean),
    constant,
    status,
    templateEligible: status !== "DISABLED" && inputMode !== "default" && !constant
  };
}

function readinessOf(product, fields) {
  const blockers = [];
  const warnings = [];
  if (!fields.length) blockers.push("产品没有标准字段");
  const templateFields = fields.filter((field) => field.templateEligible);
  if (fields.length && !templateFields.length) blockers.push("产品没有可填写的标准字段");
  const required = templateFields.filter((field) => field.required && field.status !== "DISABLED");
  required.forEach((field) => {
    if (!field.dataType) blockers.push("必填字段 " + field.fieldCode + " 没有数据类型");
    if (["enum", "list"].includes(field.dataType) && !field.options.length) {
      blockers.push("枚举字段 " + field.fieldCode + " 没有字典或枚举值");
    }
    if (field.standardCode && !field.dataStandard) {
      blockers.push("字段 " + field.fieldCode + " 引用的数据标准不存在：" + field.standardCode);
    }
  });
  fields.forEach((field) => {
    if (field.status === "DISABLED") return;
    if (!field.standardCode) warnings.push("字段 " + field.fieldCode + " 未绑定数据标准");
    if (!field.templateEligible) warnings.push("字段 " + field.fieldCode + " 为默认值或常量字段，模板不要求填写");
  });
  if (!product.productCodes.length) warnings.push("产品没有配置产品代码");
  if (!product.candidateExposureClasses.length) warnings.push("产品没有配置候选暴露类型");
  return {
    status: blockers.length ? "blocked" : warnings.length ? "warning" : "ready",
    blockers: Array.from(new Set(blockers)),
    warnings: Array.from(new Set(warnings)).slice(0, 20),
    requiredCount: required.length + ((product.productCodes || []).length > 1 ? 1 : 0),
    templateFieldCount: templateFields.length + ((product.productCodes || []).length > 1 ? 1 : 0),
    dataStandardCount: fields.filter((field) => field.dataStandard).length,
    defaultFieldCount: fields.filter((field) => !field.templateEligible).length
  };
}

function registryEntriesOf(config) {
  const doc = config && config.docs && config.docs.registry && config.docs.registry.doc;
  return doc && Array.isArray(doc.product_mappings) ? doc.product_mappings : [];
}

function registryField(field, groupLabels) {
  if (!field || !field.name) return null;
  return {
    code: field.name,
    name: field.label || field.name,
    labelEn: field.label_en || field.labelEn || "",
    standardCode: field.standard_code || field.standardCode || "",
    type: field.type || "string",
    required: !!field.required,
    inputMode: field.input_mode || (field.type === "constant" ? "default" : "manual"),
    unit: field.unit || "",
    precision: field.precision == null ? null : field.precision,
    scale: field.scale == null ? null : field.scale,
    format: field.format || "",
    dictionary: field.dictionary || "",
    enumValues: Array.isArray(field.enum_values) ? field.enum_values : [],
    defaultValue: field.default_value != null ? field.default_value : "",
    missingPolicy: field.missing_policy || "",
    group: field.group || "",
    groupLabel: groupLabels.get(field.group) || field.group || "",
    description: field.description || field.label || field.name,
    stdField: field.std_field || "",
    ruleFields: Array.isArray(field.rule_fields) ? field.rule_fields : (field.std_field ? [field.std_field] : []),
    status: field.status || "ACTIVE"
  };
}

function productFromRegistry(entry, catalogProduct) {
  const code = text(entry.product_family);
  const groups = Array.isArray(entry.standard_field_groups) ? entry.standard_field_groups : [];
  const groupLabels = new Map(groups.map((group) => [text(group.group_id), text(group.label || group.group_id)]));
  const registryFields = Array.isArray(entry.standard_fields) && entry.standard_fields.length
    ? entry.standard_fields.map((field) => registryField(field, groupLabels)).filter(Boolean)
    : (catalogProduct && Array.isArray(catalogProduct.fields) ? catalogProduct.fields : []);
  return {
    code: code || text(catalogProduct && catalogProduct.code),
    label: text(entry.product_label || entry.label || entry.product_name || (catalogProduct && catalogProduct.label) || code),
    icon: text(catalogProduct && catalogProduct.icon),
    color: text(catalogProduct && catalogProduct.color),
    productCodes: Array.isArray(entry.product_codes)
      ? entry.product_codes.slice()
      : (catalogProduct && Array.isArray(catalogProduct.productCodes) ? catalogProduct.productCodes.slice() : []),
    candidateExposureClasses: Array.isArray(entry.candidate_exposure_classes)
      ? entry.candidate_exposure_classes.slice()
      : (catalogProduct && Array.isArray(catalogProduct.candidateExposureClasses) ? catalogProduct.candidateExposureClasses.slice() : []),
    dataMappingRef: text(entry.data_mapping_ref || (catalogProduct && catalogProduct.dataMappingRef)),
    standardFieldGroups: groups.length
      ? groups.map((group) => ({
        id: group.group_id,
        group_id: group.group_id,
        label: group.label || group.group_id,
        labelEn: group.label_en || "",
        description: group.description || "",
        order: typeof group.order === "number" ? group.order : null
      }))
      : (catalogProduct && Array.isArray(catalogProduct.standardFieldGroups) ? catalogProduct.standardFieldGroups : []),
    fields: registryFields
  };
}

export function schemaFromConfig(config, { version = "", jurisdiction = "", snapshotId = "" } = {}) {
  const rawProducts = config && config.products;
  const catalogProducts = Array.isArray(rawProducts)
    ? rawProducts
    : (rawProducts && Array.isArray(rawProducts.products) ? rawProducts.products : []);
  const catalogByCode = new Map(catalogProducts.map((product) => [text(product.code), product]));
  const registryEntries = registryEntriesOf(config);
  const products = registryEntries.length
    ? (() => {
      const merged = [];
      const seen = new Set();
      registryEntries.forEach((entry) => {
        const code = text(entry && entry.product_family);
        if (!code || seen.has(code)) return;
        seen.add(code);
        merged.push(productFromRegistry(entry, catalogByCode.get(code)));
      });
      catalogProducts.forEach((product) => {
        const code = text(product.code);
        if (code && !seen.has(code)) {
          seen.add(code);
          merged.push(product);
        }
      });
      return merged;
    })()
    : catalogProducts;
  const standards = standardMapOf(config, version);
  const dictionaries = dictionaryMapOf(config);
  const mappingDocs = mappingDocMapOf(config);
  const schemaProducts = products.map((product) => {
    const code = text(product.code);
    const mappingDoc = mappingDocs.get(text(product.dataMappingRef)) || {};
    const constants = constantFieldsOf(mappingDoc);
    const fields = (Array.isArray(product.fields) ? product.fields : []).map((field) => fieldView(field, product, standards, dictionaries, constants)).filter(Boolean);
    const readiness = readinessOf({
      productCodes: Array.isArray(product.productCodes) ? product.productCodes : [],
      candidateExposureClasses: Array.isArray(product.candidateExposureClasses) ? product.candidateExposureClasses : []
    }, fields);
    return {
      code,
      label: text(product.label || code),
      icon: text(product.icon),
      color: text(product.color),
      productCodes: Array.isArray(product.productCodes) ? product.productCodes.slice() : [],
      candidateExposureClasses: Array.isArray(product.candidateExposureClasses) ? product.candidateExposureClasses.slice() : [],
      dataMappingRef: text(product.dataMappingRef),
      standardFieldGroups: Array.isArray(product.standardFieldGroups) ? product.standardFieldGroups : [],
      fields,
      templateFields: fields.filter((field) => field.templateEligible),
      readiness
    };
  });
  const schema = {
    layoutVersion: TEMPLATE_LAYOUT_VERSION,
    version: text(version || (config && config.version)),
    jurisdiction: text(jurisdiction || (config && config.jurisdiction)),
    snapshotId: text(snapshotId || (config && config.snapshotId)),
    source: config && config.source ? config.source : "draft",
    products: schemaProducts
  };
  schema.fingerprints = fingerprintParts(schema);
  schema.contractVersion = CONTRACT_VERSION;
  schema.fingerprint = schema.fingerprints.templateFingerprint;
  schema.templateId = "TMP-" + Date.now().toString(36).toUpperCase() + "-" + schema.fingerprint.slice(0, 8).toUpperCase();
  return schema;
}

export function fingerprintOf(schema, selectedProducts = null) {
  return fingerprintParts(schema, selectedProducts).templateFingerprint;
}

export async function buildMeasureSchema({ version = "", jurisdiction = "", snapshotId = "" } = {}) {
  const config = snapshotId
    ? await loadRwaConfig({ snapshotId, version, jurisdiction, mode: "formal" })
    : await loadRwaConfig({ version, jurisdiction, mode: "draft" });
  return schemaFromConfig(config, {
    version: version || config.version,
    jurisdiction: jurisdiction || config.jurisdiction,
    snapshotId
  });
}

export function productFromSchema(schema, code) {
  if (!schema) return null;
  return (schema.products || []).find((product) => product.code === String(code || "")) || null;
}

export function selectedSchema(schema, selectedProducts) {
  if (!schema) return null;
  const selected = new Set((selectedProducts || []).map(String));
  const products = (schema.products || []).filter((product) => selected.has(product.code));
  const fingerprints = fingerprintParts(schema, Array.from(selected));
  return Object.assign({}, schema, {
    products,
    fingerprints,
    contractVersion: CONTRACT_VERSION,
    fingerprint: fingerprints.templateFingerprint,
    templateId: "TMP-" + Date.now().toString(36).toUpperCase() + "-" + fingerprints.templateFingerprint.slice(0, 8).toUpperCase()
  });
}

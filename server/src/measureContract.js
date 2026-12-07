/**
 * 计量模板契约：统一 Schema 指纹、版本和兼容性判断。
 *
 * 模板生成和导入解析都从这里取指纹，避免两边各算一套。
 */
import crypto from "crypto";

export const CONTRACT_VERSION = "rwa-contract-v2";

const LAYOUT_SIGNATURE = {
  sheets: ["填写说明", "数据目录", "字段清单", "数据标准", "填写示例", "_DICT", "_SYSTEM_META", "_COLUMNS"],
  dataSheet: { headerRow: 1, fieldCodeRow: 2, dataStartRow: 3, freeze: "A3" },
  dictionarySheet: "_DICT"
};

export function canonicalJson(value) {
  if (value == null) return "null";
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (typeof value === "object") {
    return "{" + Object.keys(value).sort().map((key) => JSON.stringify(key) + ":" + canonicalJson(value[key])).join(",") + "}";
  }
  return JSON.stringify(value);
}

export function sha256(value) {
  return crypto.createHash("sha256").update(String(value || ""), "utf8").digest("hex");
}

function fieldView(field) {
  return {
    fieldCode: field.fieldCode,
    fieldName: field.fieldName,
    standardCode: field.standardCode,
    dataType: field.dataType,
    required: field.required,
    inputMode: field.inputMode,
    unit: field.unit,
    precision: field.precision,
    scale: field.scale,
    format: field.format,
    dictionary: field.dictionary,
    options: field.options,
    defaultValue: field.defaultValue,
    missingPolicy: field.missingPolicy,
    templateEligible: field.templateEligible
  };
}

function productView(product) {
  return {
    code: product.code,
    label: product.label,
    fields: (product.fields || []).map(fieldView).sort((left, right) => left.fieldCode.localeCompare(right.fieldCode))
  };
}

/**
 * 三层指纹：
 * - layoutFingerprint：Excel 布局和 Sheet 结构
 * - schemaFingerprint：产品字段、类型、必填、数据标准、选项
 * - configFingerprint：监管版本、辖区、快照、产品范围
 * templateFingerprint = SHA256(三者)
 */
export function fingerprintParts(schema, selectedProducts = null) {
  const selected = selectedProducts && selectedProducts.length
    ? new Set(selectedProducts.map(String))
    : null;
  const products = (schema.products || [])
    .filter((product) => !selected || selected.has(product.code))
    .slice()
    .sort((left, right) => left.code.localeCompare(right.code));
  const layoutFingerprint = sha256(canonicalJson({
    contractVersion: CONTRACT_VERSION,
    layoutVersion: schema.layoutVersion || "",
    layout: LAYOUT_SIGNATURE
  }));
  const schemaFingerprint = sha256(canonicalJson({
    products: products.map(productView)
  }));
  const configFingerprint = sha256(canonicalJson({
    version: schema.version || "",
    jurisdiction: schema.jurisdiction || "",
    snapshotId: schema.snapshotId || "",
    selectedProducts: products.map((product) => product.code),
    products: products.map((product) => ({
      code: product.code,
      productCodes: product.productCodes || [],
      candidateExposureClasses: product.candidateExposureClasses || []
    }))
  }));
  const templateFingerprint = sha256(canonicalJson({
    layoutFingerprint,
    schemaFingerprint,
    configFingerprint
  }));
  return {
    contractVersion: CONTRACT_VERSION,
    layoutFingerprint,
    schemaFingerprint,
    configFingerprint,
    templateFingerprint
  };
}

export function fingerprintOf(schema, selectedProducts = null) {
  return fingerprintParts(schema, selectedProducts).templateFingerprint;
}

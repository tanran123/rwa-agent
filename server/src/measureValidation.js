/**
 * 计量向导 V1.1：模板数据质量校验。
 *
 * Excel 数据验证只是辅助；服务端必须重新执行完整性、格式、合规和业务合理性校验。
 */
function text(value) {
  return value == null ? "" : String(value).trim();
}

function isEmpty(value) {
  return value == null || value === "";
}

function issue(code, severity, category, loan, field, message, extra = {}) {
  return {
    code,
    severity,
    category,
    importBatchId: "",
    sheet: loan.sheet || "",
    excelRow: loan.excelRow || 0,
    loanId: loan.id || "",
    productFamily: loan.product || "",
    productCode: loan.productCode || "",
    fieldCode: field ? field.fieldCode : "",
    fieldName: field ? field.fieldName : "",
    rawValue: field ? (loan.templateValues || {})[field.fieldCode] : "",
    expected: field ? field.dataType : "",
    message,
    suggestion: extra.suggestion || "",
    source: extra.source || "product_schema"
  };
}

function isNumber(value) {
  if (isEmpty(value)) return true;
  return Number.isFinite(Number(String(value).replace(/,/g, "")));
}

function isDate(value) {
  if (isEmpty(value)) return true;
  const raw = text(value);
  if (!/^\d{4}-\d{1,2}-\d{1,2}/.test(raw) && !/^\d{4}\/\d{1,2}\/\d{1,2}/.test(raw)) return false;
  return Number.isFinite(Date.parse(raw.replace(/\//g, "-")));
}

function isBoolean(value) {
  if (isEmpty(value)) return true;
  return ["true", "false", "1", "0", "yes", "no", "是", "否", "y", "n"].includes(text(value).toLowerCase());
}

function optionCodes(field) {
  return new Set((field.options || []).flatMap((option) => [text(option.code), text(option.label)]).filter(Boolean));
}

export function validateTemplateLoans(loans, schema, { importBatchId = "" } = {}) {
  const products = new Map(((schema && schema.products) || []).map((product) => [product.code, product]));
  const issues = [];
  (loans || []).forEach((loan) => {
    const product = products.get(loan.product);
    if (!product) {
      issues.push(issue("PRODUCT_NOT_IN_SCHEMA", "ERROR", "completeness", loan, null, "产品族不在模板 Schema 中：" + text(loan.product)));
      return;
    }
    const productCodes = product.productCodes || [];
    const productCode = text(loan.productCode);
    if (productCodes.length > 1) {
      if (!productCode) {
        issues.push(issue("PRODUCT_CODE_MISSING", "ERROR", "completeness", loan, null, "产品族 " + product.code + " 有多个产品代码，必须填写产品代码"));
      } else if (!productCodes.includes(productCode)) {
        issues.push(issue("PRODUCT_CODE_INVALID", "ERROR", "compliance", loan, null, "产品代码 " + productCode + " 不属于产品族 " + product.code));
      }
    }
    const values = loan.templateValues || {};
    (product.fields || []).forEach((field) => {
      if (field.status === "DISABLED") return;
      if (field.templateEligible === false) return;
      const value = values[field.fieldCode];
      if (field.required && isEmpty(value)) {
        issues.push(issue("REQUIRED_MISSING", "ERROR", "completeness", loan, field, "必填字段 " + field.fieldName + " 不能为空", {
          suggestion: "请补充该字段或删除无效行"
        }));
        return;
      }
      if (isEmpty(value)) return;
      if (field.dataType === "number" && !isNumber(value)) {
        issues.push(issue("TYPE_NUMBER", "ERROR", "format", loan, field, field.fieldName + " 必须是数值，原始值：" + text(value), {
          suggestion: "请修改为数值格式"
        }));
      } else if (field.dataType === "date" && !isDate(value)) {
        issues.push(issue("TYPE_DATE", "ERROR", "format", loan, field, field.fieldName + " 不是有效日期，原始值：" + text(value), {
          suggestion: "请使用 YYYY-MM-DD 格式"
        }));
      } else if (field.dataType === "boolean" && !isBoolean(value)) {
        issues.push(issue("TYPE_BOOLEAN", "ERROR", "format", loan, field, field.fieldName + " 必须是是/否或 true/false", {
          suggestion: "请使用模板允许的布尔值"
        }));
      } else if (["enum", "list"].includes(field.dataType)) {
        const allowed = optionCodes(field);
        if (allowed.size && !allowed.has(text(value))) {
          issues.push(issue("ENUM_INVALID", "ERROR", "compliance", loan, field, field.fieldName + " 的值不在数据标准内：" + text(value), {
            suggestion: "请从模板下拉选项中选择"
          }));
        }
      }
      if (field.dataType === "number" && isNumber(value) && Number(String(value).replace(/,/g, "")) < 0) {
        const code = text(field.fieldCode).toLowerCase();
        if (/(amount|balance|value|ead|exposure|collateral)/.test(code)) {
          issues.push(issue("NEGATIVE_AMOUNT", "WARNING", "business", loan, field, field.fieldName + " 为负数，请确认业务含义", {
            suggestion: "确认是否应为负值；如为冲销请人工复核"
          }));
        }
      }
    });
    const start = text(values.start_date || values.startDate || values.loan_start_date || "");
    const end = text(values.maturity_date || values.maturityDate || values.end_date || "");
    if (start && end && isDate(start) && isDate(end)) {
      const startAt = Date.parse(start.replace(/\//g, "-"));
      const endAt = Date.parse(end.replace(/\//g, "-"));
      if (Number.isFinite(startAt) && Number.isFinite(endAt) && startAt > endAt) {
        issues.push(issue("DATE_RANGE", "WARNING", "business", loan, null, "起始日期晚于到期日期：" + start + " > " + end, {
          suggestion: "请确认日期是否填写反了"
        }));
      }
    }
  });
  const enriched = issues.map((item) => Object.assign({}, item, { importBatchId }));
  const summary = {
    total: (loans || []).length,
    rowsWithError: new Set(enriched.filter((item) => item.severity === "ERROR").map((item) => item.loanId)).size,
    rowsWithWarning: new Set(enriched.filter((item) => item.severity === "WARNING").map((item) => item.loanId)).size,
    error: enriched.filter((item) => item.severity === "ERROR").length,
    warning: enriched.filter((item) => item.severity === "WARNING").length,
    info: enriched.filter((item) => item.severity === "INFO").length
  };
  const byLoan = new Map();
  enriched.forEach((item) => {
    if (!item.loanId) return;
    if (!byLoan.has(item.loanId)) byLoan.set(item.loanId, []);
    byLoan.get(item.loanId).push(item);
  });
  (loans || []).forEach((loan) => {
    const list = byLoan.get(loan.id) || [];
    loan.fieldIssues = list;
    loan.anomaly = list.some((item) => item.severity === "ERROR") ? "字段校验失败" : list.some((item) => item.severity === "WARNING") ? "字段校验警告" : "";
    loan.anomalyDetail = list.map((item) => item.fieldName ? item.fieldName + "：" + item.message : item.message).join("；");
  });
  return { issues: enriched, summary };
}

export function issuesForLoan(issues, loanId) {
  return (issues || []).filter((item) => item.loanId === loanId);
}

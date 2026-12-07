<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch, watchEffect } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import { applyMeasureChoices, classifyMeasure, detectMeasureProducts, fetchMeasure, fetchMeasureImportBatch, fetchMeasureProductCatalog, mapMeasureFields, measureTemplateUrl, saveMeasureRun, uploadWorkbook, weightMeasure } from "@/api/batch";
import { archiveSubtask, fetchTask } from "@/api/tasks";
import Drawer from "@/components/Drawer.vue";
import MeasureIssueTable from "@/components/measure/MeasureIssueTable.vue";
import MeasureProductPicker from "@/components/measure/MeasureProductPicker.vue";
import { fetchProductStandardProducts } from "@/api/product";
import { useContext } from "@/composables/useContext";
import { askConfirm } from "@/utils/confirm";

const STATUS = { draft: "草稿", published: "已发布", superseded: "已被取代", disabled: "已停用" };
const route = useRoute();
const router = useRouter();
const { session, currentVersion, scopeVersion, versionOptions, setOrg, setJurisdiction } = useContext();
const pack = ref(null);
const error = ref("");
const taskCtx = ref(null);
const snapshotId = computed(() => (taskCtx.value && taskCtx.value.task && taskCtx.value.task.snapshotId) || "");
const taskSnapshotMissing = computed(() => !!taskCtx.value && !snapshotId.value);
const taskError = ref("");
const archiveError = ref("");
const step = ref(1);
const done = ref({});
const imported = ref(null);
const sheet = ref("term-Loan");
const headerRow = ref(0);
const fileName = ref("");
const classified = ref(false);
const weighted = ref(false);
const mapOk = ref(false);
const eadProduct = ref("");
const batchName = ref("");
const saving = ref(false);
const savedId = ref("");
const traceRow = ref(null);
function openTrace(row) { traceRow.value = row; }
const saveError = ref("");
const uploadId = ref("");
const reading = ref(false);
const readError = ref("");
const truncated = ref(false);
const pendingFile = ref(null);
const pendingSheets = ref([]);
const pendingCandidates = ref([]);
const amountColumn = ref("");
const productModelError = ref("");
const mappingModelError = ref("");
const mappingDiagnostics = ref(null);
const importBlocked = computed(() => {
  if (!imported.value || imported.value.rows === 0) return true;
  if (imported.value.template) return Number((importValidation.value && importValidation.value.summary && importValidation.value.summary.error) || 0) > 0;
  return imported.value.amountMatched === false;
});
const configuredProducts = ref([]);
const productCatalog = ref([]);
const catalogSource = ref("");
const catalogLoading = ref(false);
const selectedProducts = ref([]);
const templateDownloaded = ref(false);
const templateMeta = ref(null);
const importIssues = ref([]);
const importValidation = ref(null);
const importBatchId = ref("");
const productBySheet = ref({});
const choiceId = ref("");
const autoProduct = ref({});
const autoColumn = ref({});
const applying = ref(false);
const stepError = ref("");
const nameTouched = ref(false);
const institutionText = ref("");
const restoreNotice = ref("");
const restoreTone = ref("info");
let restoring = false;
let draftReady = false;
let draftTimer = null;
const steps = [
  "选择计量范围",
  "选择产品并下载模板",
  "导入模板数据",
  "字段映射确认",
  "执行暴露分类",
  "执行风险权重",
  "执行 EAD 计算",
  "执行信用风险缓释",
  "计算 RWA 并查看结果"
];

const intake = computed(() => (pack.value && pack.value.intake) || null);
const sheetsLabel = computed(() => {
  const read = (pack.value && pack.value.sheetsRead) || [];
  return read.length ? read.join("、") : sheet.value;
});
const productRulesets = computed(() => (pack.value && pack.value.productRulesets) || []);
const results = computed(() => (pack.value && pack.value.results) || []);
const resultGap = computed(() => {
  const rows = results.value;
  const missingEad = rows.filter((row) => row.ead == null || row.ead === "" || Number.isNaN(Number(row.ead)));
  const missingWeight = rows.filter((row) => row.riskWeight == null || Number.isNaN(Number(row.riskWeight)));
  return {
    missingEad: missingEad.length,
    missingWeight: missingWeight.length,
    blocked: !rows.length || missingEad.length > 0 || missingWeight.length > 0
  };
});
const maxStep = computed(() => {
  let next = 1;
  for (let i = 1; i <= 9; i += 1) if (done.value[i]) next = i + 1;
  return Math.min(next, 9);
});
const hasProgress = computed(() => !savedId.value && (!!uploadId.value || step.value > 1 || Object.keys(done.value).length > 0));

// 开发环境专用：浏览器 Console 里用 __rwaWizard 查看每一步的中间结果。
// 生产构建不会执行这段。
if (import.meta.env.DEV) {
  watchEffect(() => {
    window.__rwaWizard = {
      step: step.value,
      uploadId: uploadId.value,
      classified: classified.value,
      mapOk: mapOk.value,
      pack: pack.value
    };
  });
}

function money(value) {
  if (value == null || value === "" || Number.isNaN(Number(value))) return "—";
  return Number(value).toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function shortMoney(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  const abs = Math.abs(n);
  if (abs >= 1e8) return (n / 1e8).toFixed(2) + " 亿";
  if (abs >= 1e4) return (n / 1e4).toFixed(2) + " 万";
  return n.toFixed(2);
}
function pct(value) {
  if (value == null || Number.isNaN(Number(value))) return "—";
  return +(Number(value) * 100).toFixed(2) + "%";
}
function phaseStatus(row, phase) {
  if (!row) return "exception";
  return phase === "classification" ? (row.classificationStatus || row.status) : (row.weightStatus || row.status);
}
function phaseExceptions(row, phase) {
  if (!row) return [];
  return phase === "classification" ? (row.classificationExceptions || row.exceptions || []) : (row.weightExceptions || row.exceptions || []);
}
function productLabel(code) {
  const configured = configuredProducts.value.find((item) => item.code === code);
  return (configured && configured.label) || (pack.value && pack.value.products[code]) || code || "未识别";
}
function versionText(item) {
  const extra = item.status && item.status !== "published" ? "（" + (STATUS[item.status] || item.status) + "）" : "";
  return item.version + extra;
}
const jurisdictionRow = computed(() => session.jurisdictions.find((item) => item.code === session.jurisdiction) || null);
const orgsHere = computed(() => session.orgs.filter((item) => item.jurisdiction === session.jurisdiction));
const versionProducts = computed(() => {
  const version = currentVersion.value && currentVersion.value.version;
  if (!version) return [];
  return configuredProducts.value.filter((item) => item.ruleVersion === version);
});
const productFieldCount = computed(() => versionProducts.value.reduce((sum, item) => sum + ((item.fields || []).length || Number(item.fieldCount || 0)), 0));
const productChoices = computed(() => (versionProducts.value.length ? versionProducts.value : configuredProducts.value));
const selectedCatalogProducts = computed(() => productCatalog.value.filter((product) => selectedProducts.value.includes(product.code)));
const templateReady = computed(() => !!selectedProducts.value.length && productCatalog.value.length > 0 && !selectedCatalogProducts.value.some((product) => product.readiness && product.readiness.status === "blocked"));
async function loadProductCatalog() {
  const version = scopeVersion.value;
  if (!version) return;
  catalogLoading.value = true;
  try {
    const data = await fetchMeasureProductCatalog({
      version,
      jurisdiction: session.jurisdiction,
      snapshotId: snapshotId.value
    });
    productCatalog.value = Array.isArray(data.products) ? data.products : [];
    catalogSource.value = data.source || "";
    selectedProducts.value = selectedProducts.value.filter((code) => productCatalog.value.some((product) => product.code === code));
  } catch (err) {
    stepError.value = err.message || "产品配置没有读到";
    productCatalog.value = [];
  } finally {
    catalogLoading.value = false;
  }
}
function resetImportState() {
  uploadId.value = "";
  choiceId.value = "";
  imported.value = null;
  importIssues.value = [];
  importValidation.value = null;
  importBatchId.value = "";
  productBySheet.value = {};
  templateMeta.value = null;
  mapOk.value = false;
  classified.value = false;
  weighted.value = false;
  autoProduct.value = {};
  autoColumn.value = {};
}
async function setSelectedProducts(list) {
  const next = Array.isArray(list) ? list : [];
  if (JSON.stringify(next) === JSON.stringify(selectedProducts.value)) return;
  if (uploadId.value || imported.value) {
    const yes = await askConfirm("修改产品范围会清空当前导入数据和计量进度，是否继续？", {
      title: "重新选择产品",
      confirmText: "清空并重选",
      cancelText: "取消",
      danger: true
    });
    if (!yes) return;
    resetImportState();
  }
  selectedProducts.value = next;
  templateDownloaded.value = false;
  templateMeta.value = null;
}
function downloadTemplate() {
  if (taskSnapshotMissing.value) {
    stepError.value = "正式计量任务没有绑定已发布配置快照，不能生成模板。";
    return;
  }
  if (!selectedProducts.value.length) {
    stepError.value = "请先选择本次计划导入的产品。";
    return;
  }
  const blocked = selectedCatalogProducts.value.filter((product) => product.readiness && product.readiness.status === "blocked");
  if (blocked.length) {
    stepError.value = "以下产品配置不完整，不能生成模板：" + blocked.map((product) => product.code).join("、");
    return;
  }
  const url = measureTemplateUrl({
    version: scopeVersion.value,
    jurisdiction: session.jurisdiction,
    snapshotId: snapshotId.value,
    products: selectedProducts.value
  });
  const a = document.createElement("a");
  a.href = url;
  a.download = "RWA计量模板.xlsx";
  document.body.appendChild(a);
  a.click();
  a.remove();
  templateDownloaded.value = true;
  stepError.value = "";
}
const sheetProductRows = computed(() => {
  const sheets = (intake.value && intake.value.sheets) || [];
  return sheets.map((sheet) => ({
    sheet,
    product: productBySheet.value[sheet] || "",
    rows: ((intake.value && intake.value.loans) || []).filter((loan) => (loan.sheet || (loan.raw && loan.raw.sheet) || "") === sheet).length
  }));
});
const productScopeRows = computed(() => {
  if (imported.value && !imported.value.template) return [];
  const loans = (intake.value && intake.value.loans) || [];
  const selectedSet = new Set(selectedProducts.value);
  const rows = selectedCatalogProducts.value.map((product) => {
    const sheet = Object.keys(productBySheet.value).find((name) => productBySheet.value[name] === product.code) || "";
    const rowCount = sheet
      ? loans.filter((loan) => (loan.sheet || (loan.raw && loan.raw.sheet) || "") === sheet).length
      : 0;
    let status = "pending";
    if (imported.value) {
      if (!sheet) status = "missing";
      else if (!rowCount) status = "empty";
      else status = "ok";
    }
    return {
      key: "p:" + product.code,
      extra: false,
      product: product,
      productLabel: product.label,
      productCode: product.code,
      fieldCount: (product.readiness && product.readiness.templateFieldCount) || (product.fields || []).length,
      sheet: sheet,
      expectedSheet: product.code,
      rowCount: rowCount,
      status: status
    };
  });
  if (imported.value) {
    sheetProductRows.value.forEach((row) => {
      if (row.product && selectedSet.has(row.product)) return;
      const product = productCatalog.value.find((item) => item.code === row.product) || null;
      rows.push({
        key: "s:" + row.sheet,
        extra: true,
        product: product,
        productLabel: product ? product.label : "未归属",
        productCode: product ? product.code : "",
        fieldCount: product ? ((product.readiness && product.readiness.templateFieldCount) || (product.fields || []).length) : null,
        sheet: row.sheet,
        expectedSheet: "",
        rowCount: row.rows,
        status: product ? "extra" : "unassigned"
      });
    });
  }
  return rows;
});
const missingProductSheets = computed(() => productScopeRows.value.filter((row) => row.status === "missing"));
const unassignedProductSheets = computed(() => productScopeRows.value.filter((row) => row.status === "unassigned"));
const PRODUCT_SCOPE_STATUS = {
  pending: { label: "待导入", tone: "muted" },
  ok: { label: "已对应", tone: "ok" },
  empty: { label: "Sheet 为空", tone: "warn" },
  missing: { label: "缺少 Sheet", tone: "danger" },
  unassigned: { label: "未归属", tone: "danger" },
  extra: { label: "多出产品", tone: "warn" }
};
function productScopeStatus(row) {
  return PRODUCT_SCOPE_STATUS[row.status] || PRODUCT_SCOPE_STATUS.pending;
}
async function setSheetProduct(sheet, code) {
  stepError.value = "";
  productBySheet.value = Object.assign({}, productBySheet.value, { [sheet]: code });
  mapOk.value = false;
  classified.value = false;
  weighted.value = false;
  try {
    await applyChoices();
  } catch (err) {
    stepError.value = err.message || "产品归属没有重新计算";
  }
}
const unrecognizedLoans = computed(() => ((intake.value && intake.value.loans) || []).filter((loan) => !loan.product));
const loansForProduct = computed(() => {
  const loans = (intake.value && intake.value.loans) || [];
  return [...loans.filter((loan) => !loan.product), ...loans.filter((loan) => loan.product)];
});
const eadRules = computed(() => {
  const rules = (pack.value && pack.value.rules && pack.value.rules.ead) || [];
  return rules.filter((rule) => rule.product === eadProduct.value);
});
const crmConfigRows = computed(() => (pack.value && pack.value.rules && pack.value.rules.crm) || []);
const classificationRule = computed(() => (pack.value && pack.value.classification && pack.value.classification.rule) || null);
const weightRule = computed(() => (pack.value && pack.value.weight && pack.value.weight.rule) || null);
function orgName() {
  if (!orgsHere.value.length && institutionText.value) return institutionText.value;
  return (session.orgs.find((item) => item.id === session.orgId) || {}).name || "";
}
function suggestedName() {
  const parts = String(session.baseDate || "").split("-");
  const when = parts.length >= 2 ? parts[0] + "年" + Number(parts[1]) + "月" : "";
  return when + orgName() + "信用风险计量";
}
function onJurisdiction(code) {
  setJurisdiction(code);
  const list = session.orgs.filter((item) => item.jurisdiction === session.jurisdiction);
  if (!list.some((item) => item.id === session.orgId) && list[0]) setOrg(list[0].id);
  if (!nameTouched.value) batchName.value = suggestedName();
}
function onOrg(id) {
  setOrg(id);
  if (!nameTouched.value) batchName.value = suggestedName();
}
function onBaseDate(value) {
  session.baseDate = value;
  if (!nameTouched.value) batchName.value = suggestedName();
}
function applyTaskScope() {
  if (!taskCtx.value) return;
  const { task, sub } = taskCtx.value;
  session.jurisdiction = task.jurisdiction;
  const version = session.versions.find((item) => item.jurisdiction === task.jurisdiction && item.version === task.version);
  if (version) session.versionId = version.id;
  else taskError.value = "主任务指定的监管规则版本「" + task.version + "」不在当前配置里。";
  const org = session.orgs.find((item) => item.name === task.institution);
  if (org) session.orgId = org.id;
  else institutionText.value = task.institution;
  session.baseDate = task.baseDate;
  if (!nameTouched.value) {
    batchName.value = sub.name;
    nameTouched.value = true;
  }
}
async function loadTaskContext() {
  const taskId = route.query.task ? String(route.query.task) : "";
  const subId = route.query.sub ? String(route.query.sub) : "";
  if (!taskId || !subId) return;
  try {
    const task = await fetchTask(taskId);
    const sub = (task.subs || []).find((item) => item.id === subId);
    if (!sub) {
      taskError.value = "主任务里没有这个子任务。";
      return;
    }
    taskCtx.value = { task, sub };
    applyTaskScope();
  } catch (err) {
    taskError.value = err.message || "主任务没有读到";
  }
}
watch(() => [session.ready, session.versions.length, session.orgs.length], applyTaskScope);
function resetMemory() {
  autoProduct.value = {};
  autoColumn.value = {};
  choiceId.value = "";
}
function rememberChoices(book) {
  const loans = (book.intake && book.intake.loans) || [];
  loans.forEach((loan) => {
    if (autoProduct.value[loan.id] == null) autoProduct.value[loan.id] = loan.product || "";
  });
  const mappings = (book.intake && book.intake.mappings) || {};
  Object.entries(mappings).forEach(([code, suggestions]) => {
    suggestions.forEach((item) => {
      const key = code + "\n" + item.stdCode;
      if (autoColumn.value[key] == null) autoColumn.value[key] = item.column || "";
    });
  });
}
function replacePack(book) {
  if (book.uploadId) uploadId.value = book.uploadId;
  if (book.choiceId) choiceId.value = book.choiceId;
  if (book.importBatchId) importBatchId.value = book.importBatchId;
  if (book.validation) {
    importValidation.value = book.validation;
    importIssues.value = book.validation.issues || [];
  }
  if (book.templateMeta) templateMeta.value = book.templateMeta;
  if (book.templateMeta && book.templateMeta.productBySheet) productBySheet.value = book.templateMeta.productBySheet;
  if (imported.value && book.validation) {
    imported.value = Object.assign({}, imported.value, {
      errors: Number(book.validation.summary && book.validation.summary.error) || 0,
      warnings: Number(book.validation.summary && book.validation.summary.warning) || 0,
      productBySheet: productBySheet.value,
      importBatchId: importBatchId.value
    });
  }
  pack.value = book;
  const read = book.sheetsRead || [];
  if (read.length > 1) sheet.value = "";
  else if (book.sheet) sheet.value = book.sheet;
  if (book.intake && book.intake.headerRow) headerRow.value = book.intake.headerRow;
  rememberChoices(book);
}
function sheetScopeMatches() {
  const read = (pack.value && pack.value.sheetsRead) || [];
  if (!sheet.value) return read.length !== 1;
  return read.length === 1 && read[0] === sheet.value;
}
function productCodeOf(loan) {
  const raw = (loan && loan.raw) || {};
  const value = raw.productCode == null ? "" : String(raw.productCode).trim();
  return value;
}
async function pickProduct(loan, code) {
  loan.product = code;
  if (code) loan.basis = "从产品配置中选择";
  if (!code || !intake.value) return;
  const value = productCodeOf(loan);
  const others = intake.value.loans.filter((item) => item.id !== loan.id && productCodeOf(item) === value);
  if (!others.length) return;
  const yes = await askConfirm("是否把「" + productLabel(code) + "」也标到这些产品代码相同的债项上？", {
    title: "相同产品代码",
    detail: "产品代码「" + (value || "（空）") + "」还有 " + others.length + " 笔",
    confirmText: "是",
    cancelText: "否"
  });
  if (!yes || !intake.value) return;
  intake.value.loans.forEach((item) => {
    if (item.id === loan.id || productCodeOf(item) !== value) return;
    item.product = code;
    item.basis = "从产品配置中选择";
  });
}
async function detectProducts() {
  if (!intake.value || applying.value) return;
  if (!intake.value.loans.some((loan) => !loan.product)) return;
  applying.value = true;
  stepError.value = "";
  try {
    const detected = await detectMeasureProducts({
      uploadId: uploadId.value,
      version: (currentVersion.value && currentVersion.value.version) || "",
      snapshotId: snapshotId.value,
      samples: uploadId.value ? [] : intake.value.loans.slice(0, 120).map((loan) => loan.raw || {})
    });
    const byCode = {};
    (detected.groups || []).forEach((item) => {
      if (item.product) byCode[item.id] = item;
    });
    intake.value.loans.forEach((loan) => {
      if (loan.product) return;
      const hit = byCode[productCodeOf(loan)];
      if (!hit) return;
      loan.product = hit.product;
      loan.basis = "模型识别：" + (hit.reason || productLabel(hit.product));
    });
    productModelError.value = detected.modelError || "";
    if (detected.modelError) stepError.value = detected.modelError;
  } catch (err) {
    stepError.value = err.message || "模型没有识别产品";
    throw err;
  } finally {
    applying.value = false;
  }
}
async function applyChoices() {
  if (!intake.value || applying.value) return;
  const productsBody = {};
  intake.value.loans.forEach((loan) => {
    if (loan.product) productsBody[loan.id] = loan.product;
  });
  const headers = intake.value.headers || [];
  const columns = {};
  Object.entries(intake.value.mappings || {}).forEach(([code, suggestions]) => {
    const next = {};
    (suggestions || []).forEach((item) => {
      if (item.column && headers.includes(item.column)) next[item.stdCode] = item.column;
    });
    if (Object.keys(next).length) columns[code] = next;
  });
  if (!uploadId.value && !Object.keys(productsBody).length && !Object.keys(columns).length) return;
  applying.value = true;
  stepError.value = "";
  try {
    replacePack(await applyMeasureChoices({
      uploadId: uploadId.value,
      sheet: sheet.value,
      headerRow: headerRow.value,
      version: (currentVersion.value && currentVersion.value.version) || "",
      jurisdiction: session.jurisdiction,
      snapshotId: snapshotId.value,
      templateMode: selectedProducts.value.length > 0,
      selectedProducts: selectedProducts.value.slice(),
      productBySheet: productBySheet.value,
      products: productsBody,
      columns
    }));
  } catch (err) {
    stepError.value = err.message || "没有按配置重算";
    throw err;
  } finally {
    applying.value = false;
  }
}
function acceptMappedColumns(mappings) {
  Object.entries(mappings || {}).forEach(([code, suggestions]) => {
    suggestions.forEach((item) => {
      autoColumn.value[code + "\n" + item.stdCode] = item.column || "";
    });
  });
}
async function fillMappings() {
  if (!intake.value) return;
  const codes = [...new Set(intake.value.loans.map((loan) => loan.product).filter(Boolean))];
  if (!codes.length) return;
  applying.value = true;
  stepError.value = "";
  try {
    const headers = intake.value.headers || [];
    const samples = uploadId.value ? [] : intake.value.loans.slice(0, 120).map((loan) => loan.raw || {});
    const mapped = await mapMeasureFields({
      products: codes,
      headers,
      samples,
      uploadId: uploadId.value,
      version: (currentVersion.value && currentVersion.value.version) || "",
      snapshotId: snapshotId.value,
      jurisdiction: session.jurisdiction
    });
    if (pack.value && pack.value.intake) pack.value.intake.mappings = mapped.mappings || {};
    const products = {};
    intake.value.loans.forEach((loan) => {
      if (loan.product) products[loan.id] = loan.product;
    });
    const columns = {};
    Object.entries(mapped.mappings || {}).forEach(([code, suggestions]) => {
      const next = {};
      suggestions.forEach((item) => {
        if (item.column && headers.includes(item.column)) next[item.stdCode] = item.column;
      });
      if (Object.keys(next).length) columns[code] = next;
    });
    replacePack(await applyMeasureChoices({
      uploadId: uploadId.value,
      sheet: sheet.value,
      headerRow: headerRow.value,
      version: (currentVersion.value && currentVersion.value.version) || "",
      jurisdiction: session.jurisdiction,
      snapshotId: snapshotId.value,
      templateMode: selectedProducts.value.length > 0,
      selectedProducts: selectedProducts.value.slice(),
      productBySheet: productBySheet.value,
      products,
      columns
    }));
    if (pack.value && pack.value.intake) pack.value.intake.mappings = mapped.mappings || {};
    acceptMappedColumns(mapped.mappings);
    mappingModelError.value = mapped.modelError || "";
    mappingDiagnostics.value = mapped.diagnostics || null;
    if (mapped.modelError) stepError.value = mapped.modelError;
  } catch (err) {
    stepError.value = err.message || "字段没有对上";
    throw err;
  } finally {
    applying.value = false;
  }
}
function go(index) {
  const n = index + 1;
  if (n <= maxStep.value) step.value = n;
}
function crmLabel(row) {
  const crm = row.crm || {};
  if (crm.applied) return "已拆分";
  if (crm.status === "ineligible") return "不合格";
  if (crm.status === "off") return "未启用";
  return "不拆分";
}
async function acceptAllMappings() {
  const yes = await askConfirm(
    "确认后会接受当前全部映射结果，未匹配的必填字段将带着缺失进入后续分类、权重、EAD 和缓释计算。是否继续？",
    { title: "接受缺失并继续", confirmText: "接受并继续", danger: true }
  );
  if (!yes) return;
  mapOk.value = true;
}

async function runClassification() {
  if (!uploadId.value) {
    stepError.value = "请先上传工作簿。暴露分类交给权重计算。";
    return;
  }
  applying.value = true;
  stepError.value = "";
  try {
    const version = (currentVersion.value && currentVersion.value.version) || "";
    const data = await classifyMeasure(uploadId.value, version, snapshotId.value);
    pack.value = { ...pack.value, ...data };
    classified.value = true;
    weighted.value = false;
  } catch (err) {
    stepError.value = err.message || "暴露分类没有跑完";
  } finally {
    applying.value = false;
  }
}
async function runWeight() {
  if (!uploadId.value) {
    stepError.value = "请先上传工作簿。";
    return;
  }
  if (!classified.value) {
    stepError.value = "请先完成暴露分类。";
    return;
  }
  applying.value = true;
  stepError.value = "";
  try {
    const version = (currentVersion.value && currentVersion.value.version) || "";
    const data = await weightMeasure(uploadId.value, version, snapshotId.value);
    pack.value = { ...pack.value, ...data };
    weighted.value = true;
  } catch (err) {
    stepError.value = err.message || "风险权重没有算完";
  } finally {
    applying.value = false;
  }
}

async function finish(n) {
  if (n === 2) {
    if (taskSnapshotMissing.value) {
      stepError.value = "正式计量任务没有绑定已发布配置快照，不能生成模板或执行计量。请先在任务中绑定配置快照。";
      return;
    }
    if (!selectedProducts.value.length) {
      stepError.value = "请先选择本次计划导入的产品。";
      return;
    }
    if (!templateReady.value) {
      stepError.value = "选中的产品存在配置不完整项，请先处理后再进入导入。";
      return;
    }
    done.value = { ...done.value, 2: true };
    step.value = 3;
    return;
  }
  if (n === 3) {
    if (imported.value && imported.value.template && missingProductSheets.value.length) {
      stepError.value = "以下产品在文件中没有数据 Sheet：" + missingProductSheets.value.map((row) => row.productLabel).join("、");
      return;
    }
    try { await applyChoices(); } catch (err) { return; }
    if (importBlocked.value) {
      stepError.value = "导入数据仍有阻断错误，请先修复后再进入字段映射。";
      return;
    }
    try { await fillMappings(); } catch (err) { return; }
    classified.value = false;
    weighted.value = false;
  }
  if (n === 4) {
    try { await applyChoices(); } catch (err) { return; }
    classified.value = false;
    weighted.value = false;
  }
  if (n === 9) {
    if (saving.value) return;
    if (taskCtx.value && !snapshotId.value) {
      saveError.value = "正式计量任务没有绑定已发布配置快照，不能写入正式批次。";
      return;
    }
    if (resultGap.value.blocked) {
      saveError.value = resultGap.value.missingEad
        ? "还有 " + resultGap.value.missingEad + " 笔没有 EAD。请在第七步核对产品 EAD 配置后再写入正式批次。"
        : resultGap.value.missingWeight
          ? "还有 " + resultGap.value.missingWeight + " 笔没有风险权重。请在第六步核对后再写入正式批次。"
          : "这批数据还没有计量结果，不能写入正式批次。";
      return;
    }
    saving.value = true;
    saveError.value = "";
    archiveError.value = "";
    try {
      const version = currentVersion.value || {};
      const saved = await saveMeasureRun({
        name: batchName.value,
        institution: orgName(),
        jurisdiction: session.jurisdiction,
        version: version.version || "",
        baseDate: session.baseDate,
        uploadId: uploadId.value,
        choiceId: choiceId.value,
        taskId: taskCtx.value ? taskCtx.value.task.id : "",
        snapshotId: snapshotId.value,
        importBatchId: importBatchId.value,
        templateId: templateMeta.value ? templateMeta.value.templateId : "",
        templateFingerprint: templateMeta.value ? templateMeta.value.templateFingerprint : "",
        requestId: importBatchId.value || ""
      });
      savedId.value = saved.id;
      if (taskCtx.value) {
        try {
          const detail = await archiveSubtask(taskCtx.value.task.id, taskCtx.value.sub.id, saved.id);
          const sub = (detail.subs || []).find((item) => item.id === taskCtx.value.sub.id);
          if (sub) taskCtx.value = { ...taskCtx.value, sub };
        } catch (err) {
          archiveError.value = err.message || "归档到子任务失败";
        }
      }
      done.value = { ...done.value, 9: true };
      step.value = 9;
    } catch (err) {
      saveError.value = err.message || "没有写入";
    } finally {
      saving.value = false;
    }
    return;
  }
  done.value = { ...done.value, [n]: true };
  step.value = Math.min(n + 1, 9);
}

async function retryArchive() {
  if (!taskCtx.value || !savedId.value) return;
  archiveError.value = "";
  try {
    const detail = await archiveSubtask(taskCtx.value.task.id, taskCtx.value.sub.id, savedId.value);
    const sub = (detail.subs || []).find((item) => item.id === taskCtx.value.sub.id);
    if (sub) taskCtx.value = { ...taskCtx.value, sub };
  } catch (err) {
    archiveError.value = err.message || "归档到子任务失败";
  }
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result || "");
      const comma = text.indexOf(",");
      resolve(comma >= 0 ? text.slice(comma + 1) : text);
    };
    reader.onerror = () => reject(new Error("文件没有读出来"));
    reader.readAsDataURL(file);
  });
}
function applyBook(book) {
  truncated.value = !!book.truncated;
  replacePack(book);
  if (book.headerRow) headerRow.value = Number(book.headerRow);
  if (book.amountColumn) amountColumn.value = book.amountColumn;
  importValidation.value = book.validation || null;
  importIssues.value = (book.validation && book.validation.issues) || [];
  importBatchId.value = book.importBatchId || "";
  templateMeta.value = book.templateMeta || null;
  productBySheet.value = (book.templateMeta && book.templateMeta.productBySheet) || (book.template && book.template.productBySheet) || {};
  if (book.templateMeta && Array.isArray(book.templateMeta.selectedProducts) && book.templateMeta.selectedProducts.length) {
    selectedProducts.value = book.templateMeta.selectedProducts.slice();
  }
  const loans = (book.intake && book.intake.loans) || [];
  const validation = importValidation.value || {};
  imported.value = {
    source: book.filename || book.sourceFile || fileName.value || "上传的工作簿",
    rows: loans.length,
    cols: book.intake.headers.length,
    ok: loans.filter((loan) => loan.product).length,
    productMissing: loans.filter((loan) => !loan.product).length,
    fieldAnomaly: loans.filter((loan) => loan.anomaly).length,
    missing: loans.filter((loan) => !loan.product || loan.anomaly).length,
    amountColumn: book.amountColumn || "",
    amountMatched: book.amountMatched !== false,
    template: !!book.templateMode,
    errors: Number(validation.summary && validation.summary.error) || 0,
    warnings: Number(validation.summary && validation.summary.warning) || 0,
    importBatchId: importBatchId.value,
    productBySheet: productBySheet.value
  };
  pendingFile.value = null;
  pendingSheets.value = [];
  pendingCandidates.value = [];
  classified.value = false;
  weighted.value = false;
  mapOk.value = false;
  savedId.value = "";
}
async function loadFile(event) {
  const file = event.target.files && event.target.files[0];
  fileName.value = file ? file.name : "";
  if (!file) return;
  reading.value = true;
  readError.value = "";
  resetMemory();
  try {
    const content = await fileToBase64(file);
    pendingFile.value = { filename: file.name, content };
    applyBook(await uploadWorkbook({
      filename: file.name,
      content,
      headerRow: 0,
      amountColumn: "",
      version: (currentVersion.value && currentVersion.value.version) || "",
      jurisdiction: session.jurisdiction,
      snapshotId: snapshotId.value,
      templateMode: selectedProducts.value.length > 0,
      selectedProducts: selectedProducts.value.slice()
    }));
  } catch (err) {
    readError.value = err.message || "工作簿没有读出来";
    const data = err.data || {};
    pendingSheets.value = data.sheets || [];
    pendingCandidates.value = data.headerCandidates || [];
    if (data.headerRow) headerRow.value = Number(data.headerRow);
    if (data.sheet) sheet.value = data.sheet;
    else if (pendingSheets.value.length) sheet.value = pendingSheets.value[0];
    if (data.amountColumn) amountColumn.value = data.amountColumn;
  } finally {
    reading.value = false;
  }
}

const pendingHeaders = computed(() => {
  if (!pendingCandidates.value.length) return [];
  const hit = pendingCandidates.value.find((item) => Number(item.row) === Number(headerRow.value));
  return (hit || pendingCandidates.value[0]).headers || [];
});

async function rereadPending() {
  if (!pendingFile.value || reading.value) return false;
  reading.value = true;
  readError.value = "";
  try {
    applyBook(await uploadWorkbook({
      filename: pendingFile.value.filename,
      content: pendingFile.value.content,
      sheet: sheet.value,
      headerRow: headerRow.value,
      amountColumn: amountColumn.value,
      version: (currentVersion.value && currentVersion.value.version) || "",
      jurisdiction: session.jurisdiction,
      snapshotId: snapshotId.value,
      templateMode: selectedProducts.value.length > 0,
      selectedProducts: selectedProducts.value.slice()
    }));
    return true;
  } catch (err) {
    readError.value = err.message || "工作簿没有读出来";
    const data = err.data || {};
    if (data.headerCandidates) pendingCandidates.value = data.headerCandidates;
    if (data.sheet) sheet.value = data.sheet;
    return false;
  } finally {
    reading.value = false;
  }
}
async function rereadSheet() {
  if (!uploadId.value || reading.value) return;
  reading.value = true;
  readError.value = "";
  try {
    applyBook(await uploadWorkbook({
      uploadId: uploadId.value,
      sheet: sheet.value,
      headerRow: headerRow.value,
      amountColumn: amountColumn.value,
      version: (currentVersion.value && currentVersion.value.version) || "",
      jurisdiction: session.jurisdiction,
      snapshotId: snapshotId.value
    }));
    return true;
  } catch (err) {
    readError.value = err.message || "工作簿没有读出来";
    return false;
  } finally {
    reading.value = false;
  }
}
async function onSheetPick(value) {
  sheet.value = value;
  if (!uploadId.value) return;
  await rereadSheet();
}

async function onAmountPick(value) {
  amountColumn.value = value;
  if (!uploadId.value) return;
  await rereadSheet();
}
function rawPreview(loan) {
  const raw = loan.raw || {};
  return {
    id: loan.id,
    gl: raw.glAcct,
    customer: loan.customer,
    name: loan.name,
    code: raw.productCode,
    ccy: raw.ccy,
    balance: raw.balance,
    cust: raw.custType || "（空）",
    collateral: raw.collateralType || "—",
    overdue: raw.overdueDays,
    loanClass: raw.loanClass
  };
}
const productStats = computed(() => {
  const bag = {};
  (intake.value ? intake.value.loans : []).forEach((loan) => {
    const key = loan.product || "";
    bag[key] = (bag[key] || 0) + 1;
  });
  return bag;
});
const productCodes = computed(() => [...new Set(results.value.map((row) => row.product).filter(Boolean))]);
watch(productCodes, (codes) => {
  if (codes.includes(eadProduct.value)) return;
  const rules = (pack.value && pack.value.rules && pack.value.rules.ead) || [];
  const withRule = codes.find((code) => rules.some((rule) => rule.product === code));
  eadProduct.value = withRule || codes[0] || "";
}, { immediate: true });
const eadRows = computed(() => results.value.filter((row) => !eadProduct.value || row.product === eadProduct.value));
const mapGroups = computed(() => {
  if (!intake.value) return [];
  return Object.entries(intake.value.mappings).map(([code, suggestions]) => ({
    code,
    label: productLabel(code),
    count: intake.value.loans.filter((loan) => loan.product === code).length,
    suggestions
  }));
});
const mapSummary = computed(() => {
  const all = mapGroups.value.flatMap((group) => group.suggestions);
  return {
    groups: mapGroups.value.length,
    fields: all.length,
    high: all.filter((item) => item.confidence >= 0.95).length,
    review: all.filter((item) => item.needsReview).length,
    none: all.filter((item) => !item.column && !item.constant).length
  };
});

watch(() => [session.orgId, session.baseDate, session.orgs.length], () => {
  if (!nameTouched.value) batchName.value = suggestedName();
});

function draftKey() {
  const task = route.query.task ? String(route.query.task) : "";
  const sub = route.query.sub ? String(route.query.sub) : "";
  return "rwa-wizard-draft-v11:" + (task ? task + ":" + sub : "standalone");
}
function draftPayload() {
  return {
    at: Date.now(),
    versionId: session.versionId || "",
    step: step.value,
    done: done.value,
    batchName: batchName.value,
    uploadId: uploadId.value,
    choiceId: choiceId.value,
    mapOk: mapOk.value,
    classified: classified.value,
    weighted: weighted.value,
    fileName: fileName.value,
    sheet: sheet.value,
    headerRow: headerRow.value,
    amountColumn: amountColumn.value,
    eadProduct: eadProduct.value,
    autoProduct: autoProduct.value,
    autoColumn: autoColumn.value,
    selectedProducts: selectedProducts.value,
    templateDownloaded: templateDownloaded.value,
    templateMeta: templateMeta.value,
    importBatchId: importBatchId.value
  };
}
function persistDraft() {
  if (!draftReady || restoring) return;
  if (!hasProgress.value) {
    try { sessionStorage.removeItem(draftKey()); } catch { /* 忽略 */ }
    return;
  }
  try { sessionStorage.setItem(draftKey(), JSON.stringify(draftPayload())); } catch { /* 忽略容量不足 */ }
}
function scheduleDraft() {
  if (!draftReady || restoring) return;
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(persistDraft, 400);
}
watch(
  [step, done, batchName, uploadId, choiceId, mapOk, classified, weighted, fileName, sheet, headerRow, amountColumn, eadProduct, autoProduct, autoColumn, selectedProducts, templateDownloaded, templateMeta, importBatchId],
  scheduleDraft,
  { deep: true }
);
function clearDraft() {
  try { sessionStorage.removeItem(draftKey()); } catch { /* 忽略 */ }
}
function resetAfterLostUpload() {
  uploadId.value = "";
  choiceId.value = "";
  step.value = 1;
  done.value = {};
  mapOk.value = false;
  classified.value = false;
  weighted.value = false;
  autoProduct.value = {};
  autoColumn.value = {};
  imported.value = null;
  importIssues.value = [];
  importValidation.value = null;
  importBatchId.value = "";
  productBySheet.value = {};
}
async function restoreDraft() {
  let draft = null;
  try {
    draft = JSON.parse(sessionStorage.getItem(draftKey()) || "null");
  } catch {
    draft = null;
  }
  if (!draft) return;
  if (String(draft.versionId || "") !== String(session.versionId || "")) {
    clearDraft();
    return;
  }
  const ok = await askConfirm("发现上次未完成的计量向导进度（第 " + (Number(draft.step) || 1) + " 步）。恢复后可以继续上次的操作。", {
    title: "恢复计量向导",
    detail: "进度只保留在当前浏览器会话中；如果不恢复，将从头开始。",
    confirmText: "恢复进度",
    cancelText: "从头开始"
  });
  if (!ok) {
    clearDraft();
    return;
  }
  restoring = true;
  try {
    step.value = Math.min(Math.max(Number(draft.step) || 1, 1), 9);
    done.value = draft.done && typeof draft.done === "object" ? draft.done : {};
    if (draft.batchName) {
      batchName.value = draft.batchName;
      nameTouched.value = true;
    }
    uploadId.value = draft.uploadId || "";
    choiceId.value = draft.choiceId || "";
    mapOk.value = !!draft.mapOk;
    classified.value = !!draft.classified;
    weighted.value = !!draft.weighted;
    fileName.value = draft.fileName || "";
    if (draft.sheet != null) sheet.value = String(draft.sheet);
    headerRow.value = Number(draft.headerRow) || 0;
    amountColumn.value = draft.amountColumn || "";
    eadProduct.value = draft.eadProduct || "";
    autoProduct.value = draft.autoProduct && typeof draft.autoProduct === "object" ? draft.autoProduct : {};
    autoColumn.value = draft.autoColumn && typeof draft.autoColumn === "object" ? draft.autoColumn : {};
    selectedProducts.value = Array.isArray(draft.selectedProducts) ? draft.selectedProducts.slice() : [];
    templateDownloaded.value = !!draft.templateDownloaded;
    templateMeta.value = draft.templateMeta || null;
    importBatchId.value = draft.importBatchId || "";
    if (importBatchId.value && !uploadId.value) {
      try {
        const importedBatch = await fetchMeasureImportBatch(importBatchId.value);
        importValidation.value = { issues: importedBatch.rows.flatMap((row) => row.issues || []), summary: importedBatch.summary || {} };
        importIssues.value = importValidation.value.issues;
        productBySheet.value = importedBatch.productBySheet || {};
      } catch (err) {
        importBatchId.value = "";
      }
    }
    if (uploadId.value) {
      try {
        await restoreUploadedBook();
        restoreTone.value = "info";
        restoreNotice.value = "已恢复上次的导入文件和向导进度（第 " + step.value + " 步）。";
      } catch (err) {
        resetAfterLostUpload();
        clearDraft();
        restoreTone.value = "warn";
        restoreNotice.value = "上次上传的工作簿已经失效，已回到第一步重新开始。";
      }
    }
  } finally {
    restoring = false;
  }
}
async function restoreUploadedBook() {
  const productsBody = {};
  Object.entries(autoProduct.value || {}).forEach(([id, code]) => {
    if (code) productsBody[id] = code;
  });
  const columns = {};
  Object.entries(autoColumn.value || {}).forEach(([key, column]) => {
    if (!column) return;
    const index = key.indexOf("\n");
    if (index < 0) return;
    const code = key.slice(0, index);
    const stdCode = key.slice(index + 1);
    if (!columns[code]) columns[code] = {};
    columns[code][stdCode] = column;
  });
  const book = await applyMeasureChoices({
    uploadId: uploadId.value,
    sheet: sheet.value,
    headerRow: headerRow.value,
    amountColumn: amountColumn.value,
    version: (currentVersion.value && currentVersion.value.version) || "",
    jurisdiction: session.jurisdiction,
    snapshotId: snapshotId.value,
    templateMode: selectedProducts.value.length > 0,
    selectedProducts: selectedProducts.value.slice(),
    productBySheet: productBySheet.value,
    products: productsBody,
    columns
  });
  replacePack(book);
}
function onBeforeUnload(event) {
  if (!hasProgress.value) return;
  persistDraft();
  event.preventDefault();
  event.returnValue = "";
}
onBeforeRouteLeave(async () => {
  if (!hasProgress.value) return true;
  persistDraft();
  return askConfirm("计量向导还没有写入结果。离开后进度会保留在当前浏览器会话，下次打开可以恢复。", {
    title: "离开计量向导",
    confirmText: "离开",
    cancelText: "继续留在本页"
  });
});
onBeforeUnmount(() => {
  if (draftTimer) clearTimeout(draftTimer);
  persistDraft();
  window.removeEventListener("beforeunload", onBeforeUnload);
});

watch(scopeVersion, async (version) => {
  if (!version) return;
  try {
    const list = await fetchProductStandardProducts(version);
    configuredProducts.value = (list || []).filter((item) => item.ruleVersion === version);
    selectedProducts.value = [];
    templateDownloaded.value = false;
    templateMeta.value = null;
    await loadProductCatalog();
  } catch (err) {
    stepError.value = "该版本的产品标准字段没有读到";
  }
});
watch(() => snapshotId.value, () => {
  selectedProducts.value = [];
  templateDownloaded.value = false;
  templateMeta.value = null;
  loadProductCatalog();
});
onMounted(async () => {
  batchName.value = suggestedName();
  await loadTaskContext();
  try {
    const [book, list] = await Promise.all([fetchMeasure(), fetchProductStandardProducts(scopeVersion.value)]);
    configuredProducts.value = (list || []).filter((item) => item.ruleVersion === scopeVersion.value);
    replacePack(book);
    await loadProductCatalog();
    await restoreDraft();
  } catch (err) {
    error.value = (err.response && err.response.data && err.response.data.error) || "计量数据没有读到";
  }
  draftReady = true;
  window.addEventListener("beforeunload", onBeforeUnload);
});
</script>

<template>
  <div v-if="error" class="notice danger"><span class="ni">!</span><div>{{ error }}</div></div>
  <div v-else-if="!pack" class="loading"><span class="spin"></span>正在读取</div>
  <template v-else>
    <div v-if="taskCtx" class="notice info">
      <span class="ni">i</span>
      <div>本次向导由主任务「{{ taskCtx.task.name }}」的子任务「{{ taskCtx.sub.name }}」触发。监管规则版本 {{ taskCtx.task.version }}、机构 {{ taskCtx.task.institution }} 继承主任务，本次不能修改。正式计量绑定配置快照 <span class="mono">{{ taskCtx.task.snapshotId || "未绑定" }}</span>，计量写入数据库后自动归档到这个子任务。</div>
    </div>
    <div v-if="taskError" class="notice danger"><span class="ni">!</span><div>{{ taskError }}</div></div>
    <div v-if="restoreNotice" class="notice" :class="restoreTone"><span class="ni">{{ restoreTone === "warn" ? "!" : "i" }}</span><div>{{ restoreNotice }}</div></div>
    <div class="panel" style="margin-bottom: 12px">
      <div class="panel-head">
        <h3>计量向导</h3>
        <span class="sub">每一步的处理进度、成功数量与异常数量都会实时反映</span>
      </div>
      <div class="panel-body">
        <div class="steps">
          <template v-for="(label, index) in steps" :key="label">
            <div class="step" :class="{ active: step === index + 1, done: done[index + 1] && step !== index + 1 }" @click="go(index)">
              <span class="sn">{{ done[index + 1] && step !== index + 1 ? "✓" : index + 1 }}</span>{{ label }}
            </div>
            <span v-if="index < steps.length - 1" class="step-arrow">›</span>
          </template>
        </div>
      </div>
    </div>

    <div v-if="step === 1" class="panel">
      <div class="panel-head"><h3>第一步：选择计量范围</h3><span class="sub">地区、版本和机构从已有配置里选。没有配置项时再填写</span></div>
      <div class="panel-body">
        <div class="grid c2">
          <div class="field"><label>司法管辖区</label>
            <select v-if="session.jurisdictions.length" :value="session.jurisdiction" :disabled="!!taskCtx" @change="onJurisdiction($event.target.value)">
              <option v-for="item in session.jurisdictions" :key="item.code" :value="item.code">{{ item.label }}</option>
            </select>
            <input v-else v-model="session.jurisdiction" :disabled="!!taskCtx" />
          </div>
          <div class="field"><label>监管规则版本</label>
            <select v-if="versionOptions.length" v-model="session.versionId" :disabled="!!taskCtx">
              <option v-for="item in versionOptions" :key="item.id" :value="item.id">{{ versionText(item) }}</option>
            </select>
            <input v-else :value="(currentVersion || {}).version || ''" readonly />
          </div>
          <div class="field"><label>计量基准日</label>
            <input :value="session.baseDate" type="date" :disabled="!!taskCtx" @input="onBaseDate($event.target.value)" />
          </div>
          <div class="field"><label>银行或机构</label>
            <select v-if="orgsHere.length" :value="session.orgId" :disabled="!!taskCtx" @change="onOrg($event.target.value)">
              <option v-for="item in orgsHere" :key="item.id" :value="item.id">{{ item.name }}</option>
            </select>
            <input v-else :value="institutionText" :disabled="!!taskCtx" @input="institutionText = $event.target.value" />
          </div>
          <div class="field" style="grid-column: 1 / -1">
            <label>计量批次名称</label>
            <input v-model="batchName" type="text" @input="nameTouched = true" />
            <div class="hint">这次执行结果的主键。结果明细按这个名称列出。同名不能再执行一次。</div>
          </div>
        </div>
        <div class="notice info"><span class="ni">i</span><div>规则版本决定本次计量适用的全部规则。计量的规则版本会被固化记录在批次中，规则更新后，历史批次不会自动套用新规则。</div></div>
        <div class="grid c4">
          <div class="kpi accent"><div class="k-label">司法管辖区</div><div class="k-value sm">{{ jurisdictionRow ? jurisdictionRow.label : session.jurisdiction }}</div><div class="k-foot">{{ jurisdictionRow ? jurisdictionRow.regulator : "没有配置监管机构" }}</div></div>
          <div class="kpi"><div class="k-label">监管规则版本</div><div class="k-value sm">{{ (currentVersion || {}).version || "未选择" }}</div><div class="k-foot">{{ (currentVersion || {}).name || "没有配置版本" }}</div></div>
          <div class="kpi"><div class="k-label">计量基准日</div><div class="k-value sm">{{ session.baseDate }}</div><div class="k-foot">写入批次时使用这一天</div></div>
          <div class="kpi"><div class="k-label">该版本产品字段</div><div class="k-value sm">{{ productFieldCount }}</div><div class="k-foot">{{ versionProducts.length }} 个产品</div></div>
        </div>
        <div class="notice ok"><span class="ni">✓</span><div>该版本已加载 {{ versionProducts.length }} 个产品族、{{ productFieldCount }} 个标准字段。分类、风险权重、EAD 和缓释都按当前监管版本的产品配置和规则文档执行。</div></div>
        <button type="button" class="btn primary" @click="finish(1)">确认范围，下一步 →</button>
      </div>
    </div>

    <div v-else-if="step === 2" class="panel">
      <div class="panel-head"><h3>第二步：选择产品并下载模板</h3><span class="sub">先确定本次导入的产品范围，再下载带字段和数据标准的 Excel 模板</span></div>
      <div class="panel-body">
        <div class="notice info"><span class="ni">i</span><div>模板由当前监管版本或任务配置快照的产品配置生成。每个产品一个数据 Sheet，字段来自产品标准字段，字段数据标准来自数据标准文档。正式计量任务必须使用已发布快照。</div></div>
        <div v-if="taskSnapshotMissing" class="notice danger"><span class="ni">!</span><div>当前主任务没有绑定已发布配置快照。正式计量不能回退到当前可编辑版本，请先在任务中绑定快照后再生成模板。</div></div>
        <div v-if="templateDownloaded" class="notice ok"><span class="ni">✓</span><div>模板已下载。填写完成后进入下一步导入；如果修改了产品范围，请重新下载模板。</div></div>
        <div v-else class="notice warn"><span class="ni">!</span><div>建议先下载模板并按模板填写。未下载模板也可以导入，但字段自动映射效果取决于表头是否与标准字段一致。</div></div>
        <MeasureProductPicker
          v-if="!taskSnapshotMissing"
          :products="productCatalog"
          :selected="selectedProducts"
          :loading="catalogLoading"
          @update:selected="setSelectedProducts"
          @download="downloadTemplate"
        />
        <div class="notice info" style="margin-top: 12px">
          <span class="ni">i</span>
          <div>配置来源：{{ catalogSource === "snapshot" ? "任务快照" : "当前版本" }}<template v-if="snapshotId"> · <span class="mono">{{ snapshotId }}</span></template></div>
        </div>
        <div v-if="stepError" class="notice danger"><span class="ni">!</span><div>{{ stepError }}</div></div>
        <div class="btn-group" style="margin-top: 12px">
          <button type="button" class="btn primary" :disabled="taskSnapshotMissing || !selectedProducts.length || !templateReady" @click="finish(2)">下一步：导入模板数据 →</button>
          <button type="button" class="btn" :disabled="taskSnapshotMissing || !selectedProducts.length" @click="downloadTemplate">重新下载模板</button>
          <button type="button" class="btn" @click="step = 1">← 返回计量范围</button>
        </div>
      </div>
    </div>

    <div v-else-if="step === 3" class="panel">
      <div class="panel-head"><h3>第三步：导入模板数据</h3><span class="sub">按模板 Sheet 归属产品，导入后先检查数据质量，再进入字段映射</span></div>
      <div class="panel-body">
        <div v-if="!imported || imported.template" class="panel" style="margin-bottom: 12px">
          <div class="panel-head">
            <h3>本次导入的产品范围</h3>
            <span class="sub">模板应一个产品一个数据 Sheet；Sheet 名称被修改后可在这里重新指定产品</span>
          </div>
          <div class="panel-body tight">
            <div class="table-wrap">
              <table class="tbl compact">
                <thead>
                  <tr><th>产品族</th><th>产品代码</th><th>模板字段</th><th>数据 Sheet</th><th>行数</th><th>状态</th></tr>
                </thead>
                <tbody>
                  <tr v-for="row in productScopeRows" :key="row.key">
                    <td>
                      <b>{{ row.productLabel }}</b>
                      <span v-if="row.productCode" class="mono dim"> · {{ row.productCode }}</span>
                    </td>
                    <td>{{ row.product ? ((row.product.productCodes || []).length + " 个") : "—" }}</td>
                    <td>{{ row.fieldCount == null ? "—" : row.fieldCount }}</td>
                    <td>
                      <select
                        v-if="imported && row.sheet"
                        :value="row.productCode"
                        @change="setSheetProduct(row.sheet, $event.target.value)"
                      >
                        <option value="">请选择</option>
                        <option v-for="product in selectedCatalogProducts" :key="product.code" :value="product.code">{{ product.label }}（{{ product.code }}）</option>
                      </select>
                      <span v-else class="mono dim">{{ row.sheet || row.expectedSheet || "—" }}</span>
                    </td>
                    <td>{{ imported ? row.rowCount : "—" }}</td>
                    <td><span class="tag" :class="productScopeStatus(row).tone">{{ productScopeStatus(row).label }}</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="unassignedProductSheets.length" class="hint">
              文件里有 {{ unassignedProductSheets.length }} 个 Sheet 未归属产品：{{ unassignedProductSheets.map((row) => row.sheet).join("、") }}。可在上表选择产品，或忽略。
            </p>
          </div>
        </div>
        <template v-if="!imported">
          <div v-if="reading" class="loading"><span class="spin"></span>正在读取</div>
          <div v-if="readError" class="notice danger"><span class="ni">!</span><div>{{ readError }}</div></div>
          <div class="notice info"><span class="ni">i</span><div>请上传按第二步模板填写的 .xlsx 文件。每个产品一个数据 Sheet，Sheet 名称对应产品族；第 1 行是中文表头，第 2 行是隐藏字段编码。模板模式不再调用产品识别模型，字段按编码、数据标准和名称自动映射。</div></div>
          <label class="upload-box">
            <strong>点击选择 Excel 文件</strong>
            <span>支持 .xlsx{{ fileName ? " · 已选择 " + fileName : "" }}</span>
            <input type="file" accept=".xlsx" hidden @change="loadFile" />
          </label>
        </template>
        <template v-else>
          <div v-if="readError" class="notice danger"><span class="ni">!</span><div>{{ readError }}</div></div>
          <div v-if="readError && pendingFile" class="panel" style="margin-bottom: 12px">
            <div class="panel-head">
              <h3>调整读取方式后重试</h3>
              <span class="sub">{{ pendingFile.filename }}</span>
            </div>
            <div class="panel-body">
              <div class="grid c3">
                <label class="field">工作表
                  <select v-model="sheet">
                    <option v-for="name in pendingSheets" :key="name" :value="name">{{ name }}</option>
                  </select>
                </label>
                <label class="field">表头所在行
                  <input v-model.number="headerRow" type="number" min="1" />
                </label>
                <label class="field">金额列
                  <select v-model="amountColumn">
                    <option value="">自动识别</option>
                    <option v-for="name in pendingHeaders" :key="name" :value="name">{{ name }}</option>
                  </select>
                </label>
              </div>
              <div class="btn-group" style="margin-top: 10px">
                <button type="button" class="btn primary" :disabled="reading" @click="rereadPending">{{ reading ? "正在读取" : "按当前设置重新读取" }}</button>
                <label class="btn">换一个文件<input type="file" accept=".xlsx,.xlsm" hidden @change="loadFile" /></label>
              </div>
            </div>
          </div>
          <div v-if="truncated" class="notice warn"><span class="ni">!</span><div>这个工作表超过 2000 行，这次只读了前 2000 行。</div></div>
          <div class="notice ok"><span class="ni">✓</span><div>已从「{{ sheetsLabel || "全部明细" }}」读取 {{ imported.rows }} 行，表头 {{ imported.cols }} 列。来源：{{ imported.source }}。<template v-if="imported.template">模板导入批次 <span class="mono">{{ imported.importBatchId || "—" }}</span>，产品归属按数据 Sheet 确定。</template><template v-else>识别产品只用这次读入的工作表。</template></div></div>
          <div v-if="uploadId && !imported.template" class="grid c3" style="margin-bottom: 12px">
            <div class="field"><label>工作表</label>
              <select v-if="intake.sheets.length" :value="sheet" :disabled="reading" @change="onSheetPick($event.target.value)">
                <option v-if="intake.sheets.length > 1" value="">全部明细</option>
                <option v-for="name in intake.sheets" :key="name" :value="name">{{ name }}</option>
              </select>
              <input v-else v-model="sheet" />
            </div>
            <div class="field"><label>表头所在行</label><input v-model.number="headerRow" type="number" /></div>
            <div class="field"><label>金额列</label>
              <select :value="amountColumn" @change="onAmountPick($event.target.value)">
                <option value="">自动识别</option>
                <option v-for="name in intake.headers" :key="name" :value="name">{{ name }}</option>
              </select>
            </div>
            <div class="btn-group">
              <button type="button" class="btn" :disabled="reading" @click="rereadSheet">{{ reading ? "正在读取" : "按当前工作表和表头重新读取" }}</button>
              <label class="btn">换一个文件<input type="file" accept=".xlsx,.xlsm" hidden @change="loadFile" /></label>
            </div>
          </div>
          <div class="grid c3" style="margin-bottom: 14px">
            <div class="kpi accent"><div class="k-label">导入总记录数</div><div class="k-value">{{ imported.rows }}</div><div class="k-foot">工作表 {{ sheetsLabel }}</div></div>
            <div class="kpi"><div class="k-label">阻断错误</div><div class="k-value sm">{{ imported.errors || 0 }}</div><div class="k-foot">必须修复后才能继续</div></div>
            <div class="kpi"><div class="k-label">警告</div><div class="k-value sm">{{ imported.warnings || 0 }}</div><div class="k-foot">可人工确认后继续</div></div>
          </div>
          <div v-if="imported.template" class="notice info"><span class="ni">i</span><div>模板模式已跳过产品自动识别。数据 Sheet 直接归属产品族，字段按隐藏字段编码、数据标准和中文表头自动映射。请先检查下方数据质量问题。</div></div>
          <MeasureIssueTable v-if="imported.template" :issues="importIssues" />
          <div class="panel">
            <div class="panel-head"><h3>原始债项数据预览</h3><span class="sub">显示前 12 行</span></div>
            <div class="panel-body tight"><div class="table-wrap">
              <table v-if="uploadId" class="tbl compact">
                <thead><tr><th v-for="name in intake.headers" :key="name">{{ name }}</th></tr></thead>
                <tbody>
                  <tr v-for="loan in intake.loans.slice(0, 12)" :key="loan.id">
                    <td v-for="name in intake.headers" :key="name" class="mono">{{ loan.raw[name] }}</td>
                  </tr>
                </tbody>
              </table>
              <table v-else class="tbl compact">
                <thead><tr><th>债项编号</th><th>GL A/C No.</th><th>Customer</th><th>Customer Name</th><th>Product Code</th><th>Currency Code</th><th>Value Balance(MOP)</th><th>Cust Type</th><th>Collateral Type1</th><th>Overdue Days</th><th>Loan Class</th></tr></thead>
                <tbody>
                  <tr v-for="loan in intake.loans.slice(0, 12)" :key="loan.id">
                    <td class="mono">{{ rawPreview(loan).id }}</td>
                    <td class="mono">{{ rawPreview(loan).gl }}</td>
                    <td class="mono">{{ rawPreview(loan).customer }}</td>
                    <td>{{ rawPreview(loan).name }}</td>
                    <td class="mono">{{ rawPreview(loan).code }}</td>
                    <td>{{ rawPreview(loan).ccy }}</td>
                    <td class="num">{{ money(rawPreview(loan).balance) }}</td>
                    <td>{{ rawPreview(loan).cust }}</td>
                    <td>{{ rawPreview(loan).collateral }}</td>
                    <td class="num">{{ rawPreview(loan).overdue }}</td>
                    <td>{{ rawPreview(loan).loanClass }}</td>
                  </tr>
                </tbody>
              </table>
            </div></div>
          </div>
          <div v-if="imported.missing && !imported.template" class="panel" style="margin-top: 12px">
            <div class="panel-head"><h3>识别出的异常数据（{{ imported.missing }}）</h3><span class="sub">必填字段缺失或不符合数据标准</span></div>
            <div class="panel-body tight"><div class="table-wrap">
              <table class="tbl compact">
                <thead><tr><th>债项编号</th><th>客户</th><th>异常类型</th><th>具体问题</th><th>处理方式</th></tr></thead>
                <tbody>
                  <tr v-for="loan in intake.loans.filter((item) => !item.product || item.anomaly)" :key="loan.id">
                    <td class="mono">{{ loan.id }}</td>
                    <td>{{ loan.name }}</td>
                    <td><span class="tag warn">{{ !loan.product ? "产品未识别" : loan.anomaly }}</span></td>
                    <td>{{ !loan.product ? "未识别到产品，请在第 3 步选择产品" : loan.anomalyDetail }}</td>
                    <td>{{ !loan.product ? "第 3 步选择产品" : "继续计量，走到兜底或标记待复核" }}</td>
                  </tr>
                </tbody>
              </table>
            </div></div>
          </div>
          <div v-if="applying" class="loading"><span class="spin"></span>正在读取</div>
          <div v-if="stepError" class="notice danger"><span class="ni">!</span><div>{{ stepError }}</div></div>
          <div class="btn-group" style="margin-top: 12px">
            <button type="button" class="btn primary" :disabled="applying || importBlocked" @click="finish(3)">{{ applying ? "正在计算" : "下一步：字段映射确认 →" }}</button>
            <button type="button" class="btn" @click="resetImportState()">重新导入</button>
          </div>
        </template>
      </div>
    </div>

    <div v-else-if="step === 4" class="panel">
      <div class="panel-head"><h3>第四步：字段映射确认</h3><span class="sub">模板字段自动映射，确认后才进入暴露分类</span></div>
      <div class="panel-body">
        <div v-if="applying" class="loading"><span class="spin"></span>正在读取</div>
        <div class="notice info"><span class="ni">i</span><div>模板模式优先按隐藏字段编码匹配标准字段，其次按数据标准编码和标准字段名称匹配；只有被改名、增列或删列的字段才交给模型建议。模型给出的列可以改，仍然空着的字段视为没填。</div></div>
        <div v-if="mappingModelError" class="notice warn">
          <span class="ni">!</span>
          <div>{{ mappingModelError }}<button type="button" class="btn xs" style="margin-left: 8px" :disabled="applying" @click="fillMappings">重试字段建议</button></div>
        </div>
        <div v-if="mappingDiagnostics" class="notice info">
          <span class="ni">i</span>
          <div>标准字段 {{ mappingDiagnostics.standardFieldCount }} 个，已匹配 {{ mappingDiagnostics.matchedCount }} 个，待匹配 {{ mappingDiagnostics.pendingCount }} 个；映射文档 {{ mappingDiagnostics.mappingDoc || "—" }}{{ mappingDiagnostics.mappingDocFound ? " 已加载" : " 未找到" }}。</div>
        </div>
        <div class="grid c4" style="margin-bottom: 14px">
          <div class="kpi accent"><div class="k-label">产品分组</div><div class="k-value sm">{{ mapSummary.groups }}</div><div class="k-foot">覆盖 {{ mapSummary.fields }} 个字段映射</div></div>
          <div class="kpi"><div class="k-label">高置信度建议</div><div class="k-value sm">{{ mapSummary.high }}</div><div class="k-foot">可直接采纳</div></div>
          <div class="kpi"><div class="k-label">需人工确认</div><div class="k-value sm">{{ mapSummary.review }}</div></div>
          <div class="kpi"><div class="k-label">未匹配到列</div><div class="k-value sm">{{ mapSummary.none }}</div></div>
        </div>
        <div v-for="group in mapGroups" :key="group.code" class="panel" style="margin-bottom: 12px">
          <div class="panel-head"><h3>{{ group.label }} · 字段映射确认</h3><span class="sub">{{ group.count }} 笔 · {{ group.suggestions.length }} 个标准字段</span></div>
          <div class="panel-body tight"><div class="table-wrap">
            <table class="tbl compact">
              <thead><tr><th>字段编码</th><th>标准字段</th><th>数据标准</th><th>Excel 列</th><th>判断依据</th><th>置信度</th></tr></thead>
              <tbody>
                <tr v-for="item in group.suggestions" :key="item.stdCode + item.stdField">
                  <td class="mono">{{ item.stdCode }}</td>
                  <td>{{ item.stdField }}<span v-if="item.required" class="tag danger" style="margin-left: 6px">必填</span></td>
                  <td>
                    <span v-if="item.standardCode" class="mono">{{ item.standardCode }}</span>
                    <span v-else class="dim">未绑定</span>
                    <span v-if="item.dataType" class="tag muted" style="margin-left: 4px">{{ item.dataType }}</span>
                  </td>
                  <td>
                    <span v-if="item.constant" class="tag muted">常量</span>
                    <select v-else-if="intake.headers.length" :value="item.column || ''" @change="item.column = $event.target.value || null">
                      <option value="">未匹配</option>
                      <option v-if="item.column && !intake.headers.includes(item.column)" :value="item.column">{{ item.column }}</option>
                      <option v-for="name in intake.headers" :key="name" :value="name">{{ name }}</option>
                    </select>
                    <input v-else :value="item.column || ''" @change="item.column = $event.target.value || null" />
                  </td>
                  <td>{{ item.reason }}</td>
                  <td>{{ item.column ? Math.round(item.confidence * 100) + "%" : "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div></div>
        </div>
        <div v-if="mapOk" class="notice ok"><span class="ni">✓</span><div>全部产品的字段映射均已确认，可以进入下一步执行暴露分类。</div></div>
        <div v-else class="notice warn"><span class="ni">!</span><div>确认映射后即可放行。未匹配的必填字段会带着缺失进入计量。</div></div>
        <div class="btn-group">
          <button v-if="!mapOk" type="button" class="btn primary" @click="acceptAllMappings">一键确认全部（含接受缺失）</button>
          <button v-else type="button" class="btn primary" @click="finish(4)">下一步：执行暴露分类 →</button>
          <button type="button" class="btn" @click="step = 3">← 返回导入</button>
        </div>
      </div>
    </div>

    <div v-else-if="step === 5" class="panel">
      <div class="panel-head"><h3>第五步：执行信用风险暴露分类</h3><span class="sub">按当前监管版本的 V3.5 分类规则逐笔解析暴露类别，不计算风险权重</span></div>
      <div class="panel-body">
        <div class="notice info"><span class="ni">i</span><div>对第三步导入的每一笔债项，用模板 Sheet 确定的产品族取产品注册中的候选暴露类型，再按第四步确认的标准字段和规则输入字段，执行当前监管版本的 exposure_classification 规则。结果只给出暴露类别、命中节点和条件求值过程。</div></div>
        <div v-if="classificationRule" class="notice info"><span class="ni">i</span><div>分类规则集：{{ classificationRule.name }} · {{ classificationRule.title }} · v{{ classificationRule.version }}</div></div>
        <div v-if="applying" class="loading"><span class="spin"></span>正在读取</div>
        <div v-if="stepError" class="notice danger"><span class="ni">!</span><div>{{ stepError }}</div></div>
        <button v-if="!classified" type="button" class="btn primary" :disabled="applying" @click="runClassification">开始逐笔执行分类</button>
        <template v-else>
          <div class="grid c4" style="margin: 14px 0">
            <div class="kpi accent"><div class="k-label">处理总数</div><div class="k-value">{{ pack.summary.total }}</div></div>
            <div class="kpi"><div class="k-label">分类成功</div><div class="k-value">{{ pack.summary.ok }}</div></div>
            <div class="kpi"><div class="k-label">待复核</div><div class="k-value sm">{{ pack.summary.warning }}</div></div>
            <div class="kpi"><div class="k-label">分类异常</div><div class="k-value sm">{{ pack.summary.exception }}</div></div>
          </div>
          <div class="table-wrap">
            <table class="tbl compact">
              <thead><tr><th>债项编号</th><th>客户名称</th><th>产品族</th><th>暴露类别</th><th>类别名称</th><th>命中节点</th><th>命中路径</th><th>状态</th><th>异常</th><th>过程</th></tr></thead>
              <tbody>
                <tr v-for="row in results" :key="row.loanId">
                  <td class="mono">{{ row.loanId }}</td>
                  <td>{{ row.name }}</td>
                  <td>{{ productLabel(row.product) }}</td>
                  <td><span class="tag" :class="row.exposureClass ? 'brand' : 'danger'">{{ row.exposureClass || "未分类" }}</span></td>
                  <td>{{ row.exposureSubClass || "—" }}</td>
                  <td class="mono">{{ row.matchedRuleId || "—" }}</td>
                  <td class="mono dim">{{ row.matchedRule || "—" }}</td>
                  <td><span class="tag" :class="phaseStatus(row, 'classification') === 'ok' ? 'ok' : phaseStatus(row, 'classification') === 'warning' ? 'warn' : 'danger'">{{ phaseStatus(row, "classification") === "ok" ? "正常" : phaseStatus(row, "classification") === "warning" ? "待复核" : "异常" }}</span></td>
                  <td class="dim" style="max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap" :title="phaseExceptions(row, 'classification').map((item) => item.text).join('；')">{{ phaseExceptions(row, "classification").map((item) => item.text).join("；") || "—" }}</td>
                  <td><button type="button" class="btn sm" @click="openTrace(row)">查看</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="pack.traceDir" class="notice info"><span class="ni">i</span><div>逐笔 Markdown 留痕在 output/traces/{{ pack.traceDir }}/，每笔一份，记录字段映射、原值、逐条判定和结论。</div></div>
          <div class="btn-group" style="margin-top: 12px">
            <button type="button" class="btn primary" @click="finish(5)">下一步：执行风险权重 →</button>
          </div>
        </template>
      </div>
    </div>

    <div v-else-if="step === 6" class="panel">
      <div class="panel-head"><h3>第六步：执行风险权重</h3><span class="sub">用第五步的暴露类别执行当前监管版本的 risk_weight 规则集</span></div>
      <div class="panel-body">
        <div class="notice info"><span class="ni">i</span><div>风险权重只来自 V3.5 风险权重规则集，不再从分类规则里顺带取值。分类异常或分类结果不在候选暴露类型中的债项，本步骤不计算权重。</div></div>
        <div v-if="weightRule" class="notice info"><span class="ni">i</span><div>风险权重规则集：{{ weightRule.name }} · {{ weightRule.title }} · v{{ weightRule.version }}</div></div>
        <div v-if="applying" class="loading"><span class="spin"></span>正在计算</div>
        <div v-if="stepError" class="notice danger"><span class="ni">!</span><div>{{ stepError }}</div></div>
        <button v-if="!weighted" type="button" class="btn primary" :disabled="applying" @click="runWeight">开始逐笔执行风险权重</button>
        <template v-else>
          <div class="grid c4" style="margin: 14px 0">
            <div class="kpi accent"><div class="k-label">处理总数</div><div class="k-value">{{ pack.summary.total }}</div></div>
            <div class="kpi"><div class="k-label">已确定权重</div><div class="k-value">{{ pack.weight ? pack.weight.summary.determined : 0 }}</div></div>
            <div class="kpi"><div class="k-label">人工复核</div><div class="k-value sm">{{ pack.weight ? pack.weight.summary.manual : 0 }}</div></div>
            <div class="kpi"><div class="k-label">阻断</div><div class="k-value sm">{{ pack.weight ? pack.weight.summary.blocked : 0 }}</div></div>
          </div>
          <div class="table-wrap">
            <table class="tbl compact">
              <thead><tr><th>债项编号</th><th>产品族</th><th>暴露类别</th><th>风险权重</th><th>命中节点</th><th>命中路径</th><th>状态</th><th>异常</th><th>过程</th></tr></thead>
              <tbody>
                <tr v-for="row in results" :key="row.loanId">
                  <td class="mono">{{ row.loanId }}</td>
                  <td>{{ productLabel(row.product) }}</td>
                  <td>{{ row.exposureClass || "未分类" }}</td>
                  <td class="num">{{ row.riskWeight == null ? "人工复核" : pct(row.riskWeight) }}</td>
                  <td class="mono">{{ row.weight && row.weight.ruleId ? row.weight.ruleId : "—" }}</td>
                  <td class="mono dim">{{ row.weight && row.weight.path ? row.weight.path : "—" }}</td>
                  <td><span class="tag" :class="phaseStatus(row, 'weight') === 'ok' ? 'ok' : phaseStatus(row, 'weight') === 'warning' ? 'warn' : 'danger'">{{ phaseStatus(row, "weight") === "ok" ? "正常" : phaseStatus(row, "weight") === "warning" ? "待复核" : "异常" }}</span></td>
                  <td class="dim" style="max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap" :title="phaseExceptions(row, 'weight').map((item) => item.text).join('；')">{{ phaseExceptions(row, "weight").map((item) => item.text).join("；") || "—" }}</td>
                  <td><button type="button" class="btn sm" @click="openTrace(row)">查看</button></td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="btn-group" style="margin-top: 12px">
            <button type="button" class="btn primary" @click="finish(6)">下一步：执行 EAD 计算 →</button>
          </div>
        </template>
      </div>
    </div>

    <div v-else-if="step === 7" class="panel">
      <div class="panel-head"><h3>第七步：执行 EAD 计算</h3><span class="sub">默认选中一组有 EAD 规则的产品，可以改选</span></div>
      <div class="panel-body">
        <div class="notice info"><span class="ni">i</span><div>EAD 按产品计算。表内 EAD、表外 EAD 与风险加权资产是不同阶段，不会套用其他产品的公式。</div></div>
        <div class="section-tabs" style="margin-bottom: 12px">
          <button v-for="code in productCodes" :key="code" type="button" class="section-tab" :class="{ active: eadProduct === code }" @click="eadProduct = code">{{ productLabel(code) }}</button>
        </div>
        <div v-if="!productCodes.length" class="notice warn"><span class="ni">!</span><div>这批债项没有识别出产品，没有可以计算的 EAD。</div></div>
        <div v-else-if="!eadRules.length" class="notice warn"><span class="ni">!</span><div>这个产品没有 EAD 配置。</div></div>
        <div v-else class="notice info"><span class="ni">i</span><div><span v-for="rule in eadRules" :key="rule.id">{{ rule.name }}：{{ rule.formula }}。 </span></div></div>
        <template v-if="eadProduct && eadRules.length">
          <div class="table-wrap">
            <table class="tbl compact cols-center">
              <thead><tr><th>债项编号</th><th>客户名称</th><th>表内 EAD</th><th>表外 EAD</th><th>EAD</th><th>公式</th></tr></thead>
              <tbody>
                <tr v-for="row in eadRows" :key="row.loanId">
                  <td class="mono">{{ row.loanId }}</td>
                  <td>{{ row.name }}</td>
                  <td class="num">{{ money(row.onEad) }}</td>
                  <td class="num">{{ money(row.offEad) }}</td>
                  <td class="num">{{ money(row.ead) }}</td>
                  <td>{{ row.eadFormula || "—" }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
        <div class="btn-group" style="margin-top: 12px">
          <button type="button" class="btn primary" @click="finish(7)">下一步：执行信用风险缓释 →</button>
        </div>
      </div>
    </div>

    <div v-else-if="step === 8" class="panel">
      <div class="panel-head"><h3>第八步：执行信用风险缓释</h3><span class="sub">按产品读取缓释配置。缺拆分字段时不改原债务人权重</span></div>
      <div class="panel-body">
        <div class="notice info"><span class="ni">i</span><div>缓释配置来自当前库。启用的产品会按已绑定的列读取缓释物；类型不在合格字典里不予认定。覆盖金额、未覆盖金额、保护方权重、币种和抵押品类型缺任何一项时不拆分，RWA 仍按原债务人权重计算。</div></div>
        <div class="table-wrap" style="margin-bottom: 12px">
          <table class="tbl compact">
            <thead><tr><th>产品</th><th>是否启用</th><th>合格缓释物</th></tr></thead>
            <tbody>
              <tr v-for="item in crmConfigRows" :key="item.code">
                <td>{{ productLabel(item.code) }}</td>
                <td>{{ item.needed ? "启用" : "未启用" }}</td>
                <td>{{ item.types && item.types.length ? item.types.map((type) => type.name).join("、") : "没有配置" }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="table-wrap">
          <table class="tbl compact">
            <thead><tr><th>债项编号</th><th>产品</th><th>结论</th><th>说明</th></tr></thead>
            <tbody>
              <tr v-for="row in results" :key="row.loanId">
                <td class="mono">{{ row.loanId }}</td>
                <td>{{ productLabel(row.product) }}</td>
                <td><span class="tag" :class="row.crm && row.crm.applied ? 'ok' : row.crm && row.crm.status === 'ineligible' ? 'danger' : 'muted'">{{ crmLabel(row) }}</span></td>
                <td>{{ row.crm && row.crm.note ? row.crm.note : "—" }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <button type="button" class="btn primary" style="margin-top: 12px" @click="finish(8)">下一步：计算 RWA 并查看结果 →</button>
      </div>
    </div>

    <div v-else-if="step === 9" class="panel">
      <div class="panel-head"><h3>第九步：计算 RWA 并查看结果</h3><span class="sub">未拆分时 RWA = EAD × 风险权重；风险权重来自第六步</span></div>
      <div class="panel-body">
        <div class="grid c4" style="margin-bottom: 14px">
          <div class="kpi accent"><div class="k-label">EAD 合计</div><div class="k-value">{{ shortMoney(pack.summary.ead) }}</div></div>
          <div class="kpi"><div class="k-label">信用风险 RWA</div><div class="k-value">{{ shortMoney(pack.summary.rwa) }}</div></div>
          <div class="kpi"><div class="k-label">平均权重</div><div class="k-value sm">{{ pct(pack.summary.rwaRate) }}</div></div>
          <div class="kpi"><div class="k-label">异常 / 待复核</div><div class="k-value sm">{{ pack.summary.exception }} / {{ pack.summary.warning }}</div></div>
        </div>
        <div class="table-wrap">
          <table class="tbl compact cols-center">
            <thead><tr><th>债项编号</th><th>暴露大类</th><th>风险权重</th><th>EAD</th><th>RWA</th></tr></thead>
            <tbody>
              <tr v-for="row in results" :key="row.loanId">
                <td class="mono">{{ row.loanId }}</td>
                <td>{{ row.exposureClass || "未分类" }}</td>
                <td class="num">{{ pct(row.riskWeight) }}</td>
                <td class="num">{{ money(row.ead) }}</td>
                <td class="num">{{ money(row.rwa) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div v-if="resultGap.blocked" class="notice warn">
          <span class="ni">!</span>
          <div>
            计量结果不完整：{{ resultGap.missingEad }} 笔没有 EAD，{{ resultGap.missingWeight }} 笔没有风险权重。补齐后才能写入正式批次。
          </div>
        </div>
        <div v-if="pack.workbookError" class="notice danger"><span class="ni">!</span><div>{{ pack.workbookError }}</div></div>
        <div v-else-if="uploadId && pack.workbookReady" class="notice ok"><span class="ni">✓</span><div>风险权重、EAD、RWA 和计算过程已写在上传工作簿每一行的后面。</div></div>
        <div v-if="saveError" class="notice danger"><span class="ni">!</span><div>{{ saveError }}</div></div>
        <div v-if="savedId" class="notice ok" style="margin-top: 12px"><span class="ni">✓</span><div>批次「{{ batchName }}」已写入结果明细。分类、风险权重、EAD、缓释和 RWA 都记在这个名称下。<template v-if="importBatchId"> 导入批次 <span class="mono">{{ importBatchId }}</span> 已关联。</template></div></div>
        <div v-if="savedId && taskCtx && !archiveError" class="notice ok"><span class="ni">✓</span><div>本次计算已归档到主任务「{{ taskCtx.task.name }}」的子任务「{{ taskCtx.sub.name }}」。</div></div>
        <div v-if="archiveError" class="notice danger">
          <span class="ni">!</span>
          <div>批次已写入，但归档到子任务失败：{{ archiveError }}
            <button type="button" class="btn sm" @click="retryArchive">重试归档</button>
          </div>
        </div>
        <div class="btn-group" style="margin-top: 12px">
          <a v-if="uploadId && pack.workbookReady" class="btn" :href="'/api/measure/workbook.xlsx?uploadId=' + uploadId">下载写回的工作簿</a>
          <button v-if="!savedId" type="button" class="btn primary" :disabled="saving || resultGap.blocked" @click="finish(9)">{{ saving ? "正在写入" : "写入数据库并查看结果 →" }}</button>
          <button v-if="savedId" type="button" class="btn primary" @click="router.push('/results?batch=' + savedId)">打开结果明细</button>
          <button v-if="savedId && taskCtx" type="button" class="btn" @click="router.push('/tasks/' + taskCtx.task.id)">返回任务详情</button>
        </div>
      </div>
    </div>

  </template>

  <Drawer :open="!!traceRow" wide :title="traceRow ? '债项 ' + traceRow.loanId + ' · 规则执行过程' : '规则执行过程'" @close="traceRow = null">
    <template v-if="traceRow">
      <div class="grid c2" style="margin-bottom: 12px">
        <div class="kpi"><div class="k-label">产品族</div><div class="k-value sm">{{ productLabel(traceRow.product) }}</div></div>
        <div class="kpi"><div class="k-label">暴露类别</div><div class="k-value sm">{{ traceRow.exposureClass || "未分类" }}</div></div>
        <div class="kpi"><div class="k-label">风险权重</div><div class="k-value sm">{{ traceRow.riskWeight == null ? "人工复核" : pct(traceRow.riskWeight) }}</div></div>
        <div class="kpi"><div class="k-label">状态</div><div class="k-value sm">{{ traceRow.status === "ok" ? "正常" : traceRow.status === "warning" ? "待复核" : "异常" }}</div></div>
      </div>
      <p v-if="(traceRow.exceptions || []).length" class="notice warn">
        <span class="ni">!</span><div>{{ traceRow.exceptions.map((item) => item.text).join("；") }}</div>
      </p>
      <h4>暴露分类命中</h4>
      <pre class="codeblock">{{ JSON.stringify(traceRow.classification || null, null, 2) }}</pre>
      <h4>风险权重命中</h4>
      <pre class="codeblock">{{ JSON.stringify(traceRow.weight || null, null, 2) }}</pre>
      <h4>字段值</h4>
      <pre class="codeblock">{{ JSON.stringify(traceRow.facts || {}, null, 2) }}</pre>
    </template>
  </Drawer>
</template>

window.__ModuleLoader__.load({
	id: "dsh-plugin-rwa-qa-manager",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

// src/client/index.jsx
var index_exports = {};
__export(index_exports, {
  RwaQaIcon: () => RwaQaIcon,
  RwaQaWorkbench: () => RwaQaWorkbench,
  apply: () => apply,
  inject: () => inject
});
module.exports = __toCommonJS(index_exports);
var import_react = __toESM(require("react"), 1);

// src/client/lib/labels.js
var STATUS_LABELS = {
  DRAFT: "\u8349\u7A3F",
  PROPOSED: "\u5F85\u5B8C\u5584",
  REVIEWED: "\u5F85\u786E\u8BA4",
  APPROVED: "\u5DF2\u786E\u8BA4",
  AUTOMATED: "\u5DF2\u786E\u8BA4\uFF08\u5DF2\u81EA\u52A8\u5316\uFF09",
  DEPRECATED: "\u5DF2\u505C\u7528",
  CANDIDATE: "\u5F85\u786E\u8BA4\u7248\u672C",
  APPROVED_BASELINE: "\u6B63\u5F0F\u7248\u672C",
  OPEN: "\u5F85\u5904\u7406",
  REVIEW: "\u9700\u8981\u8FDB\u4E00\u6B65\u68C0\u67E5",
  CLOSED: "\u5DF2\u5904\u7406",
  TRANSFERRED: "\u9700\u8981\u4EBA\u5DE5\u5904\u7406",
  AUTO: "AI \u6B63\u5728\u81EA\u52A8\u5904\u7406",
  COMPLETED: "AI \u5DF2\u5B8C\u6210",
  FAILED: "\u5904\u7406\u5931\u8D25",
  BLOCKED: "\u6682\u65F6\u65E0\u6CD5\u7EE7\u7EED",
  CANCELLED: "\u5DF2\u53D6\u6D88",
  PLAN_READY: "\u65B9\u6848\u5DF2\u751F\u6210",
  PLANNED: "\u8BA1\u5212\u5F85\u786E\u8BA4",
  QUEUED: "\u6392\u961F\u4E2D",
  PAUSED: "\u5DF2\u6682\u505C",
  INTERRUPTED: "\u5DF2\u4E2D\u65AD",
  EXECUTED: "\u5DF2\u6267\u884C",
  PARTIAL: "\u90E8\u5206\u901A\u8FC7",
  NOT_STARTED: "\u5C1A\u672A\u5F00\u59CB",
  RUNNING: "\u6267\u884C\u4E2D",
  READY: "\u53EF\u4EE5\u6267\u884C",
  PASS: "\u6D4B\u8BD5\u901A\u8FC7",
  FAIL: "\u6D4B\u8BD5\u672A\u901A\u8FC7",
  NOT_VERIFIED: "\u5C1A\u672A\u9A8C\u8BC1",
  NOT_RUN: "\u5C1A\u672A\u6267\u884C",
  NOT_IN_SCOPE: "\u4E0D\u5728\u672C\u6B21\u8303\u56F4",
  SKIPPED: "\u5DF2\u8DF3\u8FC7",
  XFAILED: "\u9884\u671F\u4E2D\u7684\u5931\u8D25"
};
function labelOf(value) {
  return STATUS_LABELS[value] || value || "\u2014";
}

// src/client/index.jsx
var API = "api/rwa-qa";
var PAGE_SIZE = 25;
var inject = ["slots"];
var SECTIONS = [
  ["home", "\u5DE5\u4F5C\u53F0\u9996\u9875"],
  ["start", "\u5F00\u59CB\u68C0\u67E5"],
  ["changes", "\u4FEE\u6539\u5F71\u54CD\u68C0\u67E5"],
  ["scope", "\u529F\u80FD\u4E0E\u68C0\u67E5\u8303\u56F4"],
  ["issues", "\u95EE\u9898\u8DDF\u8E2A"],
  ["reports", "\u68C0\u67E5\u62A5\u544A"],
  ["settings", "\u7CFB\u7EDF\u8BBE\u7F6E"]
];
var ASSET_TABS = [
  ["requirements", "\u9700\u6C42"],
  ["testpoints", "\u6D4B\u8BD5\u70B9"],
  ["cases", "\u6D4B\u8BD5\u6848\u4F8B"],
  ["trace", "\u5BF9\u5E94\u5173\u7CFB"],
  ["gaps", "\u5F85\u5B8C\u5584\u95EE\u9898"]
];
function normalizeTab(tab) {
  if (!tab) return "ops";
  if (tab === "overview") return "ops";
  if (tab === "governance" || tab === "m01" || tab === "tasks") return "start";
  if (tab === "proposals") return "changes";
  if (tab === "report" || tab === "executions" || tab === "quality") return "reports";
  if (tab === "assets") return "scope";
  return tab;
}
function sectionOfTab(tab) {
  if (["requirements", "testpoints", "cases", "trace", "gaps", "scope"].includes(tab)) return "scope";
  if (["governance", "m01", "tasks", "start"].includes(tab)) return "start";
  if (tab === "proposals") return "changes";
  if (["report", "reports", "executions", "quality"].includes(tab)) return "reports";
  if (tab === "issues") return "issues";
  if (tab === "settings") return "settings";
  if (tab === "overview" || tab === "ops") return "home";
  return tab;
}
var STATUS_OPTIONS = ["PROPOSED", "REVIEWED", "APPROVED", "AUTOMATED", "DEPRECATED", "BLOCKED"];
var PRIORITIES = ["P0", "P1", "P2", "P3"];
var DIMENSIONS = ["D01", "D02", "D03", "D04", "D05", "D06", "D07", "D08", "D09", "D10", "D11", "D12", "S01", "S02", "S03", "S04", "S05", "S06"];
var FIELD_LABELS = {
  objective: "\u6D4B\u8BD5\u76EE\u6807",
  riskLevel: "\u98CE\u9669\u7B49\u7EA7",
  preconditions: "\u524D\u7F6E\u6761\u4EF6",
  testData: "\u6D4B\u8BD5\u6570\u636E",
  steps: "\u6D4B\u8BD5\u6B65\u9AA4",
  expectedResults: "\u9884\u671F\u7ED3\u679C",
  assertions: "\u65AD\u8A00",
  testLayers: "\u6D4B\u8BD5\u5C42",
  evidenceRequirements: "\u8BC1\u636E\u8981\u6C42",
  businessReferences: "\u4E1A\u52A1\u4F9D\u636E",
  testpointIds: "\u6D4B\u8BD5\u70B9\u5173\u8054",
  requirementIds: "\u9700\u6C42\u5173\u8054",
  acceptanceCriteria: "\u9A8C\u6536\u6807\u51C6",
  description: "\u9700\u6C42\u63CF\u8FF0",
  scenario: "\u4E1A\u52A1\u573A\u666F",
  dimension: "\u6D4B\u8BD5\u7EF4\u5EA6",
  sourceEvidence: "\u6765\u6E90\u8BC1\u636E",
  expectedCoverage: "\u9884\u671F\u8986\u76D6"
};
function fieldLabel(name) {
  return FIELD_LABELS[name] || name;
}
function fieldList(names) {
  return (Array.isArray(names) ? names : []).map(fieldLabel).join("\u3001");
}
var M01_GROUP_HELP = {
  requirements: "\u9700\u6C42\u662F\u5426\u6709\u9A8C\u6536\u6807\u51C6\uFF0C\u5E76\u4E14\u6709\u672C\u4EBA\u786E\u8BA4\u8BB0\u5F55\u3002",
  testpoints: "\u6D4B\u8BD5\u70B9\u662F\u5426\u8865\u9F50\u6D4B\u8BD5\u76EE\u6807\u3001\u4E1A\u52A1\u573A\u666F\u3001\u7EF4\u5EA6\u3001\u98CE\u9669\u3001\u6765\u6E90\u8BC1\u636E\u3002",
  cases: "\u6848\u4F8B\u662F\u5426\u8865\u9F50\u6267\u884C\u6240\u9700\u5B57\u6BB5\uFF1A\u76EE\u6807\u3001\u524D\u7F6E\u3001\u6570\u636E\u3001\u6B65\u9AA4\u3001\u9884\u671F\u3001\u65AD\u8A00\u3001\u8BC1\u636E\u3001\u4E1A\u52A1\u4F9D\u636E\u3002",
  links: "17 \u4E2A M01 \u6848\u4F8B\u4E2D\uFF0C\u6709\u591A\u5C11\u5DF2\u7ECF\u5173\u8054\u5230\u6D4B\u8BD5\u70B9\uFF1B2/17 \u8868\u793A\u53EA\u6709 2 \u6761\u5DF2\u5173\u8054\uFF0C\u5176\u4F59 15 \u6761\u672A\u5173\u8054\u3002",
  confirmations: "\u5DF2\u6279\u51C6\u7684\u9700\u6C42/\u6D4B\u8BD5\u70B9/\u6848\u4F8B\u4E2D\uFF0C\u6709\u591A\u5C11\u6709\u672C\u4EBA\u786E\u8BA4\u8BB0\u5F55\u3002",
  gaps: "M01 \u5F53\u524D 20 \u6761\u72B6\u6001\u578B\u7F3A\u53E3\uFF1B\u4E0D\u662F\u5168\u90E8\u6CBB\u7406\u5DE5\u4F5C\u91CF\u3002",
  "new-testpoints": "v2 \u5EFA\u8BAE\u65B0\u589E\u7684 TP-19\uFF5E22 \u662F\u5426\u5DF2\u7ECF\u5165\u5E93\u3002",
  decisions: "6 \u4E2A\u4E1A\u52A1\u53E3\u5F84\u9700\u8981\u4F60\u786E\u8BA4\uFF0C\u786E\u8BA4\u540E\u624D\u80FD\u5199\u9884\u671F\u7ED3\u679C\u3002"
};
var STATUS_COLORS = {
  DRAFT: "idle",
  PROPOSED: "idle",
  UNDER_REVIEW: "warn",
  REVIEWED: "accent",
  APPROVED: "ok",
  AUTOMATED: "ok",
  AUTO: "accent",
  REVIEW: "warn",
  COMPLETED: "ok",
  CANDIDATE: "accent",
  APPROVED_BASELINE: "ok",
  OPEN: "warn",
  CLOSED: "ok",
  TRANSFERRED: "accent",
  DEPRECATED: "idle",
  REJECTED: "err",
  BLOCKED: "warn",
  PASS: "ok",
  FAIL: "err",
  NOT_VERIFIED: "warn",
  NOT_RUN: "idle",
  NOT_IN_SCOPE: "idle"
};
async function getJson(path) {
  const response = await fetch(API + path, { cache: "no-store", credentials: "same-origin" });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { error: { message: text } };
  }
  if (!response.ok || !body || body.ok !== true) {
    const message = body && body.error && body.error.message ? body.error.message : "HTTP " + response.status;
    throw new Error(message);
  }
  return body.data;
}
async function writeJson(path, method, body) {
  const response = await fetch(API + path, {
    method,
    cache: "no-store",
    credentials: "same-origin",
    headers: { "content-type": "application/json", "x-rwa-qa-write": "1" },
    body: JSON.stringify(body || {})
  });
  const text = await response.text();
  let payload = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = { error: { message: text } };
  }
  if (!response.ok || !payload || payload.ok !== true) {
    const info = payload && payload.error ? payload.error : {};
    const error = new Error(info.message || "HTTP " + response.status);
    error.code = info.code || "";
    error.details = info.details;
    error.status = response.status;
    throw error;
  }
  return payload.data;
}
function listQuery({ module: module2, q, status, priority, dimension, sort, page, limit = PAGE_SIZE }) {
  const params = new URLSearchParams();
  if (module2) params.set("module", module2);
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  if (priority) params.set("priority", priority);
  if (dimension) params.set("dimension", dimension);
  if (sort) params.set("sort", sort);
  params.set("limit", String(limit));
  params.set("offset", String((page || 0) * limit));
  return "?" + params.toString();
}
function moduleQuery(module2) {
  return module2 ? "?module=" + encodeURIComponent(module2) : "";
}
function readHash() {
  const raw = window.location.hash.replace(/^#\/?/, "");
  if (!raw.startsWith("rwa-qa")) return {};
  const index = raw.indexOf("?");
  const params = new URLSearchParams(index >= 0 ? raw.slice(index + 1) : "");
  return {
    module: params.get("module") || "",
    tab: params.get("tab") || "",
    q: params.get("q") || "",
    status: params.get("status") || "",
    priority: params.get("priority") || "",
    dimension: params.get("dimension") || "",
    sort: params.get("sort") || "",
    page: Number(params.get("page") || 0) || 0,
    id: params.get("id") || ""
  };
}
function writeHash(state) {
  const params = new URLSearchParams();
  if (state.module) params.set("module", state.module);
  if (state.tab && state.tab !== "overview") params.set("tab", state.tab);
  if (state.q) params.set("q", state.q);
  if (state.status) params.set("status", state.status);
  if (state.priority) params.set("priority", state.priority);
  if (state.dimension) params.set("dimension", state.dimension);
  if (state.sort && state.sort !== "updatedAt") params.set("sort", state.sort);
  if (state.page) params.set("page", String(state.page));
  if (state.id) params.set("id", state.id);
  const next = "#rwa-qa" + (params.toString() ? "?" + params.toString() : "");
  if (window.location.hash !== next) window.history.replaceState(null, "", next);
}
function statusTone(value) {
  return STATUS_COLORS[value] || "idle";
}
function Status({ value }) {
  return /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-status rqa-" + statusTone(value) }, labelOf(value));
}
function Empty({ children }) {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-empty" }, children || "\u6CA1\u6709\u6570\u636E");
}
function Loading() {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-empty" }, "\u6B63\u5728\u8BFB\u53D6 QA \u6570\u636E\u2026");
}
function Section({ title, children }) {
  if (!children) return null;
  return /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-section" }, /* @__PURE__ */ import_react.default.createElement("h4", null, title), children);
}
function KeyValue({ label, children }) {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv" }, /* @__PURE__ */ import_react.default.createElement("span", null, label), /* @__PURE__ */ import_react.default.createElement("div", null, children == null || children === "" ? "\u2014" : children));
}
function Chips({ values, onPick }) {
  const list = Array.isArray(values) ? values : [];
  if (!list.length) return /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u2014");
  return /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-chips" }, list.map((item) => /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-chip", key: item, onClick: () => onPick && onPick(item) }, item)));
}
function entityTypeFromId(id) {
  if (/-TC-|-\SC-/.test(id)) return "case";
  if (/-TP-/.test(id)) return "testpoint";
  if (/-BR-|-FR-|-TR-|-NFR-/.test(id)) return "requirement";
  return "";
}
function Kpi({ label, value, tone }) {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpi" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpi-value", style: tone ? { color: "var(--dsw-alias-" + tone + ")" } : void 0 }, value), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpi-label" }, label));
}
function Progress({ done, total }) {
  const pct = total ? Math.round(done / total * 100) : 0;
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-progress", title: done + "/" + total }, /* @__PURE__ */ import_react.default.createElement("div", { style: { width: pct + "%" } }), /* @__PURE__ */ import_react.default.createElement("span", null, done, "/", total));
}
function FilterBar({
  tab,
  q,
  setQ,
  status,
  setStatus,
  priority,
  setPriority,
  dimension,
  setDimension,
  sort,
  setSort,
  total,
  page,
  setPage
}) {
  const showStatus = ["requirements", "testpoints", "cases"].includes(tab);
  const showPriority = ["requirements", "testpoints", "cases"].includes(tab);
  const showDimension = tab === "testpoints";
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, /* @__PURE__ */ import_react.default.createElement(
    "input",
    {
      className: "rqa-input",
      value: q,
      onChange: (event) => {
        setQ(event.target.value);
        setPage(0);
      },
      placeholder: "\u641C\u7D22 ID / \u6807\u9898 / \u76EE\u6807"
    }
  ), showStatus ? /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: status, onChange: (event) => {
    setStatus(event.target.value);
    setPage(0);
  } }, /* @__PURE__ */ import_react.default.createElement("option", { value: "" }, "\u5168\u90E8\u72B6\u6001"), STATUS_OPTIONS.map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item, value: item }, item))) : null, showPriority ? /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: priority, onChange: (event) => {
    setPriority(event.target.value);
    setPage(0);
  } }, /* @__PURE__ */ import_react.default.createElement("option", { value: "" }, "\u5168\u90E8\u4F18\u5148\u7EA7"), PRIORITIES.map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item, value: item }, item))) : null, showDimension ? /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: dimension, onChange: (event) => {
    setDimension(event.target.value);
    setPage(0);
  } }, /* @__PURE__ */ import_react.default.createElement("option", { value: "" }, "\u5168\u90E8\u7EF4\u5EA6"), DIMENSIONS.map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item, value: item }, item))) : null, /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: sort, onChange: (event) => {
    setSort(event.target.value);
    setPage(0);
  } }, /* @__PURE__ */ import_react.default.createElement("option", { value: "updatedAt" }, "\u6309\u66F4\u65B0\u65F6\u95F4"), /* @__PURE__ */ import_react.default.createElement("option", { value: "priority" }, "\u6309\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("option", { value: "id" }, "\u6309 ID")), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, total, " \u6761"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-spacer" }), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: page <= 0, onClick: () => setPage(Math.max(0, page - 1)) }, "\u4E0A\u4E00\u9875"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u7B2C ", page + 1, " \u9875"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: (page + 1) * PAGE_SIZE >= total, onClick: () => setPage(page + 1) }, "\u4E0B\u4E00\u9875"));
}
function linesFrom(value) {
  return Array.isArray(value) ? value.join("\n") : "";
}
function csvFrom(value) {
  return Array.isArray(value) ? value.join(", ") : "";
}
function parseLines(value) {
  return String(value || "").split("\n").map((item) => item.trim()).filter(Boolean);
}
function parseCsv(value) {
  return String(value || "").split(/[,\s]+/).map((item) => item.trim()).filter(Boolean);
}
function parseJsonArray(value, label) {
  try {
    const parsed = JSON.parse(String(value || "[]"));
    if (!Array.isArray(parsed)) throw new Error("not array");
    return parsed;
  } catch {
    throw new Error(label + " \u5FC5\u987B\u662F JSON \u6570\u7EC4");
  }
}
function valueText(value) {
  if (value == null) return "\u2014";
  const textValue = typeof value === "string" ? value : JSON.stringify(value);
  return textValue.length > 120 ? textValue.slice(0, 117) + "\u2026" : textValue;
}
function EditDrawer({ detail, onClose, onSaved }) {
  const item = detail.entity || {};
  const [form, setForm] = (0, import_react.useState)({
    title: item.title || "",
    priority: item.priority || "P1",
    riskLevel: item.riskLevel || "",
    type: item.type || "BR",
    description: item.description || "",
    businessReason: item.businessReason || "",
    acceptanceCriteria: linesFrom(item.acceptanceCriteria),
    objective: item.objective || "",
    scenario: item.scenario || "",
    dimension: item.dimension || "",
    sourceEvidence: linesFrom(item.sourceEvidence),
    expectedCoverage: item.expectedCoverage || "",
    preconditions: linesFrom(item.preconditions),
    testData: JSON.stringify(Array.isArray(item.testData) ? item.testData : [], null, 2),
    steps: JSON.stringify(Array.isArray(item.steps) ? item.steps : [], null, 2),
    expectedResults: linesFrom(item.expectedResults),
    assertions: JSON.stringify(Array.isArray(item.assertions) ? item.assertions : [], null, 2),
    testLayers: csvFrom(item.testLayers),
    evidenceRequirements: linesFrom(item.evidenceRequirements),
    businessReferences: linesFrom(item.businessReferences),
    testpointIds: csvFrom(item.testpointIds),
    requirementIds: csvFrom(item.requirementIds)
  });
  const [error, setError] = (0, import_react.useState)("");
  const [saving, setSaving] = (0, import_react.useState)(false);
  const set = (key, value) => setForm((current) => ({ ...current, [key]: value }));
  const save = async () => {
    setError("");
    if (!form.title.trim()) {
      setError("\u6807\u9898\u4E0D\u80FD\u4E3A\u7A7A");
      return;
    }
    setSaving(true);
    try {
      const patch = { title: form.title.trim(), priority: form.priority };
      if (detail.type !== "requirement" && form.riskLevel) patch.riskLevel = form.riskLevel;
      if (detail.type === "requirement") {
        patch.type = form.type;
        patch.description = form.description;
        patch.businessReason = form.businessReason;
        patch.acceptanceCriteria = parseLines(form.acceptanceCriteria);
      }
      if (detail.type === "testpoint") {
        patch.objective = form.objective;
        patch.scenario = form.scenario;
        if (form.dimension) patch.dimension = form.dimension;
        patch.sourceEvidence = parseLines(form.sourceEvidence);
        patch.expectedCoverage = form.expectedCoverage;
        if (form.requirementIds.trim()) patch.requirementIds = parseCsv(form.requirementIds);
      }
      if (detail.type === "case") {
        patch.objective = form.objective;
        patch.preconditions = parseLines(form.preconditions);
        patch.testData = parseJsonArray(form.testData, "\u6D4B\u8BD5\u6570\u636E");
        patch.steps = parseJsonArray(form.steps, "\u6D4B\u8BD5\u6B65\u9AA4");
        patch.expectedResults = parseLines(form.expectedResults);
        patch.assertions = parseJsonArray(form.assertions, "\u65AD\u8A00");
        patch.testLayers = parseCsv(form.testLayers);
        patch.evidenceRequirements = parseLines(form.evidenceRequirements);
        patch.businessReferences = parseLines(form.businessReferences);
        if (form.requirementIds.trim()) patch.requirementIds = parseCsv(form.requirementIds);
        if (form.testpointIds.trim()) patch.testpointIds = parseCsv(form.testpointIds);
      }
      const collection = detail.type === "case" ? "cases" : detail.type === "testpoint" ? "testpoints" : "requirements";
      const data = await writeJson("/" + collection + "/" + item.id, "PATCH", {
        patch,
        expectedVersion: item.version || 1,
        note: "workbench edit"
      });
      onSaved(data, detail.type);
    } catch (err) {
      setError(err.code === "QA_VERSION_CONFLICT" ? "\u5185\u5BB9\u5DF2\u88AB\u5176\u4ED6\u64CD\u4F5C\u66F4\u65B0\uFF0C\u8BF7\u5173\u95ED\u540E\u5237\u65B0\u518D\u6539\uFF08\u4E0D\u4F1A\u8986\u76D6\u522B\u4EBA\u7684\u7248\u672C\uFF09" : err.message);
    } finally {
      setSaving(false);
    }
  };
  const field = (label, key, type = "text", options = null) => /* @__PURE__ */ import_react.default.createElement("label", { className: "rqa-field", key }, /* @__PURE__ */ import_react.default.createElement("span", null, label), type === "textarea" ? /* @__PURE__ */ import_react.default.createElement("textarea", { className: "rqa-textarea", value: form[key], onChange: (event) => set(key, event.target.value), rows: 3 }) : type === "select" ? /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: form[key], onChange: (event) => set(key, event.target.value) }, options.map((option) => /* @__PURE__ */ import_react.default.createElement("option", { key: option.value, value: option.value }, option.label))) : /* @__PURE__ */ import_react.default.createElement("input", { className: "rqa-input", value: form[key], onChange: (event) => set(key, event.target.value) }));
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-drawer-mask", onClick: onClose }, /* @__PURE__ */ import_react.default.createElement("aside", { className: "rqa-drawer", onClick: (event) => event.stopPropagation() }, /* @__PURE__ */ import_react.default.createElement("header", { className: "rqa-drawer-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-mono rqa-muted" }, "\u7F16\u8F91 \xB7 ", detail.type), /* @__PURE__ */ import_react.default.createElement("h3", null, item.id)), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onClose }, "\u53D6\u6D88")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-drawer-body" }, error ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-error" }, error) : null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-form" }, field("\u6807\u9898", "title"), field("\u4F18\u5148\u7EA7", "priority", "select", PRIORITIES.map((value) => ({ value, label: value }))), detail.type !== "requirement" ? field("\u98CE\u9669\u7B49\u7EA7", "riskLevel", "select", [{ value: "", label: "\u672A\u8BBE\u7F6E" }, ...["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((value) => ({ value, label: value }))]) : null, detail.type === "requirement" ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, field("\u9700\u6C42\u7C7B\u578B", "type", "select", ["BR", "FR", "TR", "NFR"].map((value) => ({ value, label: value }))), field("\u9700\u6C42\u63CF\u8FF0", "description", "textarea"), field("\u4E1A\u52A1\u539F\u56E0", "businessReason", "textarea"), field("\u9A8C\u6536\u6807\u51C6\uFF08\u4E00\u884C\u4E00\u6761\uFF09", "acceptanceCriteria", "textarea")) : null, detail.type === "testpoint" ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, field("\u6D4B\u8BD5\u76EE\u6807", "objective", "textarea"), field("\u4E1A\u52A1\u573A\u666F", "scenario", "textarea"), field("\u6D4B\u8BD5\u7EF4\u5EA6", "dimension", "select", [{ value: "", label: "\u672A\u8BBE\u7F6E" }, ...DIMENSIONS.map((value) => ({ value, label: value }))]), field("\u6765\u6E90\u8BC1\u636E\uFF08\u4E00\u884C\u4E00\u6761\uFF09", "sourceEvidence", "textarea"), field("\u9884\u671F\u8986\u76D6", "expectedCoverage", "textarea"), field("\u5173\u8054\u9700\u6C42\uFF08\u9017\u53F7\u5206\u9694\uFF09", "requirementIds")) : null, detail.type === "case" ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, field("\u6D4B\u8BD5\u76EE\u6807", "objective", "textarea"), field("\u524D\u7F6E\u6761\u4EF6\uFF08\u4E00\u884C\u4E00\u6761\uFF09", "preconditions", "textarea"), field("\u6D4B\u8BD5\u6570\u636E\uFF08JSON \u6570\u7EC4\uFF09", "testData", "textarea"), field("\u6D4B\u8BD5\u6B65\u9AA4\uFF08JSON \u6570\u7EC4\uFF09", "steps", "textarea"), field("\u9884\u671F\u7ED3\u679C\uFF08\u4E00\u884C\u4E00\u6761\uFF09", "expectedResults", "textarea"), field("\u65AD\u8A00\uFF08JSON \u6570\u7EC4\uFF09", "assertions", "textarea"), field("\u6D4B\u8BD5\u5C42\uFF08\u9017\u53F7\u5206\u9694\uFF0C\u5982 UI, API\uFF09", "testLayers"), field("\u8BC1\u636E\u8981\u6C42\uFF08\u4E00\u884C\u4E00\u6761\uFF09", "evidenceRequirements", "textarea"), field("\u4E1A\u52A1\u4F9D\u636E\uFF08\u4E00\u884C\u4E00\u6761\uFF09", "businessReferences", "textarea"), field("\u5173\u8054\u9700\u6C42\uFF08\u9017\u53F7\u5206\u9694\uFF09", "requirementIds"), field("\u5173\u8054\u6D4B\u8BD5\u70B9\uFF08\u9017\u53F7\u5206\u9694\uFF09", "testpointIds")) : null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-form-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: save, disabled: saving }, saving ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58\uFF08\u4E0D\u6279\u51C6\uFF09"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u4FDD\u5B58\u53EA\u4EA7\u751F\u65B0\u7248\u672C/REVIEWED\uFF08\u5982\u539F\u4E3A APPROVED\uFF09\uFF0C\u4E0D\u4F1A\u5199 APPROVED\u3002"))))));
}
function ProposalsView({ proposals, onApply, onReject, onOpen, busy }) {
  if (!proposals || !proposals.length) {
    return /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u5F53\u524D\u6CA1\u6709\u5F85\u5904\u7406\u5EFA\u8BAE\u3002\u53EF\u5728\u5BF9\u8BDD\u4E2D\u8BA9 Harness \u751F\u6210\u4FEE\u6539\u5EFA\u8BAE\uFF0C\u518D\u56DE\u5230\u8FD9\u91CC\u9010\u6761\u5E94\u7528\u6216\u62D2\u7EDD\u3002");
  }
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u5EFA\u8BAE\u7531 Harness \u6216\u4EBA\u5DE5\u751F\u6210\uFF1B\u5E94\u7528\u540E\u53EA\u5199\u5165 REVIEWED\uFF0C\u4E0D\u4F1A\u81EA\u52A8 APPROVED\u3002\u9010\u6761\u68C0\u67E5 Diff \u518D\u5904\u7406\u3002"), proposals.map((proposal) => /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card rqa-proposal", key: proposal.proposalId }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("h3", null, proposal.targetType, " \xB7 ", proposal.targetId), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, proposal.rationale || "\u65E0\u8BF4\u660E", " \xB7 \u7F6E\u4FE1\u5EA6 ", proposal.confidence)), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-status rqa-warn" }, proposal.status)), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u5B57\u6BB5"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4FEE\u6539\u524D"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4FEE\u6539\u540E"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (proposal.diff || []).map((row) => /* @__PURE__ */ import_react.default.createElement("tr", { key: row.field }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, row.field), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, valueText(row.before)), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, valueText(row.after)))))), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-form-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onApply(proposal) }, "\u5E94\u7528\u5EFA\u8BAE"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onReject(proposal) }, "\u62D2\u7EDD"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link", onClick: () => onOpen(proposal.targetType, proposal.targetId) }, "\u6253\u5F00\u76EE\u6807")))));
}
function ConfirmDialog({ confirmation, note, setNote, onClose, onConfirm, busy }) {
  if (!confirmation) return null;
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-drawer-mask", onClick: onClose }, /* @__PURE__ */ import_react.default.createElement("aside", { className: "rqa-drawer rqa-confirm", onClick: (event) => event.stopPropagation() }, /* @__PURE__ */ import_react.default.createElement("header", { className: "rqa-drawer-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-mono rqa-muted" }, "\u672C\u4EBA\u786E\u8BA4 \xB7 ", confirmation.targetType), /* @__PURE__ */ import_react.default.createElement("h3", null, confirmation.targetId)), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onClose }, "\u53D6\u6D88")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-drawer-body" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, confirmation.targetType === "baseline" ? "\u786E\u8BA4\u540E\u751F\u6210\u4E0D\u53EF\u53D8\u7684 Approved Baseline\uFF0C\u5E76\u8BB0\u5F55\u57FA\u7EBF\u5BA1\u6279\u4E0E\u5BA1\u8BA1\uFF1B\u4EE4\u724C\u4E00\u6B21\u6709\u6548\uFF0CAgent \u4E0D\u80FD\u4EE3\u66FF\u3002" : "\u786E\u8BA4\u540E\u5199\u5165 APPROVED\uFF0C\u5E76\u8BB0\u5F55\u786E\u8BA4\u8D26\u672C\uFF1B\u786E\u8BA4\u4EE4\u724C\u4E00\u6B21\u6709\u6548\uFF0CAgent \u4E0D\u80FD\u4EE3\u66FF\u3002"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv-grid" }, /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u5F53\u524D\u7248\u672C" }, confirmation.version), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u5185\u5BB9\u54C8\u5E0C" }, /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-mono" }, String(confirmation.hash || "").slice(0, 16), "\u2026")), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u6709\u6548\u671F\u81F3" }, confirmation.expiresAt)), /* @__PURE__ */ import_react.default.createElement("label", { className: "rqa-field" }, /* @__PURE__ */ import_react.default.createElement("span", null, "\u786E\u8BA4\u5907\u6CE8\uFF08\u53EF\u9009\uFF09"), /* @__PURE__ */ import_react.default.createElement("textarea", { className: "rqa-textarea", value: note, onChange: (event) => setNote(event.target.value), rows: 3 })), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-form-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onConfirm, disabled: busy }, busy ? "\u786E\u8BA4\u4E2D\u2026" : "\u786E\u8BA4\u5199\u5165 APPROVED"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u53EA\u6709\u4F60\u672C\u4EBA\u70B9\u51FB\u540E\u624D\u4F1A\u5199\u5165\uFF1B\u4E0D\u4F1A\u81EA\u52A8\u6279\u51C6\u3002")))));
}
function Detail({ detail, tasks, onClose, onPick, onEdit, onReview, onConfirm, busy }) {
  if (!detail) return null;
  const item = detail.entity || {};
  const linked = detail.linked || {};
  const steps = Array.isArray(item.steps) ? item.steps : [];
  const assertions = Array.isArray(item.assertions) ? item.assertions : [];
  const relatedTasks = (tasks || []).filter((task) => task.targetId === item.id);
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-drawer-mask", onClick: onClose }, /* @__PURE__ */ import_react.default.createElement("aside", { className: "rqa-drawer", onClick: (event) => event.stopPropagation() }, /* @__PURE__ */ import_react.default.createElement("header", { className: "rqa-drawer-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-mono rqa-muted" }, detail.type, " \xB7 ", item.module || "\u2014"), /* @__PURE__ */ import_react.default.createElement("h3", null, item.id, " \xB7 ", item.title || "\u672A\u547D\u540D")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-actions" }, onEdit ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onEdit, disabled: busy }, "\u7F16\u8F91") : null, onReview ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onReview, disabled: busy }, "\u63D0\u4EA4\u590D\u6838") : null, onConfirm ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onConfirm, disabled: busy }, "\u672C\u4EBA\u786E\u8BA4") : null, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onClose }, "\u5173\u95ED"))), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-drawer-body" }, /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6CBB\u7406\u72B6\u6001" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted", style: { marginBottom: 6 } }, "\u7F3A\u5931\u5B57\u6BB5\uFF1D\u6267\u884C\u6D4B\u8BD5\u8FD8\u7F3A\u7684\u4FE1\u606F\uFF1B\u672A\u786E\u8BA4\uFF1D\u6CA1\u6709\u672C\u4EBA\u786E\u8BA4\u8BB0\u5F55\uFF0C\u4E0D\u4EE3\u8868\u8FD9\u6761\u8D44\u4EA7\u4E0D\u80FD\u67E5\u770B\u3002"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv-grid" }, /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u5B57\u6BB5\u5B8C\u6574\u5EA6" }, (detail.missingFields || []).length ? /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u7F3A\uFF1A", fieldList(detail.missingFields)) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-good" }, "\u5B8C\u6574")), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u672C\u4EBA\u786E\u8BA4" }, detail.confirmed ? /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-good" }, "\u5DF2\u786E\u8BA4") : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u786E\u8BA4\uFF080.6.0 \u9700\u8981\u672C\u4EBA\u9010\u6761\u786E\u8BA4\uFF09")), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u5173\u8054\u4EFB\u52A1" }, relatedTasks.length, " \u6761")), relatedTasks.length ? /* @__PURE__ */ import_react.default.createElement("ul", { className: "rqa-list" }, relatedTasks.map((task) => /* @__PURE__ */ import_react.default.createElement("li", { key: task.taskId }, /* @__PURE__ */ import_react.default.createElement("b", null, task.priority), " ", task.label, " \xB7 ", task.action))) : null), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u57FA\u672C\u4FE1\u606F" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv-grid" }, /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u72B6\u6001" }, /* @__PURE__ */ import_react.default.createElement(Status, { value: item.status })), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u4F18\u5148\u7EA7" }, item.priority || "\u2014"), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u98CE\u9669" }, item.riskLevel || "\u2014"), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u7248\u672C" }, item.version || item.caseVersion || "\u2014"), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u66F4\u65B0\u65F6\u95F4" }, item.updatedAt || item.createdAt || "\u2014"), detail.type === "testpoint" ? /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u7EF4\u5EA6" }, item.dimension || "\u2014") : null, detail.type === "requirement" ? /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u7C7B\u578B" }, item.type || "\u2014") : null)), detail.type === "requirement" ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u9700\u6C42\u63CF\u8FF0" }, item.description || "\u2014"), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u4E1A\u52A1\u539F\u56E0" }, item.businessReason || "\u2014"), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u9A8C\u6536\u6807\u51C6" }, Array.isArray(item.acceptanceCriteria) && item.acceptanceCriteria.length ? /* @__PURE__ */ import_react.default.createElement("ul", null, item.acceptanceCriteria.map((line, index) => /* @__PURE__ */ import_react.default.createElement("li", { key: index }, line))) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u586B\u5199")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u5173\u8054\u6D4B\u8BD5\u70B9" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: (linked.testpoints || []).map((entry) => entry.id), onPick: (id) => onPick("testpoint", id) })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u5173\u8054\u6848\u4F8B" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: (linked.cases || []).map((entry) => entry.id), onPick: (id) => onPick("case", id) }))) : null, detail.type === "testpoint" ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6D4B\u8BD5\u76EE\u6807" }, item.objective || "\u2014"), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u4E1A\u52A1\u573A\u666F" }, item.scenario || "\u2014"), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u9884\u671F\u8986\u76D6" }, item.expectedCoverage || "\u2014"), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6765\u6E90\u8BC1\u636E" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: item.sourceEvidence })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u5173\u8054\u9700\u6C42" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: (linked.requirements || []).map((entry) => entry.id), onPick: (id) => onPick("requirement", id) })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u5173\u8054\u6848\u4F8B" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: (linked.cases || []).map((entry) => entry.id), onPick: (id) => onPick("case", id) }))) : null, detail.type === "case" ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6D4B\u8BD5\u76EE\u6807" }, item.objective || "\u2014"), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u524D\u7F6E\u6761\u4EF6" }, Array.isArray(item.preconditions) && item.preconditions.length ? /* @__PURE__ */ import_react.default.createElement("ul", null, item.preconditions.map((line, index) => /* @__PURE__ */ import_react.default.createElement("li", { key: index }, line))) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u586B\u5199")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6D4B\u8BD5\u6570\u636E" }, Array.isArray(item.testData) && item.testData.length ? /* @__PURE__ */ import_react.default.createElement("pre", { className: "rqa-pre" }, JSON.stringify(item.testData, null, 2)) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u586B\u5199")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6B65\u9AA4" }, steps.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table rqa-inner-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "#"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u64CD\u4F5C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u9884\u671F"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, steps.map((step, index) => /* @__PURE__ */ import_react.default.createElement("tr", { key: index }, /* @__PURE__ */ import_react.default.createElement("td", null, step.n || index + 1), /* @__PURE__ */ import_react.default.createElement("td", null, step.action || step.operation || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, step.expected || "\u2014"))))) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u586B\u5199")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u9884\u671F\u7ED3\u679C" }, Array.isArray(item.expectedResults) && item.expectedResults.length ? /* @__PURE__ */ import_react.default.createElement("ul", null, item.expectedResults.map((line, index) => /* @__PURE__ */ import_react.default.createElement("li", { key: index }, line))) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u586B\u5199")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u65AD\u8A00" }, assertions.length ? /* @__PURE__ */ import_react.default.createElement("pre", { className: "rqa-pre" }, JSON.stringify(assertions, null, 2)) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u586B\u5199")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u8BC1\u636E\u8981\u6C42" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: item.evidenceRequirements })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u6D4B\u8BD5\u5C42" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: item.testLayers })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u81EA\u52A8\u5316" }, /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u811A\u672C" }, item.automation || "\u672A\u767B\u8BB0"), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u811A\u672C\u72B6\u6001" }, item.automationScriptStatus || "\u2014"), /* @__PURE__ */ import_react.default.createElement(KeyValue, { label: "\u9009\u62E9\u5668" }, item.automationSelector ? JSON.stringify(item.automationSelector) : "\u2014")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u672C\u4EBA\u786E\u8BA4" }, item.approval ? /* @__PURE__ */ import_react.default.createElement("pre", { className: "rqa-pre" }, JSON.stringify(item.approval, null, 2)) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u672A\u786E\u8BA4")), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u5173\u8054\u9700\u6C42" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: (linked.requirements || []).map((entry) => entry.id), onPick: (id) => onPick("requirement", id) })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u5173\u8054\u6D4B\u8BD5\u70B9" }, /* @__PURE__ */ import_react.default.createElement(Chips, { values: (linked.testpoints || []).map((entry) => entry.id), onPick: (id) => onPick("testpoint", id) })), /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u7248\u672C\u5386\u53F2" }, (detail.versions || []).length ? /* @__PURE__ */ import_react.default.createElement("ul", null, detail.versions.map((entry, index) => /* @__PURE__ */ import_react.default.createElement("li", { key: index }, "v", entry.version || "\u2014", " \xB7 ", entry.at || "", " \xB7 ", entry.status || "", " ", entry.note || ""))) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u65E0"))) : null, /* @__PURE__ */ import_react.default.createElement(Section, { title: "\u786E\u8BA4\u8BB0\u5F55" }, (detail.approvals || []).length ? /* @__PURE__ */ import_react.default.createElement("ul", null, detail.approvals.map((entry) => /* @__PURE__ */ import_react.default.createElement("li", { key: entry.id }, entry.approvedBy, " \xB7 ", entry.at, " \xB7 ", entry.action, " ", entry.note || ""))) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u65E0")))));
}
function ScheduleCard({ schedules }) {
  const modules = schedules && schedules.modules || [];
  const runtime = schedules && schedules.runtime || null;
  const label = !schedules ? "\u672A\u52A0\u8F7D" : schedules.enabled ? "\u5DF2\u542F\u7528" : "\u672A\u542F\u7528";
  const interval = schedules ? schedules.intervalMs >= 36e5 ? Math.round(schedules.intervalMs / 36e5) + " \u5C0F\u65F6" : Math.round(schedules.intervalMs / 6e4) + " \u5206\u949F" : "";
  return /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u5B9A\u65F6\u626B\u63CF"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, label, interval ? " \xB7 \u6BCF " + interval : "")), modules.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6A21\u5757"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4E0A\u6B21\u626B\u63CF"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4E0B\u6B21\u8BA1\u5212"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, modules.map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.module }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.module), /* @__PURE__ */ import_react.default.createElement("td", null, item.due ? /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u5F85\u6267\u884C") : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-good" }, "\u5DF2\u6267\u884C")), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.lastRunAt || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.nextRunAt || "\u2014"))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u6CA1\u6709\u914D\u7F6E\u5B9A\u65F6\u626B\u63CF\u6A21\u5757\u3002"), runtime && runtime.lastError ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u6700\u8FD1\u9519\u8BEF\uFF1A", runtime.lastError) : null, runtime && runtime.lastTickAt ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u8C03\u5EA6\u5668\u6700\u8FD1\u68C0\u67E5\uFF1A", runtime.lastTickAt) : null);
}
function BatchPanel({ module: module2, batch, batches, onCreate, onConfirm, onAction, onSelectBatch, busy }) {
  const [mode, setMode] = (0, import_react.useState)("FORMAL_BATCH");
  const [prompt, setPrompt] = (0, import_react.useState)("");
  const active = batch && ["PLANNED", "QUEUED", "RUNNING", "PAUSED", "INTERRUPTED"].includes(batch.status);
  const isDaily = batch && batch.mode === "DAILY_BATCH";
  const running = (batch?.items || []).find((item) => item.status === "RUNNING");
  return /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u81EA\u4E3B\u6D4B\u8BD5\u6279\u6B21"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, module2 || "M01", " \xB7 \u4E32\u884C\u6267\u884C \xB7 \u4E00\u6B21\u786E\u8BA4")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: mode, onChange: (event) => setMode(event.target.value), disabled: busy || active }, /* @__PURE__ */ import_react.default.createElement("option", { value: "FORMAL_BATCH" }, "\u6B63\u5F0F\u6279\u6B21\uFF08\u53EA\u6267\u884C\u6B63\u5F0F\u7248\u672C\uFF09"), /* @__PURE__ */ import_react.default.createElement("option", { value: "DAILY_BATCH" }, "\u65E5\u5E38\u68C0\u67E5\uFF08\u975E\u6B63\u5F0F\u7ED3\u8BBA\uFF09")), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || active, onClick: () => onCreate(mode, prompt) }, "\u751F\u6210\u6D4B\u8BD5\u8BA1\u5212"), (batches || []).length ? /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: batch?.requestId || "", onChange: (event) => onSelectBatch(event.target.value) }, (batches || []).map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item.requestId, value: item.requestId }, item.mode === "FORMAL_BATCH" ? "\u6B63\u5F0F" : "\u65E5\u5E38", " \xB7 ", labelOf(item.status), " \xB7 ", item.requestId))) : null, /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "AI \u9009\u62E9\u6848\u4F8B\uFF1B\u6392\u9664\u9879\u5FC5\u987B\u8BF4\u660E\u539F\u56E0\u3002")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, /* @__PURE__ */ import_react.default.createElement("input", { className: "rqa-input", value: prompt, onChange: (event) => setPrompt(event.target.value), placeholder: "\u7528\u4E00\u53E5\u8BDD\u63CF\u8FF0\u6D4B\u8BD5\u76EE\u6807\uFF08\u53EF\u9009\uFF09", disabled: busy || active }), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u793A\u4F8B\uFF1A\u5168\u9762\u6D4B\u8BD5 M01 \u76D1\u7BA1\u89C4\u5219\u914D\u7F6E\u6A21\u5757")), batch ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-batch" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-batch-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("b", { className: "rqa-mono" }, batch.requestId), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-status " + (isDaily ? "rqa-warn" : "rqa-ok") }, isDaily ? "\u65E5\u5E38\u68C0\u67E5 \xB7 \u975E\u6B63\u5F0F" : "\u6B63\u5F0F\u6279\u6B21"), /* @__PURE__ */ import_react.default.createElement(Status, { value: batch.status })), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, batch.plan?.counts?.selected || 0, " \u9009\u4E2D / ", batch.plan?.counts?.excluded || 0, " \u6392\u9664")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-progress" }, /* @__PURE__ */ import_react.default.createElement("div", { style: { width: (batch.progress?.percent || 0) + "%" } }), /* @__PURE__ */ import_react.default.createElement("span", null, batch.progress?.percent || 0, "%")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u5B8C\u6210 ", batch.progress?.done || 0, "/", batch.progress?.total || 0, " \xB7 \u901A\u8FC7 ", batch.progress?.passed || 0, " \xB7 \u672A\u901A\u8FC7 ", batch.progress?.failed || 0, " \xB7 \u6682\u65F6\u65E0\u6CD5\u6267\u884C ", batch.progress?.blocked || 0), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u6848\u4F8B\u603B\u6570 ", batch.plan?.counts?.total || 0, " \xB7 \u5DF2\u786E\u8BA4 ", batch.plan?.counts?.confirmed || 0, " \xB7 \u81EA\u52A8\u5316 ", batch.plan?.counts?.automated || 0, " \xB7 \u6B63\u5F0F\u7248\u672C\u8986\u76D6 ", batch.plan?.counts?.formalCoverage || 0), batch.ai ? /* @__PURE__ */ import_react.default.createElement("details", { className: "rqa-batch-details", open: true }, /* @__PURE__ */ import_react.default.createElement("summary", null, "AI \u6D4B\u8BD5\u4EFB\u52A1\u8BF4\u660E\uFF08", batch.ai.status === "READY" ? "DSH AI \u5DF2\u751F\u6210" : "\u786E\u5B9A\u6027\u515C\u5E95", "\uFF09"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, batch.ai.summary), batch.ai.error ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "AI \u72B6\u6001\uFF1A", batch.ai.error) : null) : null, running ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u6B63\u5728\u6267\u884C\uFF1A", running.caseId, " \xB7 ", running.title) : null, batch.status === "PLANNED" ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || !batch.items.length, onClick: onConfirm }, "\u786E\u8BA4\u5E76\u5F00\u59CB"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onAction("cancel") }, "\u53D6\u6D88")) : null, ["QUEUED", "RUNNING"].includes(batch.status) ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onAction("pause") }, "\u6682\u505C"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onAction("cancel") }, "\u53D6\u6D88")) : null, ["PAUSED", "INTERRUPTED"].includes(batch.status) ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onAction("resume") }, "\u7EE7\u7EED"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onAction("cancel") }, "\u53D6\u6D88")) : null, ["FAIL", "PARTIAL", "BLOCKED"].includes(batch.status) ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onAction("retry-failed") }, "\u91CD\u8BD5\u5931\u8D25\u9879") : null, /* @__PURE__ */ import_react.default.createElement("details", { className: "rqa-batch-details", open: true }, /* @__PURE__ */ import_react.default.createElement("summary", null, "\u6D4B\u8BD5\u8BA1\u5212\uFF08\u9009\u4E2D ", batch.plan?.selected?.length || 0, " / \u6392\u9664 ", batch.plan?.excluded?.length || 0, "\uFF09"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u6B63\u5F0F\u7248\u672C\uFF1A", batch.plan?.baselineId || "\u65E0", " \xB7 \u6A21\u5F0F\uFF1A", isDaily ? "\u65E5\u5E38\u68C0\u67E5\uFF08\u975E\u6B63\u5F0F\uFF09" : "\u6B63\u5F0F\u6279\u6B21"), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u9009\u4E2D\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6807\u9898"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u98CE\u9669"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6B63\u5F0F"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (batch.plan?.selected || []).map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.caseId }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.caseId), /* @__PURE__ */ import_react.default.createElement("td", null, item.title), /* @__PURE__ */ import_react.default.createElement("td", null, item.riskLevel || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, item.formal ? "\u6B63\u5F0F" : "\u65E5\u5E38"))))), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6392\u9664\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6807\u9898"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u539F\u56E0"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (batch.plan?.excluded || []).map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.caseId }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.caseId), /* @__PURE__ */ import_react.default.createElement("td", null, item.title), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.reason)))))), /* @__PURE__ */ import_react.default.createElement("details", { className: "rqa-batch-details", open: true }, /* @__PURE__ */ import_react.default.createElement("summary", null, "\u6267\u884C\u7ED3\u679C\uFF08", batch.items?.length || 0, " \u4E2A\u6848\u4F8B\uFF09"), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6B63\u5F0F"), /* @__PURE__ */ import_react.default.createElement("th", null, "runId"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u8BC1\u636E"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u8BF4\u660E"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (batch.items || []).map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.caseId }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.caseId), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: item.status })), /* @__PURE__ */ import_react.default.createElement("td", null, item.formal ? "\u6B63\u5F0F" : "\u65E5\u5E38"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.runId || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono rqa-muted" }, item.evidence || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.note || "\u2014")))))), /* @__PURE__ */ import_react.default.createElement("details", { className: "rqa-batch-details" }, /* @__PURE__ */ import_react.default.createElement("summary", null, "\u6279\u6B21\u62A5\u544A"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u62A5\u544A\u53E3\u5F84\uFF1A\u6848\u4F8B\u603B\u6570 ", batch.report?.counts?.total ?? batch.plan?.counts?.total ?? 0, " \xB7 \u5DF2\u786E\u8BA4 ", batch.report?.counts?.confirmed ?? batch.plan?.counts?.confirmed ?? 0, " \xB7 \u81EA\u52A8\u5316 ", batch.report?.counts?.automated ?? batch.plan?.counts?.automated ?? 0, " \xB7 \u6B63\u5F0F\u7248\u672C\u8986\u76D6 ", batch.report?.counts?.formalCoverage ?? batch.plan?.counts?.formalCoverage ?? 0, " \xB7 \u9009\u4E2D ", batch.report?.counts?.selected ?? batch.plan?.counts?.selected ?? 0, " \xB7 \u6392\u9664 ", batch.report?.counts?.excluded ?? batch.plan?.counts?.excluded ?? 0), batch.plan?.excludedReasons && Object.keys(batch.plan.excludedReasons).length ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u6392\u9664\u539F\u56E0\uFF1A", Object.entries(batch.plan.excludedReasons).map(([reason, count]) => reason + " " + count).join(" \xB7 ")) : null, batch.report?.failures?.length ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u5931\u8D25/\u963B\u585E\uFF1A", batch.report.failures.map((item) => item.caseId + " " + labelOf(item.status)).join("\u3001")) : /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u6CA1\u6709\u5931\u8D25/\u963B\u585E\u9879\u3002"))) : /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u8FD8\u6CA1\u6709\u6D4B\u8BD5\u6279\u6B21\u3002\u5148\u751F\u6210\u8BA1\u5212\uFF0C\u786E\u8BA4\u540E\u81EA\u52A8\u6267\u884C\u3002"));
}
function OpsView({ module: module2, ops, onOpen, onGovernanceAction, onCreateBaseline, onApproveBaseline, onGoTasks, batch, batches, onCreateBatch, onConfirmBatch, onBatchAction, onSelectBatch, busy }) {
  if (!ops) return /* @__PURE__ */ import_react.default.createElement(Loading, null);
  const summary = ops.summary || {};
  const review = ops.review || [];
  const tasks = ops.tasks || [];
  const baseline = ops.latestBaseline;
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement(BatchPanel, { module: module2, batch, batches, onCreate: onCreateBatch, onConfirm: onConfirmBatch, onAction: onBatchAction, onSelectBatch, busy }), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpis" }, /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "Agent \u4EFB\u52A1", value: summary.tasks || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "Candidate \u95E8\u7981", value: summary.candidateGates || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "REVIEW \u961F\u5217", value: summary.reviewGates || 0, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "Candidate Baseline", value: summary.baselines || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6CBB\u7406\u4EFB\u52A1", value: summary.governanceTasks || 0, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u5DF2\u8F6C\u4EBA\u5DE5", value: summary.governanceTransferred || 0 })), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-ops-grid" }, /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "Agent \u4EFB\u52A1"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u6700\u8FD1 ", tasks.length, " \u6761")), tasks.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "Agent"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4E8B\u4EF6"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u521B\u5EFA"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, tasks.map((task) => /* @__PURE__ */ import_react.default.createElement("tr", { key: task.taskId }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("b", null, task.agentType), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted rqa-mono" }, task.taskId)), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: task.status })), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, task.eventId || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, task.createdAt))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u8FD8\u6CA1\u6709 Agent \u4EFB\u52A1\u3002\u53EF\u901A\u8FC7 `rwa_qa_governance_scan` \u542F\u52A8\u4E00\u6B21\u3002")), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "Candidate Baseline"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-actions" }, /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, summary.hasApprovedBaseline ? "\u542B Approved" : "\u4EC5 Candidate"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || !summary.candidateGates, onClick: onCreateBaseline }, "\u751F\u6210 Candidate"), baseline ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || baseline.status !== "CANDIDATE", onClick: onApproveBaseline }, "\u672C\u4EBA\u6279\u51C6") : null)), baseline ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-ops-baseline" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv" }, /* @__PURE__ */ import_react.default.createElement("span", null, "Baseline"), /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("b", { className: "rqa-mono" }, baseline.baselineId))), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv" }, /* @__PURE__ */ import_react.default.createElement("span", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: baseline.status }))), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv" }, /* @__PURE__ */ import_react.default.createElement("span", null, "\u6A21\u5757"), /* @__PURE__ */ import_react.default.createElement("div", null, baseline.module)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv" }, /* @__PURE__ */ import_react.default.createElement("span", null, "\u6761\u76EE"), /* @__PURE__ */ import_react.default.createElement("div", null, (ops.baselineItems || []).length)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kv" }, /* @__PURE__ */ import_react.default.createElement("span", null, "Snapshot"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-mono" }, String(baseline.snapshotHash || "").slice(0, 20), "\u2026")), /* @__PURE__ */ import_react.default.createElement("ul", { className: "rqa-list" }, (ops.baselineItems || []).map((item) => /* @__PURE__ */ import_react.default.createElement("li", { key: item.baselineId + item.targetId }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link rqa-mono", onClick: () => onOpen(item.targetType, item.targetId) }, item.targetId), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, " v", item.version, " \xB7 ", item.targetType))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u8FD8\u6CA1\u6709 Candidate Baseline\u3002\u5148\u8DD1 governance scan\uFF0C\u518D\u751F\u6210\u5019\u9009\u57FA\u7EBF\u3002"))), /* @__PURE__ */ import_react.default.createElement(ScheduleCard, { schedules: ops.schedules }), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6CBB\u7406\u4EFB\u52A1"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-actions" }, /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "OPEN ", summary.governanceOpen || 0, " \xB7 CLOSED ", summary.governanceClosed || 0, " \xB7 \u8F6C\u4EBA\u5DE5 ", summary.governanceTransferred || 0), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: onGoTasks }, "\u67E5\u770B\u5168\u90E8"))), (ops.governanceTasks || []).length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u76EE\u6807"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u539F\u56E0"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5EFA\u8BAE\u52A8\u4F5C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u64CD\u4F5C"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (ops.governanceTasks || []).slice(0, 5).map((task) => /* @__PURE__ */ import_react.default.createElement("tr", { key: task.taskId }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link rqa-mono", onClick: () => onOpen(task.targetType, task.targetId) }, task.targetId), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, task.title)), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, task.reason), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, task.suggestedAction), /* @__PURE__ */ import_react.default.createElement("td", null, task.priority), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: task.status })), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || task.status === "CLOSED" || task.status === "TRANSFERRED", onClick: () => onGovernanceAction(task, "rescan") }, "\u91CD\u626B"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || task.status === "CLOSED" || task.status === "TRANSFERRED", onClick: () => onGovernanceAction(task, "close") }, "\u5173\u95ED"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || task.status === "CLOSED" || task.status === "TRANSFERRED", onClick: () => onGovernanceAction(task, "transfer") }, "\u8F6C\u4EBA\u5DE5"))))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u8FD8\u6CA1\u6709\u6CBB\u7406\u4EFB\u52A1\u3002\u4E0B\u4E00\u6B21\u5B9A\u65F6\u626B\u63CF\u6216 governance scan \u4F1A\u81EA\u52A8\u751F\u6210\u3002")), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "REVIEW \u961F\u5217"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, review.length, " \u4E2A\u5BF9\u8C61\u672A\u901A\u8FC7 Candidate \u95E8\u7981")), review.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u76EE\u6807"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6A21\u5757"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u51B3\u7B56"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5F3A\u5236\u5931\u8D25"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5931\u8D25\u68C0\u67E5"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, review.slice(0, 10).map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.gateId, className: "rqa-click", onClick: () => onOpen(item.targetType, item.targetId) }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.targetId), /* @__PURE__ */ import_react.default.createElement("td", null, item.module || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: item.decision })), /* @__PURE__ */ import_react.default.createElement("td", null, item.failedMandatory), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.failed.join(", ")))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u6CA1\u6709 REVIEW \u5BF9\u8C61\u3002")), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u81EA\u4E3B\u6743\u7B56\u7565"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "P1")), ops.policy ? /* @__PURE__ */ import_react.default.createElement("pre", { className: "rqa-pre" }, JSON.stringify(ops.policy, null, 2)) : /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u8FD8\u6CA1\u6709 P1 \u81EA\u4E3B\u6743\u7B56\u7565\u3002\u5F53\u524D Candidate Baseline \u7531\u786E\u5B9A\u6027\u8D28\u91CF\u95E8\u7981\u751F\u6210\uFF1BAPPROVED \u4ECD\u53EA\u80FD\u7531\u672C\u4EBA\u4EE4\u724C\u786E\u8BA4\u3002")));
}
var SCOPE_FIELDS = {
  requirement: [
    ["businessPurpose", "\u4E1A\u52A1\u76EE\u7684"],
    ["users", "\u4F7F\u7528\u4EBA\u5458"],
    ["scenarios", "\u4E1A\u52A1\u573A\u666F"],
    ["process", "\u64CD\u4F5C\u6D41\u7A0B"],
    ["inputs", "\u8F93\u5165\u5185\u5BB9"],
    ["systemLogic", "\u7CFB\u7EDF\u5904\u7406\u903B\u8F91"],
    ["rules", "\u4E1A\u52A1\u89C4\u5219"],
    ["outputs", "\u8F93\u51FA\u7ED3\u679C"],
    ["dataImpact", "\u6570\u636E\u5F71\u54CD"],
    ["exceptions", "\u5F02\u5E38\u60C5\u51B5"],
    ["relatedFunctions", "\u5173\u8054\u529F\u80FD"],
    ["sourceRefs", "\u9700\u6C42\u4F9D\u636E"],
    ["openQuestions", "\u5F85\u786E\u8BA4\u95EE\u9898"],
    ["description", "\u9700\u6C42\u8BF4\u660E"],
    ["acceptanceCriteria", "\u9A8C\u6536\u6807\u51C6"]
  ],
  testpoint: [
    ["purpose", "\u68C0\u67E5\u76EE\u7684"],
    ["background", "\u4E1A\u52A1\u80CC\u666F"],
    ["scope", "\u68C0\u67E5\u8303\u56F4"],
    ["preconditions", "\u524D\u7F6E\u6761\u4EF6"],
    ["testData", "\u68C0\u67E5\u6570\u636E"],
    ["steps", "\u64CD\u4F5C\u6B65\u9AA4"],
    ["expectedResults", "\u9884\u671F\u7ED3\u679C"],
    ["passCriteria", "\u901A\u8FC7\u6807\u51C6"],
    ["failCriteria", "\u4E0D\u901A\u8FC7\u6807\u51C6"],
    ["exceptions", "\u5F02\u5E38\u573A\u666F"],
    ["basis", "\u68C0\u67E5\u4F9D\u636E"],
    ["method", "\u68C0\u67E5\u65B9\u5F0F"],
    ["evidenceRequirements", "\u8BC1\u636E\u8981\u6C42"],
    ["relatedIds", "\u5173\u8054\u68C0\u67E5\u70B9"]
  ]
};
function scopeValue(value) {
  if (Array.isArray(value)) {
    if (value.length && typeof value[0] === "object") return JSON.stringify(value, null, 2);
    return value.join("\n");
  }
  if (value && typeof value === "object") return JSON.stringify(value, null, 2);
  return value == null ? "" : String(value);
}
function ScopeWorkspace({ module: module2 }) {
  const [data, setData] = (0, import_react.useState)(null);
  const [selected, setSelected] = (0, import_react.useState)(null);
  const [detail, setDetail] = (0, import_react.useState)(null);
  const [draft, setDraft] = (0, import_react.useState)({});
  const [editing, setEditing] = (0, import_react.useState)(false);
  const [instruction, setInstruction] = (0, import_react.useState)("");
  const [suggestion, setSuggestion] = (0, import_react.useState)(null);
  const [busy, setBusy] = (0, import_react.useState)(false);
  const [error, setError] = (0, import_react.useState)("");
  const [notice, setNotice] = (0, import_react.useState)("");
  const loadList = (0, import_react.useCallback)(async () => {
    try {
      setData(await getJson("/scope" + moduleQuery(module2)));
    } catch (err) {
      setError(err.message);
    }
  }, [module2]);
  const open = (0, import_react.useCallback)(async (type, id) => {
    setSelected({ type, id });
    setEditing(false);
    setSuggestion(null);
    setError("");
    try {
      const result = await getJson("/scope/" + type + "/" + encodeURIComponent(id));
      setDetail(result);
      setDraft({ ...result.entity });
    } catch (err) {
      setError(err.message);
    }
  }, []);
  (0, import_react.useEffect)(() => {
    loadList();
  }, [loadList]);
  (0, import_react.useEffect)(() => {
    if (data && !selected) {
      const first = (data.requirements || [])[0];
      if (first) open("requirement", first.id);
    }
  }, [data, selected, open]);
  const fields = selected ? SCOPE_FIELDS[selected.type] || [] : [];
  const entity = detail && detail.entity ? detail.entity : null;
  const save = async () => {
    if (!entity || !selected) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const patch = {};
      for (const [field] of fields) {
        const value = draft[field];
        if (value === void 0) continue;
        let next = value;
        if (typeof value === "string") {
          const trimmed = value.trim();
          if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
            try {
              next = JSON.parse(trimmed);
            } catch {
              next = value;
            }
          } else if (["steps", "testData", "preconditions", "expectedResults", "acceptanceCriteria", "sourceRefs", "openQuestions", "relatedIds", "relatedFunctions", "evidenceRequirements", "users", "scenarios", "rules"].includes(field)) {
            next = trimmed ? trimmed.split("\n").map((item) => item.trim()).filter(Boolean) : [];
          }
        }
        patch[field] = next;
      }
      await writeJson("/scope/" + selected.type + "/" + encodeURIComponent(selected.id), "PATCH", { patch, expectedVersion: entity.version || 1, note: "\u4E1A\u52A1\u4EBA\u5458\u76F4\u63A5\u7F16\u8F91" });
      setEditing(false);
      setNotice("\u5DF2\u4FDD\u5B58\uFF1B\u672A\u786E\u8BA4\u5185\u5BB9\u4E0D\u4F1A\u81EA\u52A8\u8FDB\u5165\u6B63\u5F0F\u68C0\u67E5\u7248\u672C");
      await open(selected.type, selected.id);
      await loadList();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const refine = async () => {
    if (!entity || !selected || !instruction.trim()) return;
    setBusy(true);
    setError("");
    setSuggestion(null);
    setNotice("");
    try {
      const result = await writeJson("/ai/refine", "POST", { targetType: selected.type, targetId: selected.id, instruction });
      setSuggestion(result.suggestion);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const applySuggestion = async () => {
    if (!suggestion || !selected) return;
    setBusy(true);
    setError("");
    try {
      await writeJson("/scope/" + selected.type + "/" + encodeURIComponent(selected.id), "PATCH", {
        patch: suggestion.patch,
        expectedVersion: entity.version || 1,
        note: "AI \u4FEE\u6539\u5EFA\u8BAE\uFF0C\u7ECF\u4E1A\u52A1\u4EBA\u5458\u786E\u8BA4"
      });
      setSuggestion(null);
      setInstruction("");
      setNotice("AI \u4FEE\u6539\u5DF2\u786E\u8BA4\u4FDD\u5B58\uFF1B\u7248\u672C\u5DF2\u66F4\u65B0");
      await open(selected.type, selected.id);
      await loadList();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  if (!data) return /* @__PURE__ */ import_react.default.createElement(Loading, null);
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-scope" }, /* @__PURE__ */ import_react.default.createElement("aside", { className: "rqa-scope-tree" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u9700\u6C42\u4E0E\u68C0\u67E5\u70B9"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: loadList }, "\u5237\u65B0")), (data.requirements || []).map((req) => /* @__PURE__ */ import_react.default.createElement("div", { key: req.id, className: "rqa-scope-group" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-scope-item" + (selected && selected.type === "requirement" && selected.id === req.id ? " on" : ""), onClick: () => open("requirement", req.id) }, /* @__PURE__ */ import_react.default.createElement("span", null, req.title), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, req.version)), (req.checkpoints || []).map((tp) => /* @__PURE__ */ import_react.default.createElement("button", { key: tp.id, type: "button", className: "rqa-scope-item rqa-scope-child" + (selected && selected.type === "testpoint" && selected.id === tp.id ? " on" : ""), onClick: () => open("testpoint", tp.id) }, /* @__PURE__ */ import_react.default.createElement("span", null, tp.title), /* @__PURE__ */ import_react.default.createElement(Status, { value: tp.status })))))), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-scope-detail" }, error ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-error" }, error) : null, notice ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, notice) : null, entity ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("h3", null, entity.title), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-mono" }, entity.id)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-actions" }, /* @__PURE__ */ import_react.default.createElement(Status, { value: entity.status }), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: () => setEditing((v) => !v) }, editing ? "\u53D6\u6D88\u7F16\u8F91" : "\u7F16\u8F91\u5185\u5BB9"), editing ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: save }, "\u4FDD\u5B58\u65B0\u7248\u672C") : null)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u7248\u672C ", entity.version || 1, " \xB7 \u6765\u6E90 ", entity.source || "\u672A\u6807\u6CE8", " \xB7 \u53EF\u4FE1\u5EA6 ", entity.confidence || "\u5F85\u6838\u5B9E"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-scope-fields" }, fields.map(([field, label]) => /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-scope-field", key: field }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-scope-label" }, label), editing ? /* @__PURE__ */ import_react.default.createElement("textarea", { className: "rqa-textarea", rows: field === "steps" ? 6 : 3, value: scopeValue(draft[field]), onChange: (event) => setDraft((current) => ({ ...current, [field]: event.target.value })) }) : /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-scope-value" }, scopeValue(entity[field]) || /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u5F85\u5B8C\u5584"))))), (detail.versions || []).length ? /* @__PURE__ */ import_react.default.createElement("details", { className: "rqa-batch-details" }, /* @__PURE__ */ import_react.default.createElement("summary", null, "\u7248\u672C\u5386\u53F2\uFF08", detail.versions.length, "\uFF09"), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u7248\u672C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u65F6\u95F4"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u539F\u56E0"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, detail.versions.slice().reverse().map((v) => /* @__PURE__ */ import_react.default.createElement("tr", { key: v.version }, /* @__PURE__ */ import_react.default.createElement("td", null, v.version), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, v.at), /* @__PURE__ */ import_react.default.createElement("td", null, v.reason)))))) : null) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u4ECE\u5DE6\u4FA7\u9009\u62E9\u9700\u6C42\u6216\u68C0\u67E5\u70B9\u3002")), /* @__PURE__ */ import_react.default.createElement("aside", { className: "rqa-scope-ai" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "AI \u534F\u4F5C")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u56F4\u7ED5\u5F53\u524D\u9009\u4E2D\u7684\u68C0\u67E5\u70B9\u4FEE\u6539\uFF0C\u4E0D\u4F1A\u91CD\u5199\u5176\u4ED6\u5185\u5BB9\u3002"), /* @__PURE__ */ import_react.default.createElement("textarea", { className: "rqa-textarea", rows: 4, value: instruction, onChange: (event) => setInstruction(event.target.value), placeholder: "\u4F8B\u5982\uFF1A\u628A\u8FD9\u6761\u68C0\u67E5\u70B9\u5199\u5F97\u66F4\u8BE6\u7EC6\uFF0C\u589E\u52A0\u5F02\u5E38\u573A\u666F\u548C\u5B57\u6BB5\u7EA7\u9884\u671F\u7ED3\u679C" }), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || !entity || !instruction.trim(), onClick: refine }, "\u8BF7 AI \u4FEE\u6539"), suggestion ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-suggestion" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, suggestion.summary || "AI \u4FEE\u6539\u5EFA\u8BAE"), (suggestion.questions || []).length ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u5F85\u786E\u8BA4\uFF1A", suggestion.questions.join("\uFF1B")) : null, /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u5B57\u6BB5"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4FEE\u6539\u524D"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4FEE\u6539\u540E"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (suggestion.diff || []).map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.field }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.field), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, scopeValue(item.before)), /* @__PURE__ */ import_react.default.createElement("td", null, scopeValue(item.after)))))), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: applySuggestion }, "\u786E\u8BA4\u4FDD\u5B58"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: () => setSuggestion(null) }, "\u62D2\u7EDD"))) : null));
}
function StartCheckPage({ module: module2, batch, batches, onCreateBatch, onConfirmBatch, onBatchAction, onSelectBatch, busy }) {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u5F00\u59CB\u68C0\u67E5"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u7528\u4E00\u53E5\u8BDD\u544A\u8BC9 AI \u8981\u68C0\u67E5\u4EC0\u4E48")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u4E0D\u9700\u8981\u8F93\u5165\u6848\u4F8B\u7F16\u53F7\u3001\u63A5\u53E3\u5730\u5740\u6216\u6570\u636E\u5E93\u8868\u540D\u3002AI \u4F1A\u5148\u7406\u89E3\u76EE\u6807\uFF0C\u518D\u7ED9\u51FA\u68C0\u67E5\u5B89\u6392\uFF1B\u786E\u8BA4\u540E\u81EA\u52A8\u6267\u884C\u3002")), /* @__PURE__ */ import_react.default.createElement(BatchPanel, { module: module2, batch, batches, onCreate: onCreateBatch, onConfirm: onConfirmBatch, onAction: onBatchAction, onSelectBatch, busy }));
}
function ReportsPage({ executions, quality, onApproveBaseline, onOpen, onRun, busy }) {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement(ExecutionsPage, { executions, onRun, busy }), /* @__PURE__ */ import_react.default.createElement(QualityPage, { quality, onApproveBaseline, busy }));
}
function IssuesPage() {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u95EE\u9898\u8DDF\u8E2A"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "P1 \u63A5\u5165")), /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u5F53\u524D P0 \u5148\u5B8C\u6210\u68C0\u67E5\u95ED\u73AF\u3002\u95EE\u9898\u8DDF\u8E2A\u5C06\u5728 P1 \u63A5\u5165\uFF0C\u73B0\u6709\u6267\u884C\u5931\u8D25\u4F1A\u4FDD\u7559\u8BC1\u636E\u548C\u8FD0\u884C\u8BB0\u5F55\u3002")));
}
function SettingsPage() {
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u7CFB\u7EDF\u8BBE\u7F6E"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u53EA\u8BFB")), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("tbody", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("td", null, "\u8FD0\u884C\u5BBF\u4E3B"), /* @__PURE__ */ import_react.default.createElement("td", null, "DSH Desktop")), /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("td", null, "AI \u8C03\u7528"), /* @__PURE__ */ import_react.default.createElement("td", null, "DSH \u5185\u90E8\u6A21\u578B\uFF08\u5DF2\u901A\u8FC7\u63A2\u9488\uFF09")), /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("td", null, "\u6D4B\u8BD5\u73AF\u5883"), /* @__PURE__ */ import_react.default.createElement("td", null, "QA \u9694\u79BB\u73AF\u5883 rwa_qa")), /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("td", null, "\u6B63\u5F0F\u7248\u672C"), /* @__PURE__ */ import_react.default.createElement("td", null, "\u4ECD\u9700\u672C\u4EBA\u786E\u8BA4\u4EE4\u724C")), /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("td", null, "\u5916\u90E8 Claude Code"), /* @__PURE__ */ import_react.default.createElement("td", null, "\u4E0D\u4F7F\u7528"))))));
}
function TasksPage({ ops, onGovernanceAction, onOpen, busy }) {
  const [segment, setSegment] = (0, import_react.useState)("OPEN");
  const tasks = ops && ops.governanceTasks || [];
  const filtered = segment === "ALL" ? tasks : tasks.filter((task) => task.status === segment);
  const counts = tasks.reduce((acc, task) => {
    acc[task.status] = (acc[task.status] || 0) + 1;
    return acc;
  }, {});
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u8FD9\u91CC\u53EA\u653E\u9700\u8981\u4F60\u53C2\u4E0E\u7684\u4E8B\u9879\u3002AI \u80FD\u81EA\u52A8\u5904\u7406\u7684\u666E\u901A\u68C0\u67E5\u4E0D\u4F1A\u9ED8\u8BA4\u8FDB\u5165\u4F60\u7684\u5F85\u529E\u3002"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, [["OPEN", "\u5F85\u5904\u7406"], ["REVIEW", "\u9700\u8981\u8FDB\u4E00\u6B65\u68C0\u67E5"], ["TRANSFERRED", "\u9700\u8981\u4EBA\u5DE5\u5904\u7406"], ["CLOSED", "\u5DF2\u5904\u7406"], ["ALL", "\u5168\u90E8"]].map(([key, label]) => /* @__PURE__ */ import_react.default.createElement("button", { type: "button", key, className: "rqa-btn" + (segment === key ? " on" : ""), onClick: () => setSegment(key) }, label, " (", key === "ALL" ? tasks.length : counts[key] || 0, ")"))), filtered.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u4E8B\u9879"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u539F\u56E0"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5EFA\u8BAE\u52A8\u4F5C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u64CD\u4F5C"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, filtered.map((task) => /* @__PURE__ */ import_react.default.createElement("tr", { key: task.taskId }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link rqa-mono", onClick: () => onOpen(task.targetType, task.targetId) }, task.targetId), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, task.title)), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, task.reason), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, task.suggestedAction), /* @__PURE__ */ import_react.default.createElement("td", null, task.priority), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: task.status })), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || ["CLOSED", "TRANSFERRED"].includes(task.status), onClick: () => onGovernanceAction(task, "rescan") }, "\u91CD\u65B0\u68C0\u67E5"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || ["CLOSED", "TRANSFERRED"].includes(task.status), onClick: () => onGovernanceAction(task, "close") }, "\u5B8C\u6210\u5904\u7406"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || ["CLOSED", "TRANSFERRED"].includes(task.status), onClick: () => onGovernanceAction(task, "transfer") }, "\u8F6C\u4EBA\u5DE5"))))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u5F53\u524D\u6CA1\u6709\u9700\u8981\u4F60\u5904\u7406\u7684\u4E8B\u9879\uFF0CAI \u5C06\u7EE7\u7EED\u81EA\u52A8\u5B8C\u6210\u65E5\u5E38\u68C0\u67E5\u3002"));
}
function ChangesPage({ changes, proposals, onApply, onReject, onOpen, onScan, busy }) {
  const [selected, setSelected] = (0, import_react.useState)(null);
  const changeProposals = (proposals || []).filter((proposal) => proposal.source === "change-impact");
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u53D8\u66F4\u5F71\u54CD\u5206\u6790\u4F1A\u8BF4\u660E\u4EE3\u7801\u3001\u89C4\u5219\u6216\u9700\u6C42\u53D8\u5316\u5F71\u54CD\u54EA\u4E9B\u6D4B\u8BD5\u5185\u5BB9\uFF1B\u5EFA\u8BAE\u9700\u4F60\u786E\u8BA4\u540E\u624D\u8FDB\u5165\u6D4B\u8BD5\u8D44\u6599\u3002"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: onScan }, "\u5206\u6790\u6700\u65B0\u63D0\u4EA4"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u53EA\u626B\u63CF\u5DF2\u77E5 M01 \u8DEF\u5F84\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u4FEE\u6539\u6D4B\u8BD5\u8D44\u6599\u3002")), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6700\u8FD1\u53D1\u73B0\u7684\u53D8\u5316"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, (changes || []).length, " \u6761")), (changes || []).length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u53D8\u5316"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6765\u6E90"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5F71\u54CD\u6A21\u5757"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5F71\u54CD\u6D4B\u8BD5\u70B9"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5EFA\u8BAE"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, (changes || []).map((change) => /* @__PURE__ */ import_react.default.createElement("tr", { key: change.changeId, className: "rqa-click", onClick: () => setSelected(change) }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("b", { className: "rqa-mono" }, change.changeId), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, change.commit || change.file)), /* @__PURE__ */ import_react.default.createElement("td", null, change.source === "git" ? "\u4EE3\u7801\u53D8\u66F4" : change.source || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, (change.impactedModules || []).join("\u3001") || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, (change.impactedTestpoints || []).join("\u3001") || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, (change.proposalIds || []).length, " \u6761\u5EFA\u8BAE"))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u8FD8\u6CA1\u6709\u53D8\u66F4\u5206\u6790\u8BB0\u5F55\u3002\u4EE3\u7801\u6216\u89C4\u5219\u53D8\u5316\u540E\uFF0CAI \u4F1A\u5728\u8FD9\u91CC\u751F\u6210\u5F71\u54CD\u5206\u6790\u3002")), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6D4B\u8BD5\u5EFA\u8BAE"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, changeProposals.length, " \u6761\u5F85\u786E\u8BA4")), changeProposals.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u76EE\u6807"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u539F\u56E0"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5EFA\u8BAE\u52A8\u4F5C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7F6E\u4FE1\u5EA6"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u64CD\u4F5C"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, changeProposals.map((proposal) => /* @__PURE__ */ import_react.default.createElement("tr", { key: proposal.proposalId }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link rqa-mono", onClick: () => onOpen(proposal.targetType, proposal.targetId) }, proposal.targetId)), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, proposal.rationale), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, "\u67E5\u770B\u5DEE\u5F02"), /* @__PURE__ */ import_react.default.createElement("td", null, proposal.confidence), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: proposal.status })), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || proposal.status !== "PROPOSED", onClick: () => onApply(proposal) }, "\u5E94\u7528\u5EFA\u8BAE"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || proposal.status !== "PROPOSED", onClick: () => onReject(proposal) }, "\u62D2\u7EDD"))))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u5F53\u524D\u6CA1\u6709\u9700\u8981\u786E\u8BA4\u7684\u53D8\u66F4\u6D4B\u8BD5\u5EFA\u8BAE\u3002")), selected ? /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u53D8\u66F4\u8BE6\u60C5"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: () => setSelected(null) }, "\u5173\u95ED")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, selected.rationale || selected.commit || selected.changeId), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u5F71\u54CD\u6A21\u5757\uFF1A", (selected.impactedModules || []).join("\u3001") || "\u2014", " \xB7 \u5F71\u54CD\u6D4B\u8BD5\u70B9\uFF1A", (selected.impactedTestpoints || []).join("\u3001") || "\u2014"), /* @__PURE__ */ import_react.default.createElement("pre", { className: "rqa-pre" }, String(selected.diff || "\u8BE5\u8BB0\u5F55\u6CA1\u6709\u4FDD\u5B58\u5DEE\u5F02\u5185\u5BB9").slice(0, 12e3))) : null);
}
function ExecutionsPage({ executions, onRun, busy }) {
  const runs = executions && executions.items || [];
  const [caseId, setCaseId] = (0, import_react.useState)("M01-TC-02");
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u6B63\u5F0F\u6D4B\u8BD5\u5FC5\u987B\u7ED1\u5B9A\u6B63\u5F0F\u7248\u672C\uFF1B\u672A\u7ED1\u5B9A\u6B63\u5F0F\u7248\u672C\u7684\u6267\u884C\u53EA\u80FD\u4F5C\u4E3A\u65E5\u5E38\u68C0\u67E5\uFF0C\u4E0D\u80FD\u4F5C\u4E3A\u6B63\u5F0F\u7ED3\u8BBA\u3002"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, /* @__PURE__ */ import_react.default.createElement("input", { className: "rqa-input", value: caseId, onChange: (event) => setCaseId(event.target.value), placeholder: "\u6848\u4F8B ID" }), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || !caseId.trim(), onClick: () => onRun(caseId.trim()) }, "\u8FD0\u884C\u6B63\u5F0F\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u6267\u884C\u5668\u4F1A\u6821\u9A8C\u6B63\u5F0F\u7248\u672C\uFF1BQA \u6808\u672A\u542F\u52A8\u65F6\u4F1A\u8BB0\u5F55\u201C\u6682\u65F6\u65E0\u6CD5\u6267\u884C\u201D\u3002")), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6700\u8FD1\u6D4B\u8BD5"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, runs.length, " \u6761")), runs.length ? /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6267\u884C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6B63\u5F0F\u7248\u672C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7ED3\u679C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u65F6\u95F4"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u8BC1\u636E"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, runs.map((run) => /* @__PURE__ */ import_react.default.createElement("tr", { key: run.runId }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, run.runId), /* @__PURE__ */ import_react.default.createElement("td", null, run.caseId || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, run.baselineId ? /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-good" }, "\u5DF2\u7ED1\u5B9A") : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-warn" }, "\u65E5\u5E38\u68C0\u67E5")), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: run.status })), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, run.recordedAt || run.startedAt), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono rqa-muted" }, run.evidence || "\u2014"))))) : /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u8FD8\u6CA1\u6709\u6267\u884C\u8BB0\u5F55\u3002\u6B63\u5F0F\u6D4B\u8BD5\u9700\u8981\u5728\u201C\u8D28\u91CF\u4E0E\u7248\u672C\u7BA1\u7406\u201D\u4E2D\u5148\u6279\u51C6\u6B63\u5F0F\u7248\u672C\u3002")));
}
function QualityPage({ quality, onApproveBaseline, busy }) {
  if (!quality) return /* @__PURE__ */ import_react.default.createElement(Loading, null);
  const baselines = quality.baselines || [];
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpis" }, /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u68C0\u67E5\u901A\u8FC7", value: quality.candidate || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u9700\u8981\u5B8C\u5584", value: quality.review || 0, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u5F85\u786E\u8BA4\u7248\u672C", value: quality.candidateBaselines || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6B63\u5F0F\u7248\u672C", value: quality.approvedBaselines || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6D4B\u8BD5\u6267\u884C", value: quality.runs || 0 })), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u5F85\u5B8C\u5584\u95EE\u9898"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u6309\u68C0\u67E5\u9879\u7EDF\u8BA1")), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u95EE\u9898"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6570\u91CF"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, Object.entries(quality.issues || {}).map(([key, value]) => /* @__PURE__ */ import_react.default.createElement("tr", { key }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, key), /* @__PURE__ */ import_react.default.createElement("td", null, value)))))), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u7248\u672C\u7BA1\u7406"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u5F85\u786E\u8BA4\u7248\u672C\u4E0E\u6B63\u5F0F\u7248\u672C")), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u7248\u672C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6761\u76EE"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6279\u51C6\u4EBA"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u64CD\u4F5C"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, baselines.map((baseline) => /* @__PURE__ */ import_react.default.createElement("tr", { key: baseline.baselineId }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("b", { className: "rqa-mono" }, baseline.baselineId), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, baseline.label)), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: baseline.status })), /* @__PURE__ */ import_react.default.createElement("td", null, baseline.itemCount), /* @__PURE__ */ import_react.default.createElement("td", null, baseline.approvedBy || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-task-actions" }, baseline.status === "CANDIDATE" ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onApproveBaseline(baseline) }, "\u672C\u4EBA\u6279\u51C6") : null, /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, baseline.itemCount, " \u9879")))))))));
}
function AssistantPanel({ open, setOpen, prompt, setPrompt, requests, onSubmit, onExecute, busy }) {
  if (!open) return /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-assistant-toggle", onClick: () => setOpen(true) }, "\u667A\u80FD\u6D4B\u8BD5\u52A9\u624B");
  return /* @__PURE__ */ import_react.default.createElement("aside", { className: "rqa-assistant" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u667A\u80FD\u6D4B\u8BD5\u52A9\u624B"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: () => setOpen(false) }, "\u6536\u8D77")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-assistant-body" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u7528\u4E00\u53E5\u8BDD\u63CF\u8FF0\u8981\u6D4B\u8BD5\u7684\u9875\u9762\u3001\u529F\u80FD\u6216\u89C4\u5219\uFF1BAI \u5148\u7ED9\u51FA\u6D4B\u8BD5\u76EE\u6807\u548C\u65B9\u6848\uFF0C\u4E0D\u4F1A\u81EA\u52A8\u6279\u51C6\u6B63\u5F0F\u7248\u672C\u3002"), /* @__PURE__ */ import_react.default.createElement("textarea", { className: "rqa-textarea", value: prompt, onChange: (event) => setPrompt(event.target.value), rows: 3, placeholder: "\u4F8B\u5982\uFF1A\u6D4B\u8BD5\u8D44\u672C\u5145\u8DB3\u7387\u8BA1\u7B97\u754C\u9762" }), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-form-actions" }, /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy || !prompt.trim(), onClick: onSubmit }, "\u751F\u6210\u6D4B\u8BD5\u65B9\u6848")), (requests || []).slice(0, 5).map((request) => /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-assistant-request", key: request.requestId }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("b", null, request.prompt)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u8BC6\u522B\u6A21\u5757\uFF1A", request.module, " \xB7 \u65B9\u6848\uFF1A", request.plan?.goal || "\u5F85\u751F\u6210"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u72B6\u6001\uFF1A", /* @__PURE__ */ import_react.default.createElement(Status, { value: request.status }), " \xB7 \u6267\u884C\uFF1A", labelOf(request.executionStatus)), request.executionNote ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, request.executionNote) : null, (request.executionResults || []).length ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, request.executionResults.map((item) => item.caseId + " " + labelOf(item.status)).join(" \xB7 ")) : null, request.status === "PLAN_READY" && (request.plan?.scope?.selectedCases || []).length ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", disabled: busy, onClick: () => onExecute(request) }, "\u6267\u884C\u6D4B\u8BD5") : null))));
}
function Overview({ snapshot, governance, onModule }) {
  const counts = snapshot.counts || {};
  const modules = snapshot.modules || [];
  const approvedCases = counts.casesByStatus ? (counts.casesByStatus.APPROVED || 0) + (counts.casesByStatus.AUTOMATED || 0) : 0;
  const workload = governance && governance.fullWorkload ? governance.fullWorkload : null;
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpis" }, /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u5DF2\u6279\u51C6\u9700\u6C42", value: counts.requirementsByStatus && counts.requirementsByStatus.APPROVED || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u5DF2\u6279\u51C6\u6D4B\u8BD5\u70B9", value: counts.testpointsByStatus && counts.testpointsByStatus.APPROVED || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u5DF2\u6279\u51C6\u6848\u4F8B", value: approvedCases }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u81EA\u52A8\u5316\u6848\u4F8B", value: modules.reduce((sum, item) => sum + item.automatedCases, 0) }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6CBB\u7406\u4EFB\u52A1", value: governance && governance.summary && governance.summary.tasks || 0, tone: "state-warn-primary" })), workload ? /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u771F\u5B9E\u6CBB\u7406\u5DE5\u4F5C\u91CF"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u7F3A\u53E3\u7EDF\u8BA1\u53EA\u8986\u76D6\u5DF2\u6279\u51C6\u5B9E\u4F53\uFF1B\u8FD9\u91CC\u5C55\u793A\u5168\u91CF")), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpis" }, /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6848\u4F8B\u5B57\u6BB5\u5F85\u8865", value: workload.casesMissingFields, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6848\u4F8B\u5F85\u5173\u8054 TP", value: workload.casesWithoutTestpoint, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6D4B\u8BD5\u70B9\u5B57\u6BB5\u5F85\u8865", value: workload.testpointsMissingFields, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6D4B\u8BD5\u70B9\u65E0\u6848\u4F8B", value: workload.testpointsWithoutCase, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u9700\u6C42\u7F3A\u9A8C\u6536\u6807\u51C6", value: workload.requirementsWithoutAcceptance, tone: "state-warn-primary" }))) : null, /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6A21\u5757\u8FDB\u5EA6"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "M01\u2013M10 \xB7 \u70B9\u51FB\u8FDB\u5165\u6A21\u5757")), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6A21\u5757"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u9700\u6C42"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6D4B\u8BD5\u70B9"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u81EA\u52A8\u5316"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7F3A\u53E3"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, modules.map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.id, className: "rqa-click", onClick: () => onModule(item.id) }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("b", null, item.id), " ", item.name), /* @__PURE__ */ import_react.default.createElement("td", null, item.approvedRequirements, "/", item.requirements), /* @__PURE__ */ import_react.default.createElement("td", null, item.approvedTestpoints, "/", item.testpoints), /* @__PURE__ */ import_react.default.createElement("td", null, item.approvedCases, "/", item.cases), /* @__PURE__ */ import_react.default.createElement("td", null, item.automatedCases), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("span", { className: item.gaps ? "rqa-bad" : "rqa-good" }, item.gaps))))))), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u4E0B\u4E00\u6B65\u5EFA\u8BAE")), /* @__PURE__ */ import_react.default.createElement("ul", { className: "rqa-list" }, modules.filter((item) => item.gaps > 0).slice(0, 6).map((item) => /* @__PURE__ */ import_react.default.createElement("li", { key: item.id }, /* @__PURE__ */ import_react.default.createElement("b", null, item.id), " ", item.name, " \u6709 ", /* @__PURE__ */ import_react.default.createElement("b", null, item.gaps), " \u6761\u72B6\u6001\u7F3A\u53E3\uFF1B", /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link", onClick: () => onModule(item.id) }, "\u67E5\u770B"))), modules.every((item) => item.gaps === 0) ? /* @__PURE__ */ import_react.default.createElement("li", null, "\u5F53\u524D\u6CA1\u6709\u72B6\u6001\u7F3A\u53E3\u3002") : null)));
}
function RequirementsTable({ items, onOpen }) {
  return /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "ID"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7C7B\u578B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6807\u9898"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7248\u672C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u66F4\u65B0"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, items.map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.id, className: "rqa-click", onClick: () => onOpen("requirement", item.id) }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.id), /* @__PURE__ */ import_react.default.createElement("td", null, item.type || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, item.title), /* @__PURE__ */ import_react.default.createElement("td", null, item.priority || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: item.status })), /* @__PURE__ */ import_react.default.createElement("td", null, item.version || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.updatedAt || item.createdAt || "\u2014")))));
}
function TestpointsTable({ items, onOpen }) {
  return /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "ID"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6807\u9898"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7EF4\u5EA6"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u98CE\u9669"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u9700\u6C42"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6848\u4F8B"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, items.map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.id, className: "rqa-click", onClick: () => onOpen("testpoint", item.id) }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.id), /* @__PURE__ */ import_react.default.createElement("td", null, item.title), /* @__PURE__ */ import_react.default.createElement("td", null, item.dimension || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, item.priority || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, item.riskLevel || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: item.status })), /* @__PURE__ */ import_react.default.createElement("td", null, (item.requirementIds || []).length), /* @__PURE__ */ import_react.default.createElement("td", null, (item.caseIds || []).length || "\u2014")))));
}
function CasesTable({ items, onOpen }) {
  return /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "ID"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6807\u9898"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u98CE\u9669"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5C42"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6D4B\u8BD5\u70B9"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u81EA\u52A8\u5316"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u66F4\u65B0"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, items.map((item) => /* @__PURE__ */ import_react.default.createElement("tr", { key: item.id, className: "rqa-click", onClick: () => onOpen("case", item.id) }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.id), /* @__PURE__ */ import_react.default.createElement("td", null, item.title), /* @__PURE__ */ import_react.default.createElement("td", null, item.priority || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, item.riskLevel || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: item.status })), /* @__PURE__ */ import_react.default.createElement("td", null, (item.testLayers || []).join("/") || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", null, (item.testpointIds || []).length), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, item.automation ? "\u5DF2\u767B\u8BB0" : "\u672A\u767B\u8BB0"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, item.updatedAt || item.createdAt || "\u2014")))));
}
function TraceTable({ trace, onOpen }) {
  const rows = trace && trace.rows || [];
  return /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u9700\u6C42"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6D4B\u8BD5\u70B9"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6848\u4F8B"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u81EA\u52A8\u5316"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, rows.map((row) => /* @__PURE__ */ import_react.default.createElement("tr", { key: row.requirementId }, /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement("b", { className: "rqa-mono" }, row.requirementId), " ", row.requirementTitle), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Status, { value: row.requirementStatus })), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Chips, { values: row.testpointIds, onPick: (id) => onOpen("testpoint", id) })), /* @__PURE__ */ import_react.default.createElement("td", null, /* @__PURE__ */ import_react.default.createElement(Chips, { values: row.caseIds, onPick: (id) => onOpen("case", id) })), /* @__PURE__ */ import_react.default.createElement("td", null, row.automatedCaseIds.length, "/", row.caseIds.length)))));
}
function GapsView({ governance, onOpen }) {
  const gaps = governance && governance.gaps || [];
  const grouped = gaps.reduce((acc, item) => {
    acc[item.rootCause] = acc[item.rootCause] || [];
    acc[item.rootCause].push(item);
    return acc;
  }, {});
  if (!gaps.length) return /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u5F53\u524D\u6CA1\u6709\u72B6\u6001\u7F3A\u53E3\u3002");
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, Object.entries(grouped).map(([rootCause, rows]) => /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card", key: rootCause }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, rootCause), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, rows.length, " \u6761")), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u76EE\u6807"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u7F3A\u53E3"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u5EFA\u8BAE\u52A8\u4F5C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u8BE6\u60C5"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, rows.map((row) => /* @__PURE__ */ import_react.default.createElement("tr", { key: row.kind + row.targetId, className: row.targetType === "module" ? "" : "rqa-click", onClick: () => row.targetType !== "module" && onOpen(row.targetType, row.targetId) }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, row.targetId), /* @__PURE__ */ import_react.default.createElement("td", null, row.label), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, row.action), /* @__PURE__ */ import_react.default.createElement("td", null, row.priority), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-muted" }, row.detail))))))));
}
function GovernanceView({ governance, onOpen }) {
  const [taskQuery, setTaskQuery] = (0, import_react.useState)("");
  const [taskPriority, setTaskPriority] = (0, import_react.useState)("");
  const [taskRoot, setTaskRoot] = (0, import_react.useState)("");
  const summary = governance && governance.summary || {};
  const tasks = governance && governance.tasks || [];
  const roots = Object.keys(summary.byRootCause || {});
  const filtered = tasks.filter((task) => (!taskQuery || String(task.targetId + " " + task.title + " " + task.label).toLowerCase().includes(taskQuery.toLowerCase())) && (!taskPriority || task.priority === taskPriority) && (!taskRoot || task.rootCause === taskRoot));
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kpis" }, /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u6CBB\u7406\u4EFB\u52A1", value: summary.tasks || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "P0", value: summary.byPriority && summary.byPriority.P0 || 0, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "P1", value: summary.byPriority && summary.byPriority.P1 || 0 }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u9700\u4E1A\u52A1\u51B3\u7B56", value: summary.needsDecision || 0, tone: "state-warn-primary" }), /* @__PURE__ */ import_react.default.createElement(Kpi, { label: "\u53EF\u81EA\u52A8\u8865\u5173\u8054", value: summary.autoFixable || 0 })), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6839\u56E0\u5206\u5E03"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u7F3A\u53E3\u53EA\u8986\u76D6\u5DF2\u6279\u51C6\u5B9E\u4F53\uFF1B\u4EFB\u52A1\u5217\u8868\u5DF2\u8865\u5168\u5168\u91CF\u5B57\u6BB5\u68C0\u67E5")), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6839\u56E0"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4EFB\u52A1\u6570"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, Object.entries(summary.byRootCause || {}).map(([root, count]) => /* @__PURE__ */ import_react.default.createElement("tr", { key: root }, /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, root), /* @__PURE__ */ import_react.default.createElement("td", null, count)))))), /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6CBB\u7406\u4EFB\u52A1"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, filtered.length, "/", tasks.length)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-filter" }, /* @__PURE__ */ import_react.default.createElement("input", { className: "rqa-input", value: taskQuery, onChange: (event) => setTaskQuery(event.target.value), placeholder: "\u641C\u7D22\u4EFB\u52A1/\u76EE\u6807" }), /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: taskPriority, onChange: (event) => setTaskPriority(event.target.value) }, /* @__PURE__ */ import_react.default.createElement("option", { value: "" }, "\u5168\u90E8\u4F18\u5148\u7EA7"), PRIORITIES.map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item, value: item }, item))), /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: taskRoot, onChange: (event) => setTaskRoot(event.target.value) }, /* @__PURE__ */ import_react.default.createElement("option", { value: "" }, "\u5168\u90E8\u6839\u56E0"), roots.map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item, value: item }, item)))), /* @__PURE__ */ import_react.default.createElement("table", { className: "rqa-table" }, /* @__PURE__ */ import_react.default.createElement("thead", null, /* @__PURE__ */ import_react.default.createElement("tr", null, /* @__PURE__ */ import_react.default.createElement("th", null, "\u6A21\u5757"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u76EE\u6807"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4EFB\u52A1"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u6839\u56E0"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u52A8\u4F5C"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u4F18\u5148\u7EA7"), /* @__PURE__ */ import_react.default.createElement("th", null, "\u72B6\u6001"))), /* @__PURE__ */ import_react.default.createElement("tbody", null, filtered.slice(0, 200).map((task) => /* @__PURE__ */ import_react.default.createElement("tr", { key: task.taskId, className: task.targetType === "module" ? "" : "rqa-click", onClick: () => task.targetType !== "module" && onOpen(task.targetType, task.targetId) }, /* @__PURE__ */ import_react.default.createElement("td", null, task.module || "\u2014"), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, task.targetId), /* @__PURE__ */ import_react.default.createElement("td", null, task.label, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, task.detail)), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, task.rootCause), /* @__PURE__ */ import_react.default.createElement("td", { className: "rqa-mono" }, task.action), /* @__PURE__ */ import_react.default.createElement("td", null, task.priority), /* @__PURE__ */ import_react.default.createElement("td", null, task.status))))), filtered.length > 200 ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted" }, "\u4EC5\u663E\u793A\u524D 200 \u6761\uFF1B\u8BF7\u7528\u7B5B\u9009\u7F29\u5C0F\u8303\u56F4\u3002") : null));
}
function M01Group({ group, onOpen }) {
  const [open, setOpen] = (0, import_react.useState)(group.remaining > 0);
  return /* @__PURE__ */ import_react.default.createElement(
    "details",
    {
      className: "rqa-m01-group",
      open,
      onToggle: (event) => setOpen(event.currentTarget.open)
    },
    /* @__PURE__ */ import_react.default.createElement("summary", null, /* @__PURE__ */ import_react.default.createElement("span", null, group.title), /* @__PURE__ */ import_react.default.createElement(Progress, { done: group.done, total: group.total })),
    /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted", style: { padding: "0 14px 6px" } }, M01_GROUP_HELP[group.id] || ""),
    /* @__PURE__ */ import_react.default.createElement("ul", { className: "rqa-list" }, group.items.map((item) => {
      const missingNewTestpoint = item.targetType === "testpoint" && /^M01-TP-(19|20|21|22)$/.test(item.id) && !item.done;
      const canOpen = item.targetType !== "decision" && item.targetType !== "module" && !missingNewTestpoint;
      return /* @__PURE__ */ import_react.default.createElement("li", { key: item.id + item.detail }, /* @__PURE__ */ import_react.default.createElement("span", { className: item.done ? "rqa-good" : "rqa-warn" }, item.done ? "\u2713" : "\u25CB"), canOpen ? /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-link rqa-mono", onClick: () => onOpen(item.targetType, item.targetId) }, item.id) : /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-mono" }, item.id), /* @__PURE__ */ import_react.default.createElement("span", null, " ", item.label), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, " \xB7 ", item.detail));
    }))
  );
}
function M01View({ checklist, onOpen }) {
  if (!checklist) return /* @__PURE__ */ import_react.default.createElement(Loading, null);
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-stack" }, /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "M01 \u6CBB\u7406\u6E05\u5355"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, "\u5B8C\u6210 ", checklist.totals.done, "/", checklist.totals.tasks, "\uFF0C\u5269\u4F59 ", checklist.totals.remaining)), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-muted", style: { padding: "10px 14px 0" } }, "\u201C2/17\u201D\u8868\u793A 17 \u4E2A\u6848\u4F8B\u91CC\u53EA\u6709 2 \u4E2A\u5DF2\u5173\u8054\u6D4B\u8BD5\u70B9\uFF0C\u4E0D\u662F\u901A\u8FC7\u7387\uFF1B\u62EC\u53F7\u5185\u662F\u5DF2\u5B8C\u6210/\u603B\u6570\u3002"), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-m01-groups" }, checklist.groups.map((group) => /* @__PURE__ */ import_react.default.createElement(M01Group, { key: group.id, group, onOpen })))));
}
function ReportView({ report }) {
  const [copied, setCopied] = (0, import_react.useState)(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(report || "");
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return /* @__PURE__ */ import_react.default.createElement("section", { className: "rqa-card" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-card-head" }, /* @__PURE__ */ import_react.default.createElement("h3", null, "\u6A21\u5757\u8D28\u91CF\u62A5\u544A"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: copy }, copied ? "\u5DF2\u590D\u5236" : "\u590D\u5236 Markdown")), /* @__PURE__ */ import_react.default.createElement("pre", { className: "rqa-pre rqa-report" }, report || "\u6CA1\u6709\u62A5\u544A\u5185\u5BB9"));
}
function RwaQaIcon({ size = 16 }) {
  return /* @__PURE__ */ import_react.default.createElement(
    "svg",
    {
      "data-dsh-panel-entry": "rwa-qa",
      viewBox: "0 0 16 16",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: "1.3",
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true"
    },
    /* @__PURE__ */ import_react.default.createElement("rect", { x: "2", y: "2.5", width: "12", height: "11", rx: "1.5" }),
    /* @__PURE__ */ import_react.default.createElement("path", { d: "M5 6.2l1.2 1.2L8 5.4M5 10.2l1.2 1.2L8 9.4M9.2 6.4h2.2M9.2 10.4h2.2" })
  );
}
var ErrorBoundary = class extends import_react.default.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-root" }, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-error", style: { margin: 20 } }, "\u5DE5\u4F5C\u53F0\u6E32\u67D3\u5931\u8D25\uFF1A", this.state.error.message));
    }
    return this.props.children;
  }
};
function Workbench() {
  const initial = (0, import_react.useMemo)(() => readHash(), []);
  const [snapshot, setSnapshot] = (0, import_react.useState)(null);
  const [module2, setModule] = (0, import_react.useState)(initial.module || "");
  const [tab, setTab] = (0, import_react.useState)(normalizeTab(initial.tab));
  const [q, setQ] = (0, import_react.useState)(initial.q || "");
  const [status, setStatus] = (0, import_react.useState)(initial.status || "");
  const [priority, setPriority] = (0, import_react.useState)(initial.priority || "");
  const [dimension, setDimension] = (0, import_react.useState)(initial.dimension || "");
  const [sort, setSort] = (0, import_react.useState)(initial.sort || "updatedAt");
  const [page, setPage] = (0, import_react.useState)(initial.page || 0);
  const [data, setData] = (0, import_react.useState)({ items: [], total: 0 });
  const [trace, setTrace] = (0, import_react.useState)(null);
  const [ops, setOps] = (0, import_react.useState)(null);
  const [batch, setBatch] = (0, import_react.useState)(null);
  const [batches, setBatches] = (0, import_react.useState)([]);
  const [assetTab, setAssetTab] = (0, import_react.useState)(ASSET_TABS.some(([key]) => key === initial.tab) ? initial.tab : "cases");
  const [changes, setChanges] = (0, import_react.useState)({ items: [] });
  const [executions, setExecutions] = (0, import_react.useState)({ items: [] });
  const [quality, setQuality] = (0, import_react.useState)(null);
  const [assistantOpen, setAssistantOpen] = (0, import_react.useState)(false);
  const [assistantPrompt, setAssistantPrompt] = (0, import_react.useState)("");
  const [assistantBusy, setAssistantBusy] = (0, import_react.useState)(false);
  const [assistantRequests, setAssistantRequests] = (0, import_react.useState)([]);
  const [governance, setGovernance] = (0, import_react.useState)(null);
  const [checklist, setChecklist] = (0, import_react.useState)(null);
  const [report, setReport] = (0, import_react.useState)("");
  const [detail, setDetail] = (0, import_react.useState)(null);
  const [editing, setEditing] = (0, import_react.useState)(false);
  const [proposals, setProposals] = (0, import_react.useState)([]);
  const [confirmation, setConfirmation] = (0, import_react.useState)(null);
  const [confirmNote, setConfirmNote] = (0, import_react.useState)("");
  const [confirmBusy, setConfirmBusy] = (0, import_react.useState)(false);
  const [writeBusy, setWriteBusy] = (0, import_react.useState)(false);
  const [notice, setNotice] = (0, import_react.useState)("");
  const [loading, setLoading] = (0, import_react.useState)(true);
  const [error, setError] = (0, import_react.useState)("");
  const [copied, setCopied] = (0, import_react.useState)(false);
  const openDetail = (0, import_react.useCallback)(async (type, id) => {
    if (!type || type === "module" || type === "decision" || !id) return;
    setEditing(false);
    try {
      setDetail(await getJson("/entity?type=" + encodeURIComponent(type) + "&id=" + encodeURIComponent(id)));
    } catch (err) {
      setError(err.message);
    }
  }, []);
  const loadSnapshot = (0, import_react.useCallback)(async () => {
    setLoading(true);
    setError("");
    try {
      setSnapshot(await getJson("/snapshot" + moduleQuery(module2)));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [module2]);
  const loadGovernance = (0, import_react.useCallback)(async () => {
    try {
      setGovernance(await getJson("/governance" + moduleQuery(module2)));
    } catch (err) {
      setError(err.message);
    }
  }, [module2]);
  const loadTab = (0, import_react.useCallback)(async () => {
    setError("");
    try {
      if (["requirements", "testpoints", "cases"].includes(tab)) {
        const path = tab === "requirements" ? "/requirements" : tab === "testpoints" ? "/testpoints" : "/cases";
        const result = await getJson(path + listQuery({ module: module2, q, status, priority, dimension, sort, page }));
        setData({ items: result.items || [], total: result.total || 0 });
      }
      if (tab === "ops" || tab === "tasks" || tab === "start") {
        setOps(await getJson("/ops"));
        const batchData = await getJson("/assistant/test-batches");
        setBatches(batchData.items || []);
        setBatch((batchData.items || [])[0] || null);
      }
      if (tab === "reports") {
        setExecutions(await getJson("/executions"));
        setQuality(await getJson("/quality"));
      }
      if (tab === "changes") {
        setChanges(await getJson("/changes"));
        setProposals((await getJson("/proposals?status=PROPOSED")).items || []);
      }
      if (tab === "executions") setExecutions(await getJson("/executions"));
      if (tab === "quality") setQuality(await getJson("/quality"));
      if (tab === "trace") setTrace(await getJson("/trace" + moduleQuery(module2)));
      if (tab === "gaps" || tab === "governance") {
        if (!governance) await loadGovernance();
      }
      if (tab === "m01") setChecklist(await getJson("/m01-checklist"));
      if (tab === "proposals") setProposals((await getJson("/proposals?status=PROPOSED")).items || []);
      if (tab === "report") setReport((await getJson("/report" + moduleQuery(module2))).markdown || "");
    } catch (err) {
      setError(err.message);
    }
  }, [tab, module2, q, status, priority, dimension, sort, page, governance, loadGovernance]);
  (0, import_react.useEffect)(() => {
    loadSnapshot();
  }, [loadSnapshot]);
  (0, import_react.useEffect)(() => {
    loadGovernance();
  }, [loadGovernance]);
  (0, import_react.useEffect)(() => {
    loadTab();
  }, [loadTab]);
  (0, import_react.useEffect)(() => {
    if (!batch || !["QUEUED", "RUNNING", "PAUSED", "INTERRUPTED"].includes(batch.status)) return void 0;
    const timer = window.setInterval(async () => {
      try {
        const data2 = await getJson("/assistant/test-batches/" + batch.requestId);
        setBatch(data2.batch);
      } catch {
      }
    }, 2e3);
    return () => window.clearInterval(timer);
  }, [batch && batch.requestId, batch && batch.status]);
  (0, import_react.useEffect)(() => {
    if (initial.id) {
      const type = entityTypeFromId(initial.id);
      if (type) openDetail(type, initial.id);
    }
  }, [initial.id, openDetail]);
  (0, import_react.useEffect)(() => {
    writeHash({
      module: module2,
      tab,
      q,
      status,
      priority,
      dimension,
      sort,
      page,
      id: detail && detail.entity ? detail.entity.id : ""
    });
  }, [module2, tab, q, status, priority, dimension, sort, page, detail]);
  const refreshAfterWrite = (0, import_react.useCallback)(async (type, id, message) => {
    setNotice(message || "\u5DF2\u4FDD\u5B58");
    setEditing(false);
    await loadSnapshot();
    await loadGovernance();
    if (type && id) await openDetail(type, id);
    if (tab === "proposals") {
      try {
        setProposals((await getJson("/proposals?status=PROPOSED")).items || []);
      } catch {
      }
    }
    await loadTab();
  }, [loadSnapshot, loadGovernance, openDetail, tab, loadTab]);
  const handleSaved = (0, import_react.useCallback)(async (data2, type) => {
    const entity = data2.case || data2.testpoint || data2.requirement;
    if (entity) await refreshAfterWrite(type, entity.id, "\u5DF2\u4FDD\u5B58\u4E3A " + entity.status + "\uFF08\u672A\u6279\u51C6\uFF09");
  }, [refreshAfterWrite]);
  const handleReview = (0, import_react.useCallback)(async () => {
    if (!detail || !detail.entity) return;
    const type = detail.type;
    if (!["testpoint", "case"].includes(type)) return;
    setWriteBusy(true);
    setNotice("");
    try {
      const collection = type === "case" ? "cases" : "testpoints";
      await writeJson("/" + collection + "/" + detail.entity.id + "/review", "POST", {
        expectedVersion: detail.entity.version || 1,
        note: "workbench review"
      });
      await refreshAfterWrite(type, detail.entity.id, "\u5DF2\u63D0\u4EA4\u590D\u6838\uFF08REVIEWED\uFF09");
    } catch (err) {
      setNotice(err.code === "QA_CASE_INCOMPLETE" || err.code === "QA_TESTPOINT_INCOMPLETE" ? "\u5B57\u6BB5\u8FD8\u4E0D\u5B8C\u6574\uFF0C\u4E0D\u80FD\u63D0\u4EA4\u590D\u6838\uFF1A" + err.message : err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [detail, refreshAfterWrite]);
  const openConfirm = (0, import_react.useCallback)(async () => {
    if (!detail || !detail.entity) return;
    setNotice("");
    try {
      const data2 = await writeJson("/confirmations/issue", "POST", {
        targetType: detail.type,
        targetId: detail.entity.id,
        version: detail.entity.version || 1
      });
      setConfirmation(data2.confirmation);
      setConfirmNote("");
    } catch (err) {
      setNotice(err.message);
    }
  }, [detail]);
  const doConfirm = (0, import_react.useCallback)(async () => {
    if (!confirmation) return;
    setConfirmBusy(true);
    setNotice("");
    try {
      await writeJson("/confirmations/confirm", "POST", {
        token: confirmation.token,
        note: confirmNote
      });
      if (confirmation.targetType === "baseline") {
        setConfirmation(null);
        await loadTab();
        await loadSnapshot();
        setNotice("\u5DF2\u672C\u4EBA\u6279\u51C6\uFF0C\u751F\u6210\u4E0D\u53EF\u53D8 Approved Baseline");
      } else {
        const type = detail ? detail.type : confirmation.targetType;
        const id = detail && detail.entity ? detail.entity.id : confirmation.targetId;
        setConfirmation(null);
        await refreshAfterWrite(type, id, "\u5DF2\u672C\u4EBA\u786E\u8BA4\u5E76\u5199\u5165 APPROVED");
      }
    } catch (err) {
      setNotice(err.code === "QA_CONFIRMATION_STALE" ? "\u5185\u5BB9\u6216\u7248\u672C\u5DF2\u53D8\u5316\uFF0C\u4EE4\u724C\u5931\u6548\uFF1B\u8BF7\u91CD\u65B0\u53D1\u8D77\u786E\u8BA4" : err.message);
    } finally {
      setConfirmBusy(false);
    }
  }, [confirmation, confirmNote, detail, refreshAfterWrite]);
  const handleApproveBaseline = (0, import_react.useCallback)(async (baselineArg) => {
    const baseline = baselineArg || ops && ops.latestBaseline;
    if (!baseline) return;
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/confirmations/issue", "POST", {
        targetType: "baseline",
        targetId: baseline.baselineId,
        version: baseline.version || 1
      });
      setConfirmation(data2.confirmation);
      setConfirmNote("");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [ops]);
  const handleScanChanges = (0, import_react.useCallback)(async () => {
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/changes/scan", "POST", {});
      await loadTab();
      setNotice("\u53D8\u66F4\u5206\u6790\u5B8C\u6210\uFF1A\u65B0\u589E " + (data2.created || []).length + " \u6761\u8BB0\u5F55");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [loadTab]);
  const handleSelectBatch = (0, import_react.useCallback)(async (id) => {
    if (!id) return;
    try {
      const data2 = await getJson("/assistant/test-batches/" + id);
      setBatch(data2.batch);
    } catch (err) {
      setNotice(err.message);
    }
  }, []);
  const handleCreateBatch = (0, import_react.useCallback)(async (mode, prompt) => {
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/ai/test-tasks", "POST", { module: module2 || "M01", mode, prompt: prompt || "" });
      setBatch(data2.batch);
      setBatches((current) => [data2.batch, ...current.filter((item) => item.requestId !== data2.batch.requestId)]);
      setNotice("\u6D4B\u8BD5\u8BA1\u5212\u5DF2\u751F\u6210\uFF0C\u8BF7\u786E\u8BA4\u540E\u5F00\u59CB");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [module2]);
  const handleConfirmBatch = (0, import_react.useCallback)(async () => {
    if (!batch) return;
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/assistant/test-batches/" + batch.requestId + "/confirm", "POST", {});
      setBatch(data2.batch);
      setBatches((current) => current.map((item) => item.requestId === data2.batch.requestId ? data2.batch : item));
      setNotice("\u6279\u6B21\u5DF2\u786E\u8BA4\uFF0C\u5C06\u81EA\u52A8\u6267\u884C\u5168\u90E8\u9009\u4E2D\u6848\u4F8B");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [batch]);
  const handleBatchAction = (0, import_react.useCallback)(async (action) => {
    if (!batch) return;
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/assistant/test-batches/" + batch.requestId + "/" + action, "POST", {});
      setBatch(data2.batch);
      setNotice(action === "pause" ? "\u5DF2\u8BF7\u6C42\u6682\u505C" : action === "resume" ? "\u5DF2\u7EE7\u7EED\u6267\u884C" : action === "cancel" ? "\u5DF2\u53D6\u6D88" : "\u5DF2\u91CD\u8BD5\u5931\u8D25\u9879");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [batch]);
  const handleRunExecution = (0, import_react.useCallback)(async (caseId) => {
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/executions/run", "POST", { caseId });
      await loadTab();
      await loadSnapshot();
      const run = data2.execution && data2.execution.run;
      if (run) {
        setNotice(run.status === "PASS" ? "\u6267\u884C\u901A\u8FC7\uFF1A" + run.runId : run.status === "BLOCKED" ? "\u6682\u65F6\u65E0\u6CD5\u6267\u884C\uFF1A" + (run.note || "\u73AF\u5883\u4E0D\u6EE1\u8DB3") : "\u6267\u884C\u5B8C\u6210\uFF1A" + labelOf(run.status) + " \xB7 " + run.runId);
      } else {
        setNotice("\u6267\u884C\u5DF2\u8FD4\u56DE\uFF0C\u8BF7\u5237\u65B0\u67E5\u770B\u7ED3\u679C");
      }
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [loadTab, loadSnapshot]);
  const executeAssistantRequest = (0, import_react.useCallback)(async (request) => {
    setAssistantBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/assistant/test-requests/" + request.requestId + "/execute", "POST", {});
      setAssistantRequests((current) => current.map((item) => item.requestId === request.requestId ? data2.request : item));
      await loadTab();
      await loadSnapshot();
      setNotice("\u52A9\u624B\u6267\u884C\u5B8C\u6210\uFF1A" + labelOf(data2.request.executionStatus));
    } catch (err) {
      setNotice(err.message);
    } finally {
      setAssistantBusy(false);
    }
  }, [loadTab, loadSnapshot]);
  const submitAssistant = (0, import_react.useCallback)(async () => {
    if (!assistantPrompt.trim()) return;
    setAssistantBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/assistant/test-requests", "POST", {
        prompt: assistantPrompt,
        module: module2 || void 0
      });
      setAssistantRequests((current) => [data2.request, ...current]);
      setAssistantPrompt("");
      setNotice("AI \u5DF2\u751F\u6210\u6D4B\u8BD5\u65B9\u6848\uFF1B\u6267\u884C\u524D\u4F1A\u68C0\u67E5\u6B63\u5F0F\u7248\u672C\u548C\u73AF\u5883\u6761\u4EF6\u3002");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setAssistantBusy(false);
    }
  }, [assistantPrompt, module2]);
  const handleCreateBaseline = (0, import_react.useCallback)(async () => {
    setWriteBusy(true);
    setNotice("");
    try {
      const data2 = await writeJson("/baselines/candidate", "POST", {
        module: module2 || "M01",
        label: (module2 || "M01") + " candidate baseline"
      });
      await loadTab();
      await loadSnapshot();
      setNotice("\u5DF2\u751F\u6210 Candidate Baseline\uFF1A" + data2.baseline.baselineId + "\uFF08\u4ECD\u672A\u6279\u51C6\uFF09");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [module2, loadTab, loadSnapshot]);
  const handleGovernanceAction = (0, import_react.useCallback)(async (task, action) => {
    setWriteBusy(true);
    setNotice("");
    try {
      await writeJson("/governance-tasks/" + task.taskId + "/" + action, "POST", {
        expectedVersion: task.version,
        note: action === "transfer" ? "\u8F6C\u4EBA\u5DE5\u5904\u7406" : "AI Ops \u6CBB\u7406\u64CD\u4F5C"
      });
      await loadTab();
      await loadSnapshot();
      setNotice(action === "close" ? "\u6CBB\u7406\u4EFB\u52A1\u5DF2\u5173\u95ED\uFF1B\u5173\u95ED\u524D\u8D28\u91CF\u95E8\u7981\u5DF2\u901A\u8FC7" : action === "transfer" ? "\u5DF2\u8F6C\u4EBA\u5DE5\u5904\u7406" : "\u5DF2\u91CD\u626B");
    } catch (err) {
      setNotice(err.code === "QA_GOVERNANCE_GATE_FAILED" ? "\u5173\u95ED\u524D\u8D28\u91CF\u95E8\u7981\u672A\u901A\u8FC7\uFF0C\u4EFB\u52A1\u4ECD\u4FDD\u6301\u5728 REVIEW" : err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [loadTab, loadSnapshot]);
  const handleProposal = (0, import_react.useCallback)(async (proposal, action) => {
    setWriteBusy(true);
    setNotice("");
    try {
      await writeJson("/proposals/" + proposal.proposalId + "/" + action, "POST", { note: "workbench " + action });
      await refreshAfterWrite("", "", action === "apply" ? "\u5EFA\u8BAE\u5DF2\u5E94\u7528\uFF08\u672A\u6279\u51C6\uFF1B\u5982\u9700\u590D\u6838\u8BF7\u70B9\u201C\u63D0\u4EA4\u590D\u6838\u201D\uFF09" : "\u5EFA\u8BAE\u5DF2\u62D2\u7EDD");
    } catch (err) {
      setNotice(err.message);
    } finally {
      setWriteBusy(false);
    }
  }, [refreshAfterWrite]);
  const modules = snapshot && snapshot.modules || [];
  const title = module2 ? (modules.find((item) => item.id === module2) || {}).name || module2 : "\u5168\u90E8\u6A21\u5757";
  const tasks = governance && governance.tasks || [];
  const activeSection = sectionOfTab(tab);
  const goSection = (key) => {
    if (key === "home") setTab("ops");
    else if (key === "start") setTab("start");
    else if (key === "changes") setTab("changes");
    else if (key === "scope") setTab("scope");
    else if (key === "issues") setTab("issues");
    else if (key === "reports") setTab("reports");
    else if (key === "settings") setTab("settings");
    else setTab(key);
    setPage(0);
  };
  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-root" }, /* @__PURE__ */ import_react.default.createElement("style", null, CSS), /* @__PURE__ */ import_react.default.createElement("header", { className: "rqa-head" }, /* @__PURE__ */ import_react.default.createElement("div", null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-kicker" }, "RWA INTELLIGENT QA MANAGER \xB7 AI SUPERVISED"), /* @__PURE__ */ import_react.default.createElement("h2", null, "AI \u667A\u80FD\u6D4B\u8BD5\u5DE5\u4F5C\u53F0 ", /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-muted" }, title))), /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-actions" }, /* @__PURE__ */ import_react.default.createElement(
    "input",
    {
      className: "rqa-input",
      value: q,
      onChange: (event) => {
        setQ(event.target.value);
        setPage(0);
      },
      onKeyDown: (event) => {
        if (event.key === "Enter" && q.trim()) {
          setStatus("");
          setPriority("");
          setDimension("");
          setTab("cases");
          setAssetTab("cases");
          setPage(0);
        }
      },
      placeholder: "\u641C\u7D22 ID/\u6807\u9898\uFF0CEnter \u67E5\u6848\u4F8B"
    }
  ), /* @__PURE__ */ import_react.default.createElement("select", { className: "rqa-select", value: module2, onChange: (event) => {
    setModule(event.target.value);
    setPage(0);
  } }, /* @__PURE__ */ import_react.default.createElement("option", { value: "" }, "\u5168\u90E8\u6A21\u5757"), modules.map((item) => /* @__PURE__ */ import_react.default.createElement("option", { key: item.id, value: item.id }, item.id, " ", item.name))), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: copyLink }, copied ? "\u5DF2\u590D\u5236" : "\u590D\u5236\u94FE\u63A5"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: () => {
    setQ("");
    setStatus("");
    setPriority("");
    setDimension("");
    setModule("");
    setPage(0);
  } }, "\u6E05\u7A7A\u7B5B\u9009"), /* @__PURE__ */ import_react.default.createElement("button", { type: "button", className: "rqa-btn", onClick: () => {
    loadSnapshot();
    loadGovernance();
    loadTab();
  } }, "\u5237\u65B0"), /* @__PURE__ */ import_react.default.createElement("span", { className: "rqa-badge" }, "\u53EA\u8BFB"))), /* @__PURE__ */ import_react.default.createElement("nav", { className: "rqa-tabs" }, SECTIONS.map(([key, label]) => /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      key,
      className: "rqa-tab" + (activeSection === key ? " on" : ""),
      onClick: () => goSection(key)
    },
    label
  ))), activeSection === "assets" ? /* @__PURE__ */ import_react.default.createElement("nav", { className: "rqa-subtabs" }, ASSET_TABS.map(([key, label]) => /* @__PURE__ */ import_react.default.createElement(
    "button",
    {
      type: "button",
      key,
      className: "rqa-subtab" + (tab === key ? " on" : ""),
      onClick: () => {
        setAssetTab(key);
        setTab(key);
        setPage(0);
      }
    },
    label
  ))) : null, /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-body" }, error ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-error" }, error) : null, notice ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, notice) : null, q.trim() && !["requirements", "testpoints", "cases"].includes(tab) ? /* @__PURE__ */ import_react.default.createElement("div", { className: "rqa-hint" }, "\u641C\u7D22\u53EA\u4F5C\u7528\u4E8E\u9700\u6C42/\u6D4B\u8BD5\u70B9/\u6848\u4F8B\u5217\u8868\u3002\u6309 Enter \u8DF3\u5230\u300C\u6848\u4F8B\u300D\uFF0C\u6216\u5148\u70B9\u4E0A\u65B9\u5217\u8868\u9875\u7B7E\uFF1B\u5F53\u524D\u53EA\u770B\u201C", SECTIONS.find(([key]) => key === activeSection)?.[1], "\u201D\u3002") : null, loading ? /* @__PURE__ */ import_react.default.createElement(Loading, null) : null, !loading && snapshot ? /* @__PURE__ */ import_react.default.createElement(import_react.default.Fragment, null, ["requirements", "testpoints", "cases"].includes(tab) ? /* @__PURE__ */ import_react.default.createElement(
    FilterBar,
    {
      tab,
      q,
      setQ,
      status,
      setStatus,
      priority,
      setPriority,
      dimension,
      setDimension,
      sort,
      setSort,
      total: data.total,
      page,
      setPage
    }
  ) : null, tab === "ops" ? /* @__PURE__ */ import_react.default.createElement(OpsView, { module: module2, ops, onOpen: openDetail, onGovernanceAction: handleGovernanceAction, onCreateBaseline: handleCreateBaseline, onApproveBaseline: () => handleApproveBaseline(), onGoTasks: () => goSection("tasks"), batch, batches, onCreateBatch: handleCreateBatch, onConfirmBatch: handleConfirmBatch, onBatchAction: handleBatchAction, onSelectBatch: handleSelectBatch, busy: writeBusy }) : null, tab === "start" ? /* @__PURE__ */ import_react.default.createElement(StartCheckPage, { module: module2, batch, batches, onCreateBatch: handleCreateBatch, onConfirmBatch: handleConfirmBatch, onBatchAction: handleBatchAction, onSelectBatch: handleSelectBatch, busy: writeBusy }) : null, tab === "scope" ? /* @__PURE__ */ import_react.default.createElement(ScopeWorkspace, { module: module2 }) : null, tab === "issues" ? /* @__PURE__ */ import_react.default.createElement(IssuesPage, null) : null, tab === "reports" ? /* @__PURE__ */ import_react.default.createElement(ReportsPage, { executions, quality, onApproveBaseline: handleApproveBaseline, onOpen: openDetail, onRun: handleRunExecution, busy: writeBusy }) : null, tab === "settings" ? /* @__PURE__ */ import_react.default.createElement(SettingsPage, null) : null, tab === "tasks" ? /* @__PURE__ */ import_react.default.createElement(TasksPage, { ops, onGovernanceAction: handleGovernanceAction, onOpen: openDetail, busy: writeBusy }) : null, tab === "changes" ? /* @__PURE__ */ import_react.default.createElement(ChangesPage, { changes: changes.items || [], proposals, onApply: (proposal) => handleProposal(proposal, "apply"), onReject: (proposal) => handleProposal(proposal, "reject"), onOpen: openDetail, onScan: handleScanChanges, busy: writeBusy }) : null, tab === "executions" ? /* @__PURE__ */ import_react.default.createElement(ExecutionsPage, { executions, onRun: handleRunExecution, busy: writeBusy }) : null, tab === "quality" ? /* @__PURE__ */ import_react.default.createElement(QualityPage, { quality, onApproveBaseline: handleApproveBaseline, onOpen: openDetail, busy: writeBusy }) : null, tab === "overview" ? /* @__PURE__ */ import_react.default.createElement(Overview, { snapshot, governance, onModule: (id) => {
    setModule(id);
    setTab("overview");
  } }) : null, tab === "requirements" ? /* @__PURE__ */ import_react.default.createElement(RequirementsTable, { items: data.items, onOpen: openDetail }) : null, tab === "testpoints" ? /* @__PURE__ */ import_react.default.createElement(TestpointsTable, { items: data.items, onOpen: openDetail }) : null, tab === "cases" ? /* @__PURE__ */ import_react.default.createElement(CasesTable, { items: data.items, onOpen: openDetail }) : null, tab === "trace" ? /* @__PURE__ */ import_react.default.createElement(TraceTable, { trace, onOpen: openDetail }) : null, tab === "gaps" ? /* @__PURE__ */ import_react.default.createElement(GapsView, { governance, onOpen: openDetail }) : null, tab === "governance" ? /* @__PURE__ */ import_react.default.createElement(GovernanceView, { governance, onOpen: openDetail }) : null, tab === "m01" ? /* @__PURE__ */ import_react.default.createElement(M01View, { checklist, onOpen: openDetail }) : null, tab === "proposals" ? /* @__PURE__ */ import_react.default.createElement(
    ProposalsView,
    {
      proposals,
      onApply: (proposal) => handleProposal(proposal, "apply"),
      onReject: (proposal) => handleProposal(proposal, "reject"),
      onOpen: openDetail,
      busy: writeBusy
    }
  ) : null, tab === "report" ? /* @__PURE__ */ import_react.default.createElement(ReportView, { report }) : null, ["requirements", "testpoints", "cases"].includes(tab) && !data.items.length ? /* @__PURE__ */ import_react.default.createElement(Empty, null, "\u5F53\u524D\u7B5B\u9009\u6CA1\u6709\u6570\u636E\u3002") : null) : null), /* @__PURE__ */ import_react.default.createElement(
    Detail,
    {
      detail,
      tasks,
      onClose: () => setDetail(null),
      onPick: openDetail,
      onEdit: detail ? () => setEditing(true) : null,
      onReview: detail && ["testpoint", "case"].includes(detail.type) && ["PROPOSED", "REVIEWED"].includes(detail.entity.status) ? handleReview : null,
      onConfirm: detail && (detail.entity.status === "REVIEWED" || ["APPROVED", "AUTOMATED"].includes(detail.entity.status) && detail.entity.confirmationStatus !== "CONFIRMED") ? openConfirm : null,
      busy: writeBusy
    }
  ), editing && detail ? /* @__PURE__ */ import_react.default.createElement(EditDrawer, { detail, onClose: () => setEditing(false), onSaved: handleSaved }) : null, /* @__PURE__ */ import_react.default.createElement(
    AssistantPanel,
    {
      open: assistantOpen,
      setOpen: setAssistantOpen,
      prompt: assistantPrompt,
      setPrompt: setAssistantPrompt,
      requests: assistantRequests,
      onSubmit: submitAssistant,
      onExecute: executeAssistantRequest,
      busy: assistantBusy
    }
  ), /* @__PURE__ */ import_react.default.createElement(
    ConfirmDialog,
    {
      confirmation,
      note: confirmNote,
      setNote: setConfirmNote,
      onClose: () => setConfirmation(null),
      onConfirm: doConfirm,
      busy: confirmBusy
    }
  ));
}
function RwaQaWorkbench() {
  return /* @__PURE__ */ import_react.default.createElement(ErrorBoundary, null, /* @__PURE__ */ import_react.default.createElement(Workbench, null));
}
var CSS = `
.rqa-root { display:flex; flex-direction:column; height:100%; min-height:0; background:var(--dsw-alias-bg-base); color:var(--dsw-alias-label-primary); }
.rqa-head { display:flex; align-items:flex-end; justify-content:space-between; gap:16px; padding:18px 22px 12px; border-bottom:1px solid var(--dsw-alias-border-l1); flex-wrap:wrap; }
.rqa-kicker { font-size:10px; letter-spacing:.12em; color:var(--dsw-alias-label-secondary); }
.rqa-head h2 { margin:4px 0 0; font-size:18px; font-weight:600; }
.rqa-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.rqa-select, .rqa-btn, .rqa-input { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l1); border-radius:7px; padding:6px 10px; font-size:12px; }
.rqa-input { min-width:220px; }
.rqa-btn { cursor:pointer; }
.rqa-btn:hover { border-color:var(--dsw-alias-border-l2); }
.rqa-btn:disabled { opacity:.45; cursor:default; }
.rqa-badge { font-size:11px; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; padding:3px 8px; color:var(--dsw-alias-label-secondary); }
.rqa-tabs { display:flex; gap:2px; padding:0 18px; border-bottom:1px solid var(--dsw-alias-border-l1); overflow-x:auto; }
.rqa-subtabs { display:flex; gap:4px; padding:8px 22px 0; border-bottom:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-base); }
.rqa-subtab { border:0; background:transparent; color:var(--dsw-alias-label-secondary); padding:6px 10px; font-size:12px; cursor:pointer; border-bottom:2px solid transparent; }
.rqa-subtab.on { color:var(--dsw-alias-brand-primary); border-bottom-color:var(--dsw-alias-brand-primary); }
.rqa-btn.on { color:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); }
.rqa-assistant-toggle { position:fixed; right:22px; bottom:18px; z-index:60; border:1px solid var(--dsw-alias-brand-primary); background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-brand-primary); border-radius:999px; padding:8px 14px; font-size:12px; cursor:pointer; box-shadow:0 4px 16px rgba(0,0,0,.15); }
.rqa-assistant { position:fixed; right:20px; bottom:18px; z-index:60; width:min(420px,92vw); max-height:70vh; display:flex; flex-direction:column; background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:12px; box-shadow:0 10px 36px rgba(0,0,0,.22); overflow:hidden; }
.rqa-assistant-body { padding:12px 14px; overflow:auto; display:flex; flex-direction:column; gap:8px; }
.rqa-assistant-request { border-top:1px solid var(--dsw-alias-border-l1); padding-top:8px; font-size:12px; line-height:1.5; }
.rqa-scope { display:grid; grid-template-columns:260px minmax(0,1fr) 340px; gap:14px; align-items:start; }
.rqa-scope-tree, .rqa-scope-detail, .rqa-scope-ai { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:12px; padding:12px 14px; min-width:0; }
.rqa-scope-tree { max-height:calc(100vh - 210px); overflow:auto; }
.rqa-scope-ai { max-height:calc(100vh - 210px); overflow:auto; display:flex; flex-direction:column; gap:8px; }
.rqa-scope-group { display:flex; flex-direction:column; gap:2px; margin-bottom:8px; }
.rqa-scope-item { display:flex; justify-content:space-between; align-items:center; gap:8px; border:0; background:transparent; color:var(--dsw-alias-label-primary); padding:7px 8px; border-radius:7px; text-align:left; font-size:12px; cursor:pointer; }
.rqa-scope-item:hover { background:var(--dsw-alias-bg-layer-2); }
.rqa-scope-item.on { background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-brand-primary); }
.rqa-scope-child { padding-left:20px; font-size:11px; color:var(--dsw-alias-label-secondary); }
.rqa-scope-fields { display:flex; flex-direction:column; gap:2px; margin-top:10px; }
.rqa-scope-field { display:grid; grid-template-columns:110px minmax(0,1fr); gap:10px; padding:7px 0; border-top:1px solid var(--dsw-alias-border-l1); }
.rqa-scope-label { font-size:12px; color:var(--dsw-alias-label-secondary); }
.rqa-scope-value { font-size:12px; line-height:1.6; white-space:pre-wrap; word-break:break-word; }
.rqa-suggestion { display:flex; flex-direction:column; gap:8px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:8px; }
@media (max-width:1200px){ .rqa-scope{grid-template-columns:1fr} .rqa-scope-tree,.rqa-scope-ai{max-height:none} }
.rqa-tab { border:0; background:transparent; color:var(--dsw-alias-label-secondary); padding:10px 12px; font-size:12.5px; cursor:pointer; border-bottom:2px solid transparent; white-space:nowrap; }
.rqa-tab.on { color:var(--dsw-alias-brand-primary); border-bottom-color:var(--dsw-alias-brand-primary); }
.rqa-body { flex:1; min-height:0; overflow:auto; padding:16px 22px 28px; }
.rqa-stack { display:flex; flex-direction:column; gap:14px; }
.rqa-kpis { display:grid; grid-template-columns:repeat(5,minmax(0,1fr)); gap:10px; }
.rqa-ops-grid { display:grid; grid-template-columns:1.2fr 1fr; gap:14px; }
.rqa-ops-baseline { padding:12px 14px; }
.rqa-task-actions { display:flex; gap:6px; flex-wrap:wrap; }
.rqa-batch { margin-top:10px; border-top:1px solid var(--dsw-alias-border-l1); padding-top:10px; display:flex; flex-direction:column; gap:8px; }
.rqa-batch-head { display:flex; justify-content:space-between; align-items:center; gap:10px; flex-wrap:wrap; }
.rqa-batch-head .rqa-status { margin-left:6px; }
.rqa-batch-details { margin-top:8px; border-top:1px dashed var(--dsw-alias-border-l1); padding-top:6px; }
.rqa-batch-details summary { cursor:pointer; font-size:12px; font-weight:600; color:var(--dsw-alias-label-primary); padding:4px 0; }
.rqa-batch-details .rqa-table { margin-top:6px; }
.rqa-kpi { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:10px; padding:12px 14px; }
.rqa-kpi-value { font-size:24px; font-weight:650; line-height:1.1; }
.rqa-kpi-label { margin-top:5px; font-size:11.5px; color:var(--dsw-alias-label-secondary); }
.rqa-card { background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l1); border-radius:10px; overflow:hidden; }
.rqa-card-head { display:flex; align-items:center; justify-content:space-between; gap:12px; padding:12px 14px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.rqa-card-head h3 { margin:0; font-size:13px; font-weight:600; }
.rqa-table { width:100%; border-collapse:collapse; font-size:12px; }
.rqa-table th { text-align:left; color:var(--dsw-alias-label-secondary); font-weight:500; padding:8px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); position:sticky; top:0; z-index:1; }
.rqa-table td { padding:8px 10px; border-bottom:1px solid var(--dsw-alias-border-l1); vertical-align:top; }
.rqa-table tr:last-child td { border-bottom:0; }
.rqa-click { cursor:pointer; }
.rqa-click:hover td { background:var(--dsw-alias-bg-layer-2); }
.rqa-inner-table { border:1px solid var(--dsw-alias-border-l1); border-radius:8px; }
.rqa-mono { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:11.5px; }
.rqa-muted { color:var(--dsw-alias-label-secondary); font-size:12px; }
.rqa-good { color:var(--dsw-alias-state-success-primary); font-weight:600; }
.rqa-bad, .rqa-warn { color:var(--dsw-alias-state-warn-primary); font-weight:600; }
.rqa-status { display:inline-block; border:1px solid var(--dsw-alias-border-l1); border-radius:999px; padding:1px 7px; font-size:10.5px; white-space:nowrap; }
.rqa-status.rqa-ok { color:var(--dsw-alias-state-success-primary); border-color:var(--dsw-alias-state-success-primary); }
.rqa-status.rqa-warn { color:var(--dsw-alias-state-warn-primary); border-color:var(--dsw-alias-state-warn-primary); }
.rqa-status.rqa-err { color:var(--dsw-alias-state-error-primary); border-color:var(--dsw-alias-state-error-primary); }
.rqa-status.rqa-accent { color:var(--dsw-alias-brand-primary); border-color:var(--dsw-alias-brand-primary); }
.rqa-status.rqa-idle { color:var(--dsw-alias-state-idle-primary); }
.rqa-chips { display:inline-flex; flex-wrap:wrap; gap:4px; }
.rqa-chip { border:1px solid var(--dsw-alias-border-l1); background:var(--dsw-alias-bg-layer-2); color:var(--dsw-alias-label-primary); border-radius:5px; padding:1px 6px; font-size:10.5px; cursor:pointer; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
.rqa-chip:hover { border-color:var(--dsw-alias-brand-primary); }
.rqa-link { border:0; background:transparent; color:var(--dsw-alias-brand-primary); cursor:pointer; padding:0 3px; font-size:12px; }
.rqa-list { margin:0; padding:10px 14px 12px 30px; font-size:12px; line-height:1.7; }
.rqa-list li { margin:2px 0; }
.rqa-empty { padding:34px 16px; text-align:center; color:var(--dsw-alias-label-secondary); font-size:12.5px; }
.rqa-error { margin-bottom:12px; border:1px solid var(--dsw-alias-state-error-primary); color:var(--dsw-alias-state-error-primary); background:var(--dsw-alias-bg-layer-1); border-radius:8px; padding:9px 12px; font-size:12px; }
.rqa-hint { margin-bottom:12px; border:1px solid var(--dsw-alias-state-warn-primary); color:var(--dsw-alias-label-primary); background:var(--dsw-alias-bg-layer-1); border-radius:8px; padding:9px 12px; font-size:12px; line-height:1.6; }
.rqa-pre { margin:0; padding:10px 12px; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); border-radius:8px; font-size:11px; line-height:1.55; overflow:auto; white-space:pre-wrap; }
.rqa-form { display:flex; flex-direction:column; gap:10px; padding-bottom:20px; }
.rqa-field { display:flex; flex-direction:column; gap:5px; font-size:12px; }
.rqa-field > span { color:var(--dsw-alias-label-secondary); }
.rqa-field .rqa-input, .rqa-field .rqa-select, .rqa-field .rqa-textarea { width:100%; box-sizing:border-box; }
.rqa-textarea { background:var(--dsw-alias-bg-layer-1); color:var(--dsw-alias-label-primary); border:1px solid var(--dsw-alias-border-l1); border-radius:7px; padding:8px 10px; font-size:12px; line-height:1.55; resize:vertical; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; }
.rqa-form-actions { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:12px 0; }
.rqa-proposal .rqa-form-actions { padding:10px 14px; }
.rqa-proposal .rqa-card-head { align-items:flex-start; }
.rqa-confirm { width:min(560px,92vw); }
.rqa-report { max-height:calc(100vh - 260px); }
.rqa-filter { display:flex; align-items:center; gap:8px; flex-wrap:wrap; padding:10px 0 12px; }
.rqa-filter .rqa-input { min-width:240px; }
.rqa-spacer { flex:1; }
.rqa-progress { position:relative; height:16px; min-width:120px; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l1); border-radius:999px; overflow:hidden; }
.rqa-progress > div { height:100%; background:var(--dsw-alias-brand-primary); opacity:.55; }
.rqa-progress > span { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:10px; color:var(--dsw-alias-label-primary); }
.rqa-m01-groups { display:flex; flex-direction:column; }
.rqa-m01-group { border-bottom:1px solid var(--dsw-alias-border-l1); }
.rqa-m01-group:last-child { border-bottom:0; }
.rqa-m01-group > summary { display:flex; align-items:center; justify-content:space-between; gap:14px; padding:10px 14px; cursor:pointer; font-size:12.5px; }
.rqa-m01-group > summary::-webkit-details-marker { display:none; }
.rqa-drawer-mask { position:fixed; inset:0; z-index:80; background:rgba(0,0,0,.28); display:flex; justify-content:flex-end; }
.rqa-drawer { width:min(720px,92vw); height:100%; background:var(--dsw-alias-bg-overlay); border-left:1px solid var(--dsw-alias-border-l1); display:flex; flex-direction:column; box-shadow:-12px 0 32px rgba(0,0,0,.18); }
.rqa-drawer-head { display:flex; align-items:flex-start; justify-content:space-between; gap:12px; padding:16px 18px; border-bottom:1px solid var(--dsw-alias-border-l1); }
.rqa-drawer-head h3 { margin:4px 0 0; font-size:15px; }
.rqa-drawer-body { flex:1; min-height:0; overflow:auto; padding:14px 18px 24px; }
.rqa-section { padding:10px 0 12px; border-bottom:1px solid var(--dsw-alias-border-l1); font-size:12.5px; line-height:1.6; }
.rqa-section:last-child { border-bottom:0; }
.rqa-section h4 { margin:0 0 7px; font-size:12px; color:var(--dsw-alias-label-secondary); font-weight:600; }
.rqa-kv { display:grid; grid-template-columns:110px 1fr; gap:8px; padding:2px 0; }
.rqa-kv > span { color:var(--dsw-alias-label-secondary); }
.rqa-kv-grid { display:grid; grid-template-columns:1fr 1fr; gap:4px 16px; }
.rqa-section ul { margin:0; padding-left:18px; }
@media (max-width:1100px){ .rqa-kpis{grid-template-columns:repeat(2,minmax(0,1fr))} .rqa-kv-grid{grid-template-columns:1fr} .rqa-input{min-width:160px} .rqa-ops-grid{grid-template-columns:1fr} }
`;
function apply(ctx) {
  const slots = ctx.slots;
  if (!slots || typeof slots.inject !== "function" || typeof slots.register !== "function") return;
  const disposers = [];
  disposers.push(slots.inject("sidebar.panellist", () => slots.register({
    name: "sidebar.panellist",
    id: "rwa-qa",
    order: 30,
    label: () => "RWA QA"
  }, RwaQaIcon)));
  disposers.push(slots.inject("main", () => slots.register({
    name: "main",
    key: "rwa-qa"
  }, RwaQaWorkbench)));
  const dispose = () => {
    for (const fn of disposers.splice(0)) {
      try {
        fn();
      } catch {
      }
    }
  };
  if (typeof ctx.effect === "function") ctx.effect(() => dispose);
  return dispose;
}

		return module.exports;
	}
});

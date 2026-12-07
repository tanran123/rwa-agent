<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import {
  assistProductGroupWorkflow, assistProductGroupWorkflowResume,
  fetchProductGroupSessionMessages, updateGroupProposalStatus
} from "@/api/product";
import { stageLabel } from "@/components/productGroup/helpers";
import {
  hashText, mergeBatchProposals, stableStringify
} from "@/utils/mappingAgent";
import AssistantHeader from "@/components/product-group/AssistantHeader.vue";
import AssistantRunStrip from "@/components/product-group/AssistantRunStrip.vue";
import AssistantTaskOverview from "@/components/product-group/AssistantTaskOverview.vue";
import AssistantIssues from "@/components/product-group/AssistantIssues.vue";
import AssistantResults from "@/components/product-group/AssistantResults.vue";
import AssistantConversation from "@/components/product-group/AssistantConversation.vue";
import AssistantComposer from "@/components/product-group/AssistantComposer.vue";
import AssistantTaskList from "@/components/mapping/AssistantTaskList.vue";
import AssistantTaskSummary from "@/components/mapping/AssistantTaskSummary.vue";

const props = defineProps({
  version: { type: String, default: "" },
  family: { type: String, default: "" },
  entryIndex: { type: Number, default: -1 },
  exposureClasses: { type: Array, default: () => [] },
  scopeKey: { type: String, default: "default" },
  scopeLabel: { type: String, default: "全部监管目标" },
  groupId: { type: String, default: "" },
  groupLabel: { type: String, default: "" },
  fieldCount: { type: Number, default: 0 },
  focusFields: { type: Array, default: () => [] },
  standardFields: { type: Array, default: () => [] },
  draftMappings: { type: Array, default: () => [] },
  dataStandards: { type: Array, default: () => [] },
  quality: { type: Object, default: () => ({ passed: 0, warning: 0, failed: 0, unchecked: 0 }) },
  progressSummary: { type: Object, default: () => ({}) },
  nextActions: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false },
  rows: { type: Array, default: () => [] },
  issues: { type: Array, default: () => [] },
  allClear: { type: Boolean, default: false },
  issuesEmptyText: { type: String, default: "当前范围没有待处理问题。" },
  counts: { type: Object, default: () => ({}) },
  decisionTotal: { type: Number, default: 0 },
  selectedCount: { type: Number, default: 0 },
  generatedAt: { type: String, default: "" },
  quickActions: { type: Array, default: () => [] },
  baseStatusText: { type: String, default: "就绪" },
  baseStatusTone: { type: String, default: "idle" },
  applied: { type: Boolean, default: false },
  saved: { type: Boolean, default: false },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["apply-proposal", "review", "busy", "action"]);

const messages = ref([]);
const input = ref("");
const bodyRef = ref(null);
const running = ref(false);
const liveAnswer = ref("");
const errorText = ref("");
const intent = ref(null);
const plan = ref([]);
const findings = ref([]);
const diff = ref(null);
const conflicts = ref([]);
const requiresApproval = ref(false);
const lastProposal = ref(null);
const lastPayload = ref(null);
const progress = ref({ active: false, stage: "", message: "", done: 0, total: 0, startedAt: 0, lines: [], unit: "个监管字段" });
const batch = ref(null);
const cursor = ref(0);
const sessionId = ref(readSession());
let controller = null;
let timer = 0;
let runToken = 0;

const sessionStorageKey = computed(() => "rwa-map-chat-session:" + props.scopeKey + ":" + (props.groupId || "all"));
const cacheStorageKey = computed(() => "rwa-map-chat-cache:" + props.scopeKey + ":" + (props.groupId || "all"));
const INTENT_LABELS = {
  answer: "知识问答",
  local_refine: "局部调整",
  global_refine: "整体调整",
  propose: "生成建议",
  review: "质量检查",
  composite: "复合任务"
};
const TASK_LABELS = {
  answer: "知识问答",
  local_refine: "局部调整",
  global_refine: "整体调整",
  propose: "生成建议",
  review: "质量检查",
  composite: "复合任务"
};
function planTaskLabel(task) {
  if (!task) return "";
  if (typeof task === "string") return task;
  return TASK_LABELS[task.type] || task.type || task.label || "任务";
}

function readSession() {
  try {
    const raw = localStorage.getItem("rwa-map-chat-session:" + props.scopeKey + ":" + (props.groupId || "all"));
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    cursor.value = parsed.cursor || 0;
    return parsed.sessionId || "";
  } catch (err) {
    return "";
  }
}
function saveSession(id, nextCursor) {
  if (!id) return;
  sessionId.value = id;
  cursor.value = nextCursor || cursor.value || 0;
  try {
    localStorage.setItem(sessionStorageKey.value, JSON.stringify({ sessionId: id, cursor: cursor.value }));
  } catch (err) { /* 本地会话记不住不影响本次对话 */ }
  saveCache();
}

function saveCache() {
  try {
    localStorage.setItem(cacheStorageKey.value, JSON.stringify({
      messages: messages.value.slice(-30),
      findings: findings.value.slice(-40),
      proposal: lastProposal.value,
      savedAt: Date.now()
    }));
  } catch (err) { /* 缓存失败不影响本次运行 */ }
}

function restoreCache() {
  try {
    const raw = localStorage.getItem(cacheStorageKey.value);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    messages.value = Array.isArray(parsed.messages) ? parsed.messages.slice(-30) : [];
    findings.value = Array.isArray(parsed.findings) ? parsed.findings.slice(-40) : [];
    lastProposal.value = parsed.proposal || null;
    return messages.value.length > 0 || findings.value.length > 0 || !!lastProposal.value;
  } catch (err) {
    return false;
  }
}

async function restoreServerHistory() {
  const activeSession = sessionId.value;
  if (!activeSession) return;
  try {
    const data = await fetchProductGroupSessionMessages(activeSession, 0);
    if (sessionId.value !== activeSession) return;
    const rows = Array.isArray(data && data.messages) ? data.messages : [];
    if (!rows.length) return;
    const restored = rows
      .filter((item) => item && item.text)
      .slice(-30)
      .map((item) => ({
        role: item.role === "user" ? "user" : "assistant",
        text: String(item.text),
        at: Date.parse(String(item.createdAt || "").replace(" ", "T")) || Date.now()
      }));
    if (!messages.value.length) messages.value = restored;
    cursor.value = Number(data && data.cursor) || cursor.value;
  } catch (err) { /* 会话恢复失败时保留本地缓存 */ }
}
function pushMessage(role, text) {
  const value = String(text || "").trim();
  if (!value) return;
  messages.value = messages.value.concat([{ role, text: value, at: Date.now() }]);
}
function historyForModel() {
  return messages.value.slice(-6).map((item) => ({ role: item.role, text: item.text }));
}
function draftDigest() {
  const text = JSON.stringify({ mappings: props.draftMappings || [], fields: props.standardFields || [] });
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return "client:" + (hash >>> 0).toString(16);
}
function resetRunEvents() {
  intent.value = null;
  plan.value = [];
  findings.value = [];
  diff.value = null;
  conflicts.value = [];
  requiresApproval.value = false;
  lastProposal.value = null;
  errorText.value = "";
  progress.value = { active: false, stage: "", message: "", done: 0, total: 0, startedAt: 0, lines: [] };
}
function stop() {
  const state = batch.value;
  runToken += 1;
  if (controller) controller.abort();
  controller = null;
  clearTimeout(timer);
  if (state) {
    if (!state.finishedAt) {
      state.stopped = true;
      state.groups.forEach((group) => {
        if (group.status === "running" || group.status === "pending") group.status = "stopped";
      });
      finalizeBatch();
    } else {
      running.value = false;
      progress.value = { ...progress.value, active: false };
      emit("busy", false);
    }
    return;
  }
  running.value = false;
  progress.value = { ...progress.value, active: false };
  emit("busy", false);
}
function pushProgressLine(text, kind = "") {
  const value = String(text || "").trim();
  if (!value) return;
  const lines = progress.value.lines.slice(-19).concat([{ text: value, kind }]);
  progress.value = { ...progress.value, lines };
}
function applyResult(result) {
  if (!result) return;
  const answer = String(result.message || liveAnswer.value || "").trim();
  if (answer) pushMessage("assistant", answer);
  if (Array.isArray(result.reviewFindings)) findings.value = result.reviewFindings.slice();
  if (Array.isArray(result.conflicts)) conflicts.value = result.conflicts.slice();
  if (result.diff) diff.value = result.diff;
  if (result.proposal) {
    lastProposal.value = result.proposal;
  }
  liveAnswer.value = "";
  progress.value = { ...progress.value, active: false };
  emit("review", result.reviewFindings || []);
  saveCache();
}
function handleWorkflowEvents(alive) {
  const wrap = (fn) => (data) => { if (alive()) fn(data); };
  return {
    status: wrap((data) => {
      const stage = (data && data.stage) || progress.value.stage;
      const message = (data && data.message) || progress.value.message;
      progress.value = {
        ...progress.value,
        active: true,
        stage: stage || "",
        message: message || "",
        done: Number(data && data.done) || progress.value.done,
        total: Number(data && data.total) || progress.value.total
      };
      if (message) pushProgressLine(message);
    }),
    intent: wrap((data) => { intent.value = (data && data.intent) || null; }),
    plan: wrap((data) => { plan.value = (data && data.plan) || []; }),
    token: wrap((data) => { if (data && data.text) liveAnswer.value += data.text; }),
    decision: wrap((data) => {
      const done = Number(data && data.done) || progress.value.done + 1;
      progress.value = { ...progress.value, done, total: Number(data && data.total) || progress.value.total };
      if (data && data.decision && data.decision.targetField) {
        pushProgressLine("已处理 " + data.decision.targetField);
      }
    }),
    field: wrap((data) => { if (data && data.field && data.field.name) pushProgressLine("标准字段 " + data.field.name); }),
    mapping: wrap((data) => { if (data && data.mapping && data.mapping.targetField) pushProgressLine("映射 " + data.mapping.targetField); }),
    dictionary: wrap((data) => { if (data && data.dictionary && data.dictionary.dict_code) pushProgressLine("字典 " + data.dictionary.dict_code); }),
    review: wrap((data) => { if (data && data.finding) findings.value = findings.value.concat([data.finding]); }),
    diff: wrap((data) => { diff.value = (data && data.diff) || null; }),
    proposal: wrap((data) => { if (data && data.proposal) lastProposal.value = data.proposal; }),
    conflict: wrap((data) => { if (data && data.conflict) conflicts.value = conflicts.value.concat([data.conflict]); }),
    approval_required: wrap(() => { requiresApproval.value = true; }),
    session: wrap((data) => { if (data && data.sessionId) saveSession(data.sessionId, data.cursor); }),
    result: wrap((data) => applyResult(data)),
    error: wrap((data) => { errorText.value = (data && (data.message || data.error)) || "助手请求失败"; })
  };
}
async function runRequest(payload, handler, signal, alive) {
  try {
    await handler(payload, handleWorkflowEvents(alive), signal);
  } catch (err) {
    if (alive() && err && err.name !== "AbortError") errorText.value = err.message || "助手请求失败";
  } finally {
    if (alive()) {
      running.value = false;
      progress.value = { ...progress.value, active: false };
      emit("busy", false);
      clearTimeout(timer);
      controller = null;
    }
  }
}
function buildWorkflowPayload(text, options = {}) {
  const groupId = options.groupId != null ? options.groupId : props.groupId;
  const runId = options.runId || ("MAP-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase());
  return {
    action: "auto",
    text,
    intentMode: options.intentMode || "model",
    intentHint: options.intentHint || "",
    version: props.version,
    family: props.family,
    entryIndex: props.entryIndex,
    groupId,
    exposureClasses: props.exposureClasses.slice(),
    sessionId: options.sessionId != null ? options.sessionId : sessionId.value,
    cursor: options.cursor != null ? options.cursor : cursor.value,
    threadId: options.threadId || sessionId.value || ["mapping", props.version, props.family, props.entryIndex, groupId || "all"].join(":"),
    runId,
    focusFields: (options.focusFields || props.focusFields || []).slice(),
    messages: options.messages || historyForModel(),
    issues: (props.issues || []).slice(0, 50).map((issue) => ({
      id: issue.id,
      source: issue.source,
      category: issue.category,
      severity: issue.severity,
      status: issue.status,
      targetField: issue.targetField,
      message: issue.message
    })),
    batchTaskId: options.batchTaskId || "",
    groupTaskId: options.groupTaskId || "",
    inputFingerprint: options.inputFingerprint || "",
    baseDraftDigest: options.baseDraftDigest || draftDigest(),
    draftStandardFields: props.standardFields,
    draftMappings: props.draftMappings,
    draftDirty: true,
    draftDigest: draftDigest(),
    currentProposal: options.currentProposal !== undefined ? options.currentProposal : lastProposal.value,
    previousProposal: null,
    currentSelections: { decisions: [], fields: [], mappings: [], dictionaries: [] },
    selection: { decisions: [], fields: [], mappings: [], dictionaries: [] },
    constraints: options.constraints || [],
    approvalStatus: ""
  };
}
async function send(text, options = {}) {
  const value = String(text || "").trim();
  if (!value || running.value || props.readOnly) return;
  if (props.entryIndex < 0) {
    errorText.value = "当前产品条目还没有准备好。";
    return;
  }
  const previousProposal = lastProposal.value;
  resetRunEvents();
  emit("review", []);
  batch.value = null;
  input.value = "";
  pushMessage("user", value);
  running.value = true;
  emit("busy", true);
  progress.value = {
    active: true,
    stage: "reading_group",
    message: "正在读取当前范围的映射和规则…",
    done: 0,
    total: props.decisionTotal || 0,
    startedAt: Date.now(),
    lines: [],
    unit: "个监管字段"
  };
  const payload = buildWorkflowPayload(value, {
    ...options,
    currentProposal: options.currentProposal !== undefined ? options.currentProposal : previousProposal
  });
  lastPayload.value = payload;
  controller = new AbortController();
  const signal = controller.signal;
  const token = ++runToken;
  const alive = () => token === runToken;
  timer = window.setTimeout(() => {
    if (running.value && controller && controller.signal === signal) {
      errorText.value = "助手响应超时，请重试。";
      stop();
    }
  }, 240000);
  await runRequest(payload, assistProductGroupWorkflow, signal, alive);
}
async function resumeApproval() {
  if (!lastPayload.value || running.value) return;
  requiresApproval.value = false;
  running.value = true;
  emit("busy", true);
  progress.value = { ...progress.value, active: true, message: "正在按确认结果继续…" };
  const payload = { ...lastPayload.value, approvalStatus: "approved" };
  controller = new AbortController();
  const signal = controller.signal;
  const token = ++runToken;
  const alive = () => token === runToken;
  timer = window.setTimeout(() => {
    if (running.value && controller && controller.signal === signal) stop();
  }, 240000);
  await runRequest(payload, assistProductGroupWorkflowResume, signal, alive);
}
function keepDraft() {
  requiresApproval.value = false;
  pushMessage("assistant", "已保留当前草稿，没有应用新的模型建议。");
}
function onCompose(text) {
  send(text);
}
function onQuickAction(item) {
  if (!item) return;
  const key = item.key || "";
  if (key === "generate") { send("生成本组建议", { intentMode: "action", intentHint: "propose" }); return; }
  if (key === "quality-check") { send("质量检查当前范围的映射", { intentMode: "action", intentHint: "review" }); return; }
  if (key === "regenerate" || key === "regen") { send("重新生成本组建议", { intentMode: "action", intentHint: "propose" }); return; }
  if (key === "prefer-reuse") { send("优先复用现有标准字段", { intentMode: "action", intentHint: "propose" }); return; }
  if (key === "required") { send("只处理必填字段", { intentMode: "action", intentHint: "propose" }); return; }
  if (key === "explain-field") {
    const target = item.targetField || "";
    send("请解释 " + (target || "当前字段") + " 的映射依据", {
      intentMode: "action",
      intentHint: "answer",
      focusFields: target ? [target] : []
    });
    return;
  }
  emit("action", item);
}
function onBatchSelect(groupId) {
  if (running.value || !groupId) return;
  emit("action", { key: "select-group", groupId });
}
function onOverviewAction(action) {
  if (!action) return;
  if (action.key === "generate") { send("生成本组建议", { intentMode: "action", intentHint: "propose" }); return; }
  if (action.key === "quality-check") { send("质量检查当前范围的映射", { intentMode: "action", intentHint: "review" }); return; }
  if (["quality-failed", "quality-warning", "unchecked"].includes(action.key)) {
    emit("action", { key: "focus-type", type: action.key });
    return;
  }
  if (action.key === "focus-proposal") {
    emit("action", { key: "focus-proposal" });
    return;
  }
  emit("action", action);
}
function onConversationAction(payload) {
  if (!payload) return;
  if (payload.key === "approve") { resumeApproval(); return; }
  if (payload.key === "keep") { keepDraft(); return; }
  if (payload.key === "apply-finding" && payload.finding && payload.finding.suggestedAction) {
    send("按检查建议调整：" + payload.finding.suggestedAction, { intentMode: "action", intentHint: "propose" });
    return;
  }
  if (payload.key === "retry") { emit("action", payload); return; }
  emit("action", payload);
}
function filterBatchProposal(proposal, allowed) {
  if (!proposal || !allowed || !allowed.size) return proposal;
  const decisions = (proposal.decisions || []).filter((item) => (
    item && allowed.has(String(item.targetField || item.target_field || ""))
  ));
  const mappings = (proposal.mappings || []).filter((item) => (
    item && allowed.has(String(item.targetField || item.target_field || ""))
  ));
  const fieldNames = new Set();
  decisions.forEach((item) => {
    const standard = item.standardField || {};
    const mapping = item.mapping || {};
    if (standard.name) fieldNames.add(standard.name);
    if (mapping.sourceField || mapping.source_field) fieldNames.add(mapping.sourceField || mapping.source_field);
  });
  const standardFields = (proposal.standardFields || proposal.standard_fields || []).filter((field) => (
    field && fieldNames.has(field.name)
  ));
  const dictionaryCodes = new Set();
  decisions.forEach((item) => {
    const dictionary = item.dictionary || {};
    const standard = item.standardField || {};
    if (dictionary.dict_code) dictionaryCodes.add(dictionary.dict_code);
    if (standard.dictionary) {
      if (typeof standard.dictionary === "object") {
        const code = standard.dictionary.dict_code || standard.dictionary.code;
        if (code) dictionaryCodes.add(code);
      } else {
        dictionaryCodes.add(standard.dictionary);
      }
    }
  });
  const newDictionaries = (proposal.newDictionaries || []).filter((dictionary) => (
    dictionary && dictionaryCodes.has(dictionary.dict_code || dictionary.code)
  ));
  return Object.assign({}, proposal, { decisions, mappings, standardFields, newDictionaries });
}
function normalizeSmartGroups(input) {
  const list = Array.isArray(input) ? input : [];
  if (!list.length) return [];
  if (typeof list[0] === "string") {
    return [{
      groupId: props.groupId || "all",
      groupLabel: props.groupLabel || props.scopeLabel,
      fields: list.filter(Boolean)
    }];
  }
  return list.map((item) => ({
    groupId: String(item.groupId || item.group_id || ""),
    groupLabel: item.groupLabel || item.label || item.groupId || "",
    fields: (item.fields || item.targets || []).filter(Boolean)
  })).filter((group) => group.fields.length);
}
function batchId(prefix) {
  return prefix + "-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
}
function startSmartComplete(input) {
  const groups = normalizeSmartGroups(input);
  if (!groups.length || running.value || props.readOnly) return false;
  resetRunEvents();
  emit("review", []);
  lastProposal.value = null;
  batch.value = {
    batchTaskId: batchId("BATCH"),
    scopeKey: props.scopeKey,
    baseDraftDigest: draftDigest(),
    groups: groups.map((group) => ({
      groupId: group.groupId,
      groupLabel: group.groupLabel,
      fields: group.fields,
      status: "pending",
      runId: "",
      proposalId: "",
      resultCount: 0,
      error: "",
      proposal: null
    })),
    findings: [],
    total: groups.length,
    stopped: false,
    stale: false,
    startedAt: Date.now(),
    finishedAt: 0
  };
  input.value = "";
  pushMessage("user", "智能补全当前范围的待处理字段（" + groups.length + " 组）");
  running.value = true;
  emit("busy", true);
  progress.value = {
    active: true,
    stage: "reading_group",
    message: "准备生成第 1 / " + groups.length + " 组…",
    done: 0,
    total: groups.length,
    startedAt: Date.now(),
    lines: [],
    unit: "组"
  };
  runNextBatchGroup();
  return true;
}
async function runNextBatchGroup() {
  const state = batch.value;
  if (!state || state.stopped) return;
  const group = state.groups.find((item) => item.status === "pending" || item.status === "running");
  if (!group) {
    finalizeBatch();
    return;
  }
  group.status = "running";
  const finished = state.groups.filter((item) => ["done", "failed", "stopped"].includes(item.status)).length;
  const index = finished + 1;
  progress.value = {
    ...progress.value,
    active: true,
    stage: "reading_group",
    message: "第 " + index + " / " + state.total + " 组 · " + group.groupLabel + "，正在生成…",
    done: finished,
    total: state.total,
    unit: "组"
  };
  pushProgressLine("第 " + index + " / " + state.total + " 组：" + group.groupLabel);
  const inputFingerprint = "batch:" + hashText(stableStringify({
    batchTaskId: state.batchTaskId,
    groupId: group.groupId,
    fields: group.fields,
    draft: state.baseDraftDigest
  }));
  const payload = buildWorkflowPayload("生成本组建议", {
    intentMode: "action",
    intentHint: "propose",
    groupId: group.groupId,
    focusFields: group.fields,
    sessionId: "",
    cursor: 0,
    threadId: ["mapping", props.version, props.family, props.entryIndex, group.groupId].join(":"),
    currentProposal: null,
    messages: historyForModel(),
    batchTaskId: state.batchTaskId,
    groupTaskId: state.batchTaskId + ":" + group.groupId,
    inputFingerprint,
    baseDraftDigest: state.baseDraftDigest
  });
  controller = new AbortController();
  const signal = controller.signal;
  const token = ++runToken;
  const alive = () => token === runToken && batch.value === state && !state.stopped;
  let proposal = null;
  let failure = "";
  let proposalId = "";
  timer = window.setTimeout(() => {
    if (alive() && controller && controller.signal === signal) {
      failure = "生成超时";
      controller.abort();
    }
  }, 240000);
  try {
    await assistProductGroupWorkflow(payload, {
      status: (data) => {
        if (alive() && data && data.message) progress.value = { ...progress.value, message: data.message };
      },
      review: (data) => {
        if (alive() && data && data.finding) state.findings.push(data.finding);
      },
      result: (data) => {
        if (!alive() || !data) return;
        const allowed = new Set(group.fields);
        proposal = filterBatchProposal(data.proposal || null, allowed);
        proposalId = (data.proposalMeta && data.proposalMeta.proposalId) || (data.proposal && data.proposal.meta && data.proposal.meta.proposalId) || "";
        if (Array.isArray(data.reviewFindings)) {
          state.findings.push(...data.reviewFindings.filter((finding) => (
            !finding || !finding.targetField || allowed.has(finding.targetField)
          )));
        }
      },
      error: (data) => {
        if (alive()) failure = (data && (data.message || data.error)) || "助手请求失败";
      }
    }, signal);
  } catch (err) {
    if (alive() && err && err.name !== "AbortError") failure = err.message || "助手请求失败";
  } finally {
    if (alive()) {
      if (proposal) {
        group.status = "done";
        group.proposal = proposal;
        group.proposalId = proposalId;
        group.resultCount = (proposal.decisions || []).length;
        group.error = "";
      } else {
        group.status = "failed";
        group.error = failure || "没有返回结果";
      }
      progress.value = { ...progress.value, done: state.groups.filter((item) => ["done", "failed", "stopped"].includes(item.status)).length, total: state.total, unit: "组" };
      updateBatchPreview(state);
      clearTimeout(timer);
      controller = null;
      runNextBatchGroup();
    }
  }
}
function updateBatchPreview(state) {
  if (!state) return;
  const merged = mergeBatchProposals(state.groups.map((group) => group.proposal).filter(Boolean));
  merged.meta = {
    proposalId: state.batchTaskId,
    batchTaskId: state.batchTaskId,
    baseDraftDigest: state.baseDraftDigest,
    generatedAt: state.startedAt ? new Date(state.startedAt).toISOString() : "",
    status: "ready"
  };
  state.proposal = merged;
  if (merged.decisions.length || merged.mappings.length || merged.standardFields.length) {
    lastProposal.value = merged;
  }
  findings.value = state.findings.slice();
}
function finalizeBatch() {
  const state = batch.value;
  if (!state || state.finishedAt) return;
  running.value = false;
  emit("busy", false);
  state.finishedAt = Date.now();
  state.stale = state.baseDraftDigest !== draftDigest();
  progress.value = { ...progress.value, active: false, unit: "组" };
  const merged = mergeBatchProposals(state.groups.map((group) => group.proposal).filter(Boolean));
  merged.meta = {
    proposalId: state.batchTaskId,
    batchTaskId: state.batchTaskId,
    baseDraftDigest: state.baseDraftDigest,
    generatedAt: new Date(state.startedAt).toISOString(),
    status: "ready"
  };
  state.proposal = merged;
  if (merged && (merged.decisions.length || merged.mappings.length || merged.standardFields.length)) {
    lastProposal.value = merged;
  }
  findings.value = state.findings.slice();
  emit("review", state.findings.slice());
  const done = state.groups.filter((group) => group.status === "done").length;
  const failed = state.groups.filter((group) => group.status === "failed");
  const stopped = state.groups.filter((group) => group.status === "stopped").length;
  let text = "已完成 " + done + " / " + state.total + " 组，共 " + merged.decisions.length + " 条字段建议";
  if (failed.length) text += "；失败 " + failed.length + " 组：" + failed.map((item) => item.groupLabel).join("、");
  if (stopped) text += "；已停止 " + stopped + " 组";
  if (state.stale) text += "；生成期间草稿已变化，采纳前请重新核对";
  pushMessage("assistant", text + "。可在下方采纳全部可兼容建议，或逐条查看。");
  if (failed.length) errorText.value = failed.map((item) => item.groupLabel + "：" + item.error).join("；");
  saveCache();
}
function retryFailedGroups() {
  const state = batch.value;
  if (!state || running.value || props.readOnly) return;
  const failed = state.groups.filter((group) => group.status === "failed" || group.status === "stopped");
  if (!failed.length) return;
  failed.forEach((group) => {
    group.status = "pending";
    group.error = "";
    group.proposal = null;
    group.proposalId = "";
    group.resultCount = 0;
  });
  state.stopped = false;
  state.finishedAt = 0;
  state.stale = state.baseDraftDigest !== draftDigest();
  running.value = true;
  emit("busy", true);
  progress.value = {
    ...progress.value,
    active: true,
    stage: "reading_group",
    message: "准备重试 " + failed.length + " 个失败分组…",
    done: state.groups.filter((group) => group.status === "done").length,
    total: state.total,
    unit: "组"
  };
  runNextBatchGroup();
}
const proposalStale = computed(() => {
  const meta = lastProposal.value && lastProposal.value.meta;
  return !!(meta && meta.baseDraftDigest && meta.baseDraftDigest !== draftDigest());
});
function recordProposalStatus(proposal, status, appliedTargets = []) {
  const id = proposal && ((proposal.meta && proposal.meta.proposalId) || proposal.proposalId);
  if (!id || String(id).indexOf("BATCH-") === 0) return;
  updateGroupProposalStatus(id, {
    status,
    targetFields: appliedTargets,
    note: status === "ignored" ? "用户忽略本次建议" : "用户采纳建议到本地草稿"
  }).catch(() => { /* 审计失败不阻断本地采纳 */ });
}
function requestApply(proposal, onlyTarget = "") {
  if (!proposal || props.readOnly) return;
  if (proposalStale.value) {
    errorText.value = "草稿在建议生成后已变化，请重新生成，或使用「仍然采纳」明确覆盖。";
    return;
  }
  emit("apply-proposal", {
    proposal,
    onlyTarget,
    overwrite: false,
    message: "按建议更新映射草稿"
  });
}
function forceApply(proposal) {
  if (!proposal || props.readOnly) return;
  errorText.value = "";
  emit("apply-proposal", {
    proposal,
    onlyTarget: "",
    overwrite: false,
    message: "草稿已变化，按用户确认采纳建议"
  });
}
function onApplied(payload) {
  if (!payload) return;
  const proposal = lastProposal.value;
  if (!proposal) return;
  const applied = Array.isArray(payload.appliedTargets) ? payload.appliedTargets : [];
  const total = (proposal.decisions || []).length;
  const status = applied.length >= total ? "accepted" : applied.length ? "partial" : "ignored";
  recordProposalStatus(proposal, status, applied);
  saveCache();
}
function notifyApplied(payload) {
  onApplied(payload);
}
function onResultAction(payload) {
  if (!payload) return;
  if (payload.key === "adopt-field") {
    if (lastProposal.value) {
      requestApply(lastProposal.value, payload.targetField || "");
      return;
    }
    emit("action", payload);
    return;
  }
  emit("action", payload);
}
function dismissProposal() {
  if (lastProposal.value) recordProposalStatus(lastProposal.value, "ignored");
  lastProposal.value = null;
  errorText.value = "";
}
function onIssueAction(payload) {
  if (payload && payload.key === "apply-issue-finding") {
    const finding = payload.finding;
    if (finding && finding.suggestedAction) {
      send("按检查建议调整：" + finding.suggestedAction, { intentMode: "action", intentHint: "propose" });
    }
    return;
  }
  if (payload && payload.key && payload.key !== "issue-action") {
    emit("action", payload);
    return;
  }
  const issue = payload && payload.issue ? payload.issue : payload;
  if (issue && issue.finding && issue.finding.suggestedAction) {
    send("按检查建议调整：" + issue.finding.suggestedAction, { intentMode: "action", intentHint: "propose" });
    return;
  }
  emit("action", { key: "issue-action", issue });
}
function onIssueSecondary(issue) {
  emit("action", { key: "issue-secondary", issue });
}
function onIssueAcknowledge(issue) {
  emit("action", { key: "acknowledge-issue", issue });
}

const displayQuality = computed(() => props.quality || { passed: 0, warning: 0, failed: 0, unchecked: 0 });
const displayProgress = computed(() => {
  const base = props.progressSummary || {};
  const groups = (batch.value && Array.isArray(batch.value.groups)) ? batch.value.groups : [];
  if (!groups.length) return base;
  const done = groups.filter((group) => ["done", "failed", "stopped"].includes(group.status)).length;
  return Object.assign({}, base, {
    execution: { done, total: groups.length, pct: groups.length ? Math.round((done / groups.length) * 100) : 0 }
  });
});
const statusDimensions = computed(() => {
  const runtime = running.value
    ? { key: "running", label: "运行中" }
    : errorText.value
      ? { key: "failed", label: "运行失败" }
      : batch.value && batch.value.stopped
        ? { key: "stopped", label: "已停止" }
        : lastProposal.value
          ? { key: "done", label: "已完成" }
          : { key: "idle", label: "空闲" };
  const quality = displayQuality.value || {};
  const config = quality.failed
    ? { key: "pending", label: "待处理" }
    : quality.unchecked
      ? { key: "in_progress", label: "处理中" }
      : quality.warning
        ? { key: "configured", label: "已配置" }
        : { key: "validated", label: "已校验" };
  const issues = Array.isArray(props.issues) ? props.issues : [];
  const open = issues.filter((issue) => !["acknowledged", "resolved"].includes(issue.status)).length;
  const closed = issues.filter((issue) => ["acknowledged", "resolved"].includes(issue.status)).length;
  const approval = !issues.length
    ? { key: "none", label: "无需确认" }
    : open
      ? (closed ? { key: "partial", label: "部分确认" } : { key: "pending", label: "待确认" })
      : { key: "confirmed", label: "已确认" };
  return { runtime, config, approval };
});
const statusSubText = computed(() => {
  const dims = statusDimensions.value;
  return dims.runtime.label + " · " + dims.config.label + " · " + dims.approval.label;
});
const displayNextActions = computed(() => {
  let actions = Array.isArray(props.nextActions) ? props.nextActions.slice() : [];
  if (lastProposal.value) actions = actions.filter((action) => action.key !== "generate");
  if (props.readOnly || !lastProposal.value) return actions;
  const already = actions.some((action) => action.key === "focus-proposal");
  if (already) return actions;
  const adoptable = proposalRows.value.filter((row) => (
    ["reuse", "create", "default"].includes(row.decisionType) && !row.blocked
  )).length;
  if (!adoptable) return actions;
  return actions.concat([{
    key: "focus-proposal",
    label: "确认 " + adoptable + " 条可采纳建议",
    detail: "采纳只写本地草稿，仍需人工保存",
    tone: "ok"
  }]).slice(0, 3);
});
const status = computed(() => {
  if (running.value) return { text: "分析中", tone: "busy" };
  if (errorText.value) return { text: "运行失败", tone: "error" };
  if (requiresApproval.value) return { text: "待确认", tone: "warn" };
  if (displayQuality.value.failed) return { text: "需要处理", tone: "error" };
  if (lastProposal.value) return { text: "建议已生成", tone: "ok" };
  return { text: props.baseStatusText || "就绪", tone: props.baseStatusTone || "idle" };
});
const placeholder = computed(() => (
  "当前范围 · " + (props.fieldCount || 0) + " 个字段，输入映射或建表指令，Enter 发送"
));
const proposalHasChanges = computed(() => {
  const proposal = lastProposal.value;
  if (!proposal) return false;
  return ((proposal.decisions || []).length
    + (proposal.standardFields || proposal.standard_fields || []).length
    + (proposal.mappings || []).length) > 0;
});
const proposalRows = computed(() => {
  const decisions = (lastProposal.value && lastProposal.value.decisions) || [];
  return decisions.map((item, index) => {
    const decisionType = String(item.decisionType || item.decision_type || "manual");
    const standardField = item.standardField && typeof item.standardField === "object" ? item.standardField : null;
    const standard = decisionType === "default"
      ? String(item.defaultValue || item.default_value || "（空）")
      : (standardField && standardField.name ? standardField.name : (item.standard_field || "—"));
    const validation = item.validation && typeof item.validation === "object" ? item.validation : {};
    const evidence = item.evidence && typeof item.evidence === "object" ? item.evidence : null;
    return {
      targetField: item.targetField || item.target_field || ("field_" + index),
      targetLabel: item.targetLabel || item.target_label || (evidence && evidence.target && evidence.target.label) || "",
      decisionType,
      decisionLabel: decisionLabel(decisionType),
      tone: decisionTone(decisionType),
      standard,
      standardCode: (standardField && (standardField.standardCode || standardField.standard_code)) || "",
      standardField,
      mapping: decisionType === "default" ? "写入固定默认值"
        : decisionType === "system" ? "系统派生"
          : decisionType === "skip" ? "本组不处理"
            : decisionType === "manual" ? "待人工处理"
              : decisionType === "create" ? "新建字段" : "直接映射",
      dictionary: item.dictionary && item.dictionary.dict_code ? item.dictionary.dict_code : "",
      confidence: Number(item.confidence || 0) / (Number(item.confidence || 0) > 1 ? 100 : 1),
      reason: item.rationale || item.reason || "",
      ruleReason: item.ruleReason || (Array.isArray(item.rules) ? item.rules.map((rule) => [rule.code, rule.description].filter(Boolean).join(" · ")).filter(Boolean).join("；") : ""),
      standardFieldLabel: standardField ? (standardField.label || standardField.name) : "",
      mappingDetail: item.mappingDetail || item.mapping_detail || "",
      evidence,
      alternatives: evidence && Array.isArray(evidence.alternatives) ? evidence.alternatives : [],
      compatibility: evidence && evidence.compatibility ? evidence.compatibility : null,
      validation,
      validationMessages: Array.isArray(validation.messages) ? validation.messages : [],
      blocked: validation.level === "blocked" || item.blocked === true
    };
  });
});
const proposalStats = computed(() => {
  const counts = { reuse: 0, create: 0, default: 0, system: 0, skip: 0, manual: 0 };
  proposalRows.value.forEach((row) => {
    if (counts[row.decisionType] != null) counts[row.decisionType] += 1;
  });
  return [
    { label: "复用", value: counts.reuse, tone: "reuse" },
    { label: "新建", value: counts.create, tone: "create" },
    { label: "默认值", value: counts.default, tone: "default" },
    { label: "系统计算", value: counts.system, tone: "system" },
    { label: "跳过", value: counts.skip, tone: "skip" },
    { label: "待人工", value: counts.manual, tone: "manual" }
  ];
});
const adoptableCount = computed(() => proposalRows.value.filter((row) => (
  ["reuse", "create", "default"].includes(row.decisionType)
  && !row.blocked
  && (row.decisionType === "default" || row.standard !== "—")
)).length);
const resultRows = computed(() => (lastProposal.value ? proposalRows.value : props.rows));
function decisionLabel(type) {
  return { reuse: "复用", create: "新建", default: "默认值", system: "系统计算", skip: "跳过", manual: "待人工" }[type] || type;
}
function decisionTone(type) {
  return { reuse: "reuse", create: "create", default: "default", system: "system", skip: "skip", manual: "manual" }[type] || "manual";
}
const events = computed(() => {
  const list = [];
  messages.value.forEach((message, index) => {
    list.push({
      id: "msg-" + index + "-" + (message.at || 0),
      type: message.role === "user" ? "user_message" : "assistant_answer",
      text: message.text,
      related: message.role === "assistant" && intent.value && intent.value.type === "answer"
        ? { targetFields: (intent.value.targets || []).slice(0, 8) }
        : null,
      at: message.at
    });
  });
  if (intent.value) {
    list.push({
      id: "intent-current",
      type: "intent",
      title: "当前意图",
      typeLabel: INTENT_LABELS[intent.value.type] || intent.value.type || "",
      confidence: intent.value.confidence,
      related: { targetFields: (intent.value.targets || []).slice(0, 8) },
      at: progress.value.startedAt
    });
  }
  if (plan.value.length) {
    list.push({ id: "plan-current", type: "plan", title: "执行计划", tasks: plan.value.map(planTaskLabel), at: progress.value.startedAt });
  }
  if (progress.value.active) {
    list.push({
      id: "stage-current",
      type: "stage",
      title: stageLabel(progress.value.stage || "analyzing"),
      message: progress.value.message,
      done: progress.value.done,
      total: progress.value.total,
      lines: progress.value.lines,
      active: true,
      at: progress.value.startedAt
    });
  }
  if (findings.value.length) {
    list.push({
      id: "review-current",
      type: "review",
      title: "质量检查",
      findings: findings.value,
      related: { targetFields: Array.from(new Set(findings.value.map((item) => item.targetField).filter(Boolean))).slice(0, 8) },
      at: progress.value.startedAt
    });
  }
  if (diff.value) {
    list.push({ id: "diff-current", type: "diff", title: "与上一版比较", diff: diff.value, at: progress.value.startedAt });
  }
  if (conflicts.value.length) {
    list.push({ id: "conflict-current", type: "conflict", conflicts: conflicts.value, at: progress.value.startedAt });
  }
  if (requiresApproval.value) {
    list.push({ id: "approval-current", type: "approval", title: "当前建议需要人工确认", at: progress.value.startedAt });
  }
  if (lastProposal.value) {
    list.push({
      id: "proposal-current",
      type: "decision_summary",
      title: "本次配置建议",
      stats: proposalStats.value,
      headline: lastProposal.value.summary || "",
      related: { proposalId: (lastProposal.value.meta && lastProposal.value.meta.proposalId) || "" },
      at: progress.value.startedAt
    });
    list.push({
      id: "decisions-current",
      type: "field_decisions",
      title: "字段决策明细",
      rows: proposalRows.value,
      selected: proposalRows.value.length,
      related: { targetFields: proposalRows.value.map((row) => row.targetField).slice(0, 8) },
      at: progress.value.startedAt
    });
  }
  if (liveAnswer.value) {
    list.push({ id: "live-answer", type: "assistant_answer", text: liveAnswer.value, streaming: true, at: Date.now() });
  }
  return list;
});
const pendingLines = computed(() => progress.value.lines.slice(-4));

watch(
  () => [props.scopeKey, props.groupId, props.version, props.family],
  () => {
    stop();
    resetRunEvents();
    liveAnswer.value = "";
    cursor.value = 0;
    sessionId.value = readSession();
    const cached = restoreCache();
    if (!cached) {
      messages.value = [];
      restoreServerHistory();
    }
  }
);
watch(
  () => [events.value.length, liveAnswer.value.length],
  async () => {
    await nextTick();
    const el = bodyRef.value;
    if (el) el.scrollTop = el.scrollHeight;
  }
);
onMounted(() => {
  const cached = restoreCache();
  if (!cached) restoreServerHistory();
});
onBeforeUnmount(stop);

defineExpose({ startSmartComplete, notifyApplied, retryFailedGroups });
</script>

<template>
  <div class="map-assistant">
    <AssistantHeader
      compact
      hide-close
      :status-text="status.text"
      :status-tone="status.tone"
      :sub-status-text="statusSubText"
      :group-label="scopeLabel"
      :group-id="groupId"
      :generated-at="generatedAt"
      :applied="proposalHasChanges"
      :saved="saved"
    />
    <AssistantRunStrip
      v-if="progress.active"
      :stage="stageLabel(progress.stage)"
      :message="progress.message"
      :done="progress.done"
      :total="progress.total"
      :started-at="progress.startedAt"
      :lines="progress.lines"
      :unit="progress.unit"
      @cancel="stop"
    />
    <div ref="bodyRef" class="map-assistant-body">
      <AssistantTaskList
        v-if="batch"
        :batch="batch"
        @select-group="onBatchSelect"
      />
      <AssistantTaskSummary
        v-if="batch && batch.finishedAt"
        :batch="batch"
        :proposal="batch.proposal || lastProposal"
        @retry="retryFailedGroups"
      />
      <AssistantTaskOverview
        :counts="counts"
        :quality="displayQuality"
        :progress="displayProgress"
        :next-actions="displayNextActions"
        :total="decisionTotal"
        :selected-count="selectedCount"
        :generated-at="generatedAt"
        :group-status="'pending'"
        :applied="proposalHasChanges"
        :saved="saved"
        :saving="saving"
        @focus-type="emit('action', { key: 'focus-type', type: $event })"
        @open-tab="emit('action', { key: 'open-tab', tab: $event })"
        @open-summary="emit('action', { key: 'open-summary' })"
        @action="onOverviewAction"
      />
      <AssistantIssues
        :issues="issues"
        :all-clear="allClear"
        :loading="running"
        :read-only="readOnly"
        :empty-text="issuesEmptyText"
        @action="onIssueAction"
        @secondary="onIssueSecondary"
        @acknowledge="onIssueAcknowledge"
      />
      <AssistantResults
        :rows="resultRows"
        :proposal="lastProposal"
        :read-only="readOnly"
        :data-standards="dataStandards"
        :draft-mappings="draftMappings"
        @action="onResultAction"
        @locate="emit('action', { key: 'locate-field', targetField: $event })"
        @open-summary="emit('action', { key: 'open-summary' })"
      />
      <AssistantConversation
        :events="events"
        :read-only="readOnly"
        :loading="running"
        :pending="running && !liveAnswer"
        :pending-message="progress.message"
        :pending-lines="pendingLines"
        empty-title="可以开始映射配置"
        empty-text="提出映射或建表指令，或直接问当前范围的字段、规则和映射细节。"
        @action="onConversationAction"
        @cancel="stop"
      />
      <p v-if="errorText" class="map-assistant-error">{{ errorText }}</p>
    </div>
    <div v-if="lastProposal" class="map-adopt-bar">
      <span>本次建议 {{ proposalRows.length }} 条 · 可直接采纳 {{ adoptableCount }} 条</span>
      <span v-if="proposalStale" class="map-adopt-stale">草稿已变化</span>
      <span class="spacer"></span>
      <button v-if="proposalStale" type="button" class="map-adopt-all" :disabled="readOnly || running" @click="forceApply(lastProposal)">仍然采纳</button>
      <button v-else type="button" class="map-adopt-all" :disabled="readOnly || running || !adoptableCount" @click="requestApply(lastProposal)">采纳全部可兼容建议</button>
      <button type="button" class="map-adopt-dismiss" :disabled="running" @click="dismissProposal">忽略本次</button>
    </div>
    <AssistantComposer
      :model-value="input"
      :quick-actions="quickActions"
      :loading="running"
      :read-only="readOnly"
      :placeholder="placeholder"
      @update:model-value="input = $event"
      @send="onCompose"
      @action="onQuickAction"
    />
  </div>
</template>

<style scoped>
.map-assistant { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.map-assistant-body { flex: 1; min-height: 0; overflow: auto; }
.map-assistant-error { margin: 6px 10px; color: #b91c1c; font-size: 10.5px; }
.map-adopt-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 10px;
  border-bottom: 1px solid #e5e9e7;
  background: #f4faf7;
  color: #475569;
  font-size: 10px;
}
.map-adopt-bar .spacer { flex: 1; }
.map-adopt-stale { color: #b54708; font-size: 9.5px; }
.map-adopt-all {
  height: 24px;
  padding: 0 8px;
  border: 1px solid #19614a;
  border-radius: 5px;
  background: #19614a;
  color: #fff;
  font-size: 9.5px;
  cursor: pointer;
}
.map-adopt-all:hover:not(:disabled) { background: #144f3c; }
.map-adopt-all:disabled { opacity: .45; cursor: not-allowed; }
.map-adopt-dismiss {
  border: 0;
  background: transparent;
  color: #64748b;
  font-size: 9.5px;
  cursor: pointer;
  padding: 0;
}
.map-adopt-dismiss:hover { color: #0f5132; text-decoration: underline; }
.map-adopt-dismiss:disabled { opacity: .45; cursor: not-allowed; text-decoration: none; }
</style>

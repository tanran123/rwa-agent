<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import Drawer from "@/components/Drawer.vue";
import { askConfirm } from "@/utils/confirm";
import {
  assistProductGroup,
  assistProductGroupStream,
  assistProductGroupWorkflow,
  assistProductGroupWorkflowResume,
  ensureProductGroupSession,
  fetchProductGroupSession,
  closeProductGroupSession
} from "@/api/product";
import GroupPlanRail from "./productGroup/GroupPlanRail.vue";
import WizardTopBar from "./productGroup/WizardTopBar.vue";
import WorkbenchHeader from "./productGroup/WorkbenchHeader.vue";
import WorkbenchSummaryBar from "./productGroup/WorkbenchSummaryBar.vue";
import DecisionWorkbench from "./productGroup/DecisionWorkbench.vue";
import WorkbenchFooter from "./productGroup/WorkbenchFooter.vue";
import WizardSummaryDialog from "./productGroup/WizardSummaryDialog.vue";
import ProductGroupAssistant from "./product-group/ProductGroupAssistant.vue";
import { emptyProgress, emptySelection } from "./productGroup/constants";
import { countRows, decisionLabel, decisionTone, formatClock, normalizeDecision, ruleUsagesOf, typeLabel } from "./productGroup/workbench";
import { decisionSignature, mappingTransformSummary, stageLabel, summarizeDecisionList } from "./productGroup/helpers";

const props = defineProps({
  open: { type: Boolean, default: false },
  family: { type: String, default: "" },
  entryIndex: { type: Number, default: 0 },
  version: { type: String, default: "" },
  readOnly: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  saveSeq: { type: Number, default: 0 },
  knownDictionaries: { type: Array, default: () => [] },
  exposureClasses: { type: Array, default: () => [] },
  getDraft: { type: Function, default: null }
});
const emit = defineEmits(["close", "apply-fields", "apply-mappings", "apply-groups", "apply-dictionaries", "save-all"]);

const SESSION_SCHEMA = 6;
const MESSAGE_LIMIT = 16;
const MESSAGE_CHAR_BUDGET = 12000;

const loading = ref(false);
// 知识问答只呈现问答本身：不显示执行过程，也不阻塞输入。
const answering = ref(false);
// 问答请求进行中：只用于显示一句“正在整理回答…”，不展示阶段和步骤。
const answerPending = ref(false);
const bulkRunning = ref(false);
const bulkStop = ref(false);
const bulkDone = ref(0);
const bulkTotal = ref(0);
const loadedClassKey = ref("");
const briefLoading = ref(false);
const error = ref("");
const notice = ref("");
const plan = ref([]);
const currentIndex = ref(0);
const brief = ref(null);
const proposal = ref(null);
const messages = ref([]);
const statuses = ref({});
const proposals = ref({});
const previousProposals = ref({});
// 按分组保存最近一次生成的质量问题和约束冲突，刷新后仍然可以阻断应用。
const proposalFindings = ref({});
const proposalConflicts = ref({});
const selections = ref({});
const confirmations = ref({});
const appliedStats = ref({});
// 应用本组时记录当时的保存序号；父页保存成功后才显示“已保存”。
const appliedSaveSeq = ref({});
const proposalTab = ref("overview");
const generatedAt = ref("");
// 时间线排序用：建议是哪个时刻生成的，本轮工作流是什么时候开始的。
const proposalTimes = ref({});
const runStartedAt = ref(0);
const progress = ref(emptyProgress());
const liveAnswer = ref("");
const workflowIntent = ref(null);
const workflowPlan = ref([]);
const workflowFindings = ref([]);
const workflowConflicts = ref([]);
const workflowDiff = ref({});
const workflowRequiresApproval = ref(false);
const workflowThreadId = ref("");
const workflowRunId = ref("");
const workflowProposalId = ref("");
const workflowDraftDigest = ref("");
const lastWorkflowPayload = ref(null);
const useWorkflow = ref(true);
const activeTarget = ref("");
const assistantOpen = ref(true);
const assistantWidth = ref(380);
const assistantResizing = ref(false);
const assistantDraft = ref("");
const assistantFilter = ref("group");
// 工作台筛选与逐字段覆盖（应用时优先于模型建议）。
const groupFilter = ref("all");
const groupSessions = ref({});
const activeSessionId = ref("");
const sessionCursor = ref(0);
const sessionPromises = new Map();
const decisionFilter = ref("all");
const onlyRequired = ref(false);
const typeFilter = ref("");
const fieldSearch = ref("");
const expandedTarget = ref("");
const overrides = ref({});
const acknowledged = ref({});
const summaryOpen = ref(false);
const historyOpen = ref(false);
const runElapsedMs = ref(0);
const editedGroups = ref([]);
const leftWidth = ref(258);
const leftCollapsed = ref(false);
const leftResizing = ref(false);
const runLog = ref([]);

let resizeStartX = 0;
let resizeStartWidth = 0;
let assistantResizeStartX = 0;
let assistantResizeStartWidth = 0;
let saveTimer = null;
let controller = null;
let runTimer = null;
// 同一时刻只保留最后一轮请求：新问题会中止上一轮，旧请求的回调不再改状态。
let runToken = 0;
let storageWarned = false;

const storageKey = computed(() => "rwa.productGroupWizard." + (props.version || "") + "." + (props.family || ""));
const exposureClassKey = computed(() => props.exposureClasses.slice().sort().join("|"));
const current = computed(() => plan.value[currentIndex.value] || null);
const currentStatus = computed(() => (current.value ? statuses.value[current.value.id] || "pending" : "pending"));
const finished = computed(() => plan.value.length > 0 && plan.value.every((group) => {
  const status = statuses.value[group.id];
  return status === "confirmed" || status === "skipped";
}));

const briefFields = computed(() => (brief.value && brief.value.fields) || []);
const decisions = computed(() => (proposal.value && proposal.value.decisions) || []);
const proposalFields = computed(() => (proposal.value && proposal.value.standardFields) || []);
const proposalMappings = computed(() => (proposal.value && proposal.value.mappings) || []);
const newGroups = computed(() => (proposal.value && proposal.value.newStandardGroups) || []);
const newDictionaries = computed(() => (proposal.value && proposal.value.newDictionaries) || []);

const selection = computed(() => {
  const id = current.value ? current.value.id : "";
  const raw = selections.value[id];
  if (!raw) return emptySelection();
  return {
    decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
    fields: Array.isArray(raw.fields) ? raw.fields : [],
    mappings: Array.isArray(raw.mappings) ? raw.mappings : [],
    dictionaries: Array.isArray(raw.dictionaries) ? raw.dictionaries : []
  };
});

const currentConfirmations = computed(() => (current.value ? confirmations.value[current.value.id] || [] : []));

const decisionByTarget = computed(() => {
  const map = new Map();
  decisions.value.forEach((item) => {
    if (item && item.targetField) map.set(item.targetField, item);
  });
  return map;
});

function enumValuesOf(field) {
  const list = field && field.options && field.options.length
    ? field.options
    : ((field && field.profile && field.profile.options) || []);
  return list.map((item) => (typeof item === "string" ? item : item.code || item.value || "")).filter(Boolean);
}

function baseDecisionFor(field) {
  const item = decisionByTarget.value.get(field.name);
  if (item) return item;
  return {
    targetField: field.name,
    targetLabel: field.label,
    decisionType: field.systemCalc ? "system" : "missing",
    confidence: 0,
    reason: "",
    standardField: (field.profile && field.profile.standardField) || null,
    dictionary: (field.profile && field.profile.dictionary) || null,
    mapping: null
  };
}

// 把模型建议和用户的逐字段覆盖合并成工作台真正展示、应用的那一行。
function effectiveDecision(field, override) {
  const base = baseDecisionFor(field);
  const type = normalizeDecision(
    override && override.decisionType
      ? override.decisionType
      : (field.systemCalc && !override ? "system" : base.decisionType)
  );
  const standardName = override && Object.prototype.hasOwnProperty.call(override, "standardFieldName")
    ? override.standardFieldName
    : (base.standardField && base.standardField.name) || "";
  const dictionaryCode = override && Object.prototype.hasOwnProperty.call(override, "dictionaryCode")
    ? override.dictionaryCode
    : (base.dictionary && base.dictionary.dict_code) || "";
  const defaultValue = override && Object.prototype.hasOwnProperty.call(override, "defaultValue")
    ? override.defaultValue
    : (base.mapping && base.mapping.defaultValue)
      || (field.profile && field.profile.mapping && field.profile.mapping.defaultValue)
      || "";
  const note = override && Object.prototype.hasOwnProperty.call(override, "note")
    ? override.note
    : (base.reason || "");

  let standardField = null;
  if (type === "reuse" || type === "create") {
    if (standardName) {
      standardField = base.standardField && base.standardField.name === standardName
        ? { ...base.standardField }
        : {
          name: standardName,
          label: standardName,
          group: (base.standardField && base.standardField.group) || "",
          type: (base.standardField && base.standardField.type) || field.type || "string",
          inputMode: "manual",
          description: field.label || standardName
        };
    } else if (base.standardField && base.standardField.name) {
      standardField = { ...base.standardField };
    }
  }

  let dictionary = null;
  if (dictionaryCode) {
    dictionary = base.dictionary && base.dictionary.dict_code === dictionaryCode
      ? { ...base.dictionary }
      : { dict_code: dictionaryCode, dict_name: dictionaryCode, items: [] };
  } else if (base.dictionary && base.dictionary.dict_code) {
    dictionary = { ...base.dictionary };
  }

  let mapping = null;
  if (type === "default") {
    mapping = { targetField: field.name, sourceField: "", mappingType: "constant", defaultValue };
  } else if (type === "reuse" || type === "create") {
    mapping = {
      targetField: field.name,
      sourceField: standardField ? standardField.name : "",
      mappingType: "direct",
      defaultValue: ""
    };
  }

  return {
    ...base,
    decisionType: type === "manual" ? "missing" : type,
    effectiveType: type,
    standardField,
    dictionary,
    mapping,
    reason: note,
    _edited: !!override
  };
}

const workbenchRows = computed(() => {
  const groupId = current.value ? current.value.id : "";
  const groupOverrides = (groupId && overrides.value[groupId]) || {};
  return briefFields.value.map((field) => {
    const override = groupOverrides[field.name];
    const effective = effectiveDecision(field, override);
    const type = normalizeDecision(effective.effectiveType || effective.decisionType);
    return {
      targetField: field.name,
      label: field.label || field.name,
      required: !!field.required,
      type: field.type || "string",
      typeLabel: typeLabel(field.type),
      enumValues: enumValuesOf(field),
      rules: ruleUsagesOf(field),
      decisionType: type,
      standardField: effective.standardField,
      dictionary: effective.dictionary,
      defaultValue: effective.mapping ? (effective.mapping.defaultValue || "") : "",
      mapping: effective.mapping,
      confidence: Math.round((Number(effective.confidence) || 0) * 100),
      rationale: effective.reason || (field.profile && field.profile.definition) || "",
      selected: type !== "system" && selection.value.decisions.includes(field.name),
      edited: !!override,
      base: baseDecisionFor(field),
      field
    };
  });
});

const rowCounts = computed(() => countRows(workbenchRows.value));
const requiredCount = computed(() => workbenchRows.value.filter((row) => row.required).length);
const typeOptions = computed(() => {
  const map = new Map();
  workbenchRows.value.forEach((row) => {
    if (!row.type || map.has(row.type)) return;
    map.set(row.type, typeLabel(row.type));
  });
  return Array.from(map.entries()).map(([value, label]) => ({ value, label }));
});
const dictionaryCount = computed(() => {
  const codes = new Set();
  workbenchRows.value.forEach((row) => {
    if (row.dictionary && row.dictionary.dict_code) codes.add(row.dictionary.dict_code);
  });
  newDictionaries.value.forEach((dict) => {
    if (dict && dict.dict_code) codes.add(dict.dict_code);
  });
  return codes.size;
});
const missingItems = computed(() => {
  const manual = new Set(workbenchRows.value.filter((row) => row.decisionType === "manual").map((row) => row.targetField));
  return (proposal.value && proposal.value.missing ? proposal.value.missing : []).filter((item) => item && !manual.has(item.targetField));
});

const acknowledgedSet = computed(() => {
  const groupId = current.value ? current.value.id : "";
  return new Set((groupId && acknowledged.value[groupId]) || []);
});

const effectiveFindings = computed(() => {
  const groupId = current.value ? current.value.id : "";
  const edited = new Set(Object.keys((groupId && overrides.value[groupId]) || {}));
  return workflowFindings.value.filter((finding) => !finding || !finding.targetField || !edited.has(finding.targetField));
});
const effectiveConflicts = computed(() => {
  const groupId = current.value ? current.value.id : "";
  const edited = new Set(Object.keys((groupId && overrides.value[groupId]) || {}));
  return workflowConflicts.value.filter((conflict) => !conflict || !conflict.targetField || !edited.has(conflict.targetField));
});

function dictionaryCodeOf(finding) {
  if (!finding || finding.code !== "DICTIONARY_MISSING") return "";
  const match = /dict_code['"]?\s*:\s*['"]([^'"]+)/.exec(String(finding.message || ""));
  return match ? match[1] : "";
}

function findingMessage(finding) {
  const message = String((finding && finding.message) || "检查提示");
  const code = dictionaryCodeOf(finding);
  if (code) return "引用的字典不存在：" + code;
  return message.length > 240 ? message.slice(0, 240) + "…" : message;
}

const issueList = computed(() => {
  const rows = workbenchRows.value;
  const groupId = current.value ? current.value.id : "";
  const hasOverrides = Object.keys((groupId && overrides.value[groupId]) || {}).length > 0;
  if (!proposal.value && !hasOverrides) return [];
  const selected = new Set(selection.value.decisions);
  const list = [];
  const seen = new Set();
  const push = (issue) => {
    const id = issue.kind + ":" + (issue.targetField || "") + ":" + (issue.message || "");
    if (seen.has(id)) return;
    if (issue.kind === "missing" && issue.targetField && list.some((item) => item.targetField === issue.targetField)) return;
    seen.add(id);
    const field = briefFields.value.find((item) => item.name === issue.targetField);
    list.push({ ...issue, id, targetLabel: issue.targetLabel || (field ? field.label : "") });
  };

  effectiveConflicts.value.forEach((conflict) => push({
    kind: "blocking",
    severity: "error",
    tag: "阻断",
    tone: "rose",
    targetField: conflict.targetField || "",
    code: conflict.code || "CONFLICT",
    message: conflict.message || conflict.code || "约束冲突",
    action: "locate",
    actionLabel: "定位并解决",
    finding: null
  }));
  const knownDictionaryCodes = new Set([
    ...(props.knownDictionaries || []).map((item) => (typeof item === "string" ? item : item && item.dict_code)).filter(Boolean),
    ...newDictionaries.value.map((dict) => dict && dict.dict_code).filter(Boolean)
  ]);
  effectiveFindings.value.forEach((finding) => {
    // 服务端把“已有字典”误报成 DICTIONARY_MISSING 时，用页面已加载的字典清单核对一次。
    const dictionaryCode = dictionaryCodeOf(finding);
    if (dictionaryCode && knownDictionaryCodes.has(dictionaryCode)) return;
    const isError = finding.severity === "error";
    push({
      kind: isError ? "blocking" : "pending",
      severity: isError ? "error" : "warning",
      tag: isError ? "阻断" : "提示",
      tone: isError ? "rose" : "amber",
      targetField: finding.targetField || "",
      code: finding.code || "",
      message: findingMessage(finding),
      action: finding.suggestedAction ? "fix" : "locate",
      actionLabel: finding.suggestedAction ? "按建议调整" : "查看依据",
      finding
    });
  });
  rows.forEach((row) => {
    if (row.edited) {
      if (row.decisionType === "default" && !String(row.defaultValue || "").trim()) {
        push({
          kind: "blocking", severity: "error", tag: "阻断", tone: "rose",
          targetField: row.targetField, code: "LOCAL_DEFAULT_EMPTY",
          message: "固定默认值为空，请在在线配置里补上取值。", action: "locate", actionLabel: "定位并处理", finding: null
        });
      }
      if ((row.decisionType === "reuse" || row.decisionType === "create") && (!row.standardField || !row.standardField.name)) {
        push({
          kind: "blocking", severity: "error", tag: "阻断", tone: "rose",
          targetField: row.targetField, code: "LOCAL_STANDARD_MISSING",
          message: "没有选择目标标准字段，请补充标准字段代码。", action: "locate", actionLabel: "定位并处理", finding: null
        });
      }
    }
    if (row.required && (row.decisionType === "manual" || !selected.has(row.targetField))) {
      push({
        kind: "missing", severity: "warning", tag: "待人工", tone: "amber",
        targetField: row.targetField, code: "REQUIRED_PENDING",
        message: selected.has(row.targetField) ? "必填字段仍标记为待人工，请确认处理方式。" : "必填字段还没有纳入本组应用。",
        action: "locate", actionLabel: "在线处理", finding: null
      });
    }
    if (row.decisionType === "manual" && !row.required) {
      push({
        kind: "missing", severity: "warning", tag: "待人工", tone: "amber",
        targetField: row.targetField, code: "DECISION_MANUAL",
        message: row.rationale || "该字段还没有有效处理方案。", action: "locate", actionLabel: "在线处理", finding: null
      });
    }
    if (selected.has(row.targetField) && row.confidence > 0 && row.confidence < 70) {
      push({
        kind: "low", severity: "warning", tag: "待确认", tone: "blue",
        targetField: row.targetField, code: "LOW_CONFIDENCE",
        message: "置信度 " + row.confidence + "%，建议人工确认处理方式。", action: "locate", actionLabel: "查看依据", finding: null
      });
    }
  });
  (proposal.value && proposal.value.missing ? proposal.value.missing : []).forEach((item) => push({
    kind: "missing",
    severity: "warning",
    tag: "待人工",
    tone: "amber",
    targetField: item.targetField || "",
    code: "MISSING",
    message: item.reason || "必填字段没有有效处理方案。",
    action: "locate",
    actionLabel: "在线处理",
    finding: null
  }));
  ((proposal.value && proposal.value.warnings) || []).forEach((warning) => {
    const message = String(warning || "").trim();
    if (!message) return;
    push({
      kind: "pending",
      severity: "warning",
      tag: "提示",
      tone: "blue",
      targetField: "",
      code: "PROPOSAL_WARNING",
      message,
      action: "locate",
      actionLabel: "查看建议",
      finding: null
    });
  });
  return list;
});

const activeIssues = computed(() => issueList.value.filter((issue) => !acknowledgedSet.value.has(issue.id)));
const blockingIssues = computed(() => {
  const selected = new Set(selection.value.decisions);
  return issueList.value.filter((issue) => {
    if (issue.severity !== "error") return false;
    if (!issue.targetField) return true;
    return selected.has(issue.targetField);
  });
});
const blockedCount = computed(() => {
  const targets = new Set();
  blockingIssues.value.forEach((issue) => targets.add(issue.targetField || "__group__"));
  return targets.size;
});
const blocked = computed(() => blockedCount.value > 0);

function groupStatusInfo(groupId, groupProposal, missingOverride) {
  const status = statuses.value[groupId];
  if (status === "confirmed") return { text: "已确认", tone: "confirmed", done: true };
  if (status === "skipped") return { text: "已跳过", tone: "skipped", done: true };
  const missing = missingOverride != null
    ? missingOverride
    : (groupProposal && groupProposal.missing ? groupProposal.missing.length : 0);
  if (missing) return { text: "待人工 " + missing, tone: "manual", done: false };
  if (groupProposal) return { text: "待确认", tone: "ready", done: false };
  return { text: "未生成", tone: "pending", done: false };
}

const groupSummaries = computed(() => plan.value.map((group, index) => {
  const groupProposal = proposals.value[group.id] || null;
  const isCurrent = current.value && current.value.id === group.id;
  const currentHasContent = isCurrent && (!!proposal.value || Object.keys((overrides.value[group.id] || {})).length > 0);
  const currentMissing = currentHasContent ? workbenchRows.value.filter((row) => row.decisionType === "manual").length : 0;
  const info = groupStatusInfo(group.id, groupProposal, currentHasContent ? currentMissing : null);
  const counts = isCurrent
    ? rowCounts.value
    : countRows((groupProposal && groupProposal.decisions ? groupProposal.decisions : []).map((item) => ({ decisionType: item.decisionType })));
  if (!groupProposal && !isCurrent) counts.manual = Number((group.stats && group.stats.fields) || 0);
  const distribution = [
    ["复用", counts.reuse],
    ["新建", counts.create],
    ["默认值", counts.default],
    ["系统计算", counts.system],
    ["跳过", counts.skip],
    ["待人工", counts.manual]
  ].filter(([, value]) => value > 0).map(([label, value]) => ({ label, value }));
  return {
    index,
    id: group.id,
    label: group.label,
    fields: Number((group.stats && group.stats.fields) || 0),
    required: Number((group.stats && group.stats.required) || 0),
    statusText: info.text,
    statusTone: info.tone,
    done: info.done,
    hasProposal: !!groupProposal || (isCurrent && !!proposal.value),
    counts,
    missing: isCurrent ? currentMissing : (groupProposal && groupProposal.missing ? groupProposal.missing.length : 0),
    distribution,
    generatedAt: formatClock(proposalTimes.value[group.id] || 0)
  };
}));
const confirmedCount = computed(() => groupSummaries.value.filter((group) => group.statusTone === "confirmed").length);
const totalFields = computed(() => groupSummaries.value.reduce((sum, group) => sum + group.fields, 0));
const ungeneratedCount = computed(() => groupSummaries.value.filter((group) => !proposals.value[group.id] && !group.done).length);
const summaryTotals = computed(() => {
  const totals = { reuse: 0, create: 0, default: 0, system: 0, skip: 0, manual: 0, dictionaries: 0 };
  const codes = new Set();
  groupSummaries.value.forEach((group) => {
    Object.keys(totals).forEach((key) => {
      if (key !== "dictionaries") totals[key] += group.counts[key] || 0;
    });
    const groupProposal = proposals.value[group.id];
    ((groupProposal && groupProposal.newDictionaries) || []).forEach((dict) => {
      if (dict && dict.dict_code) codes.add(dict.dict_code);
    });
  });
  workbenchRows.value.forEach((row) => {
    if (row.dictionary && row.dictionary.dict_code) codes.add(row.dictionary.dict_code);
  });
  totals.dictionaries = codes.size;
  return totals;
});
const hasUnsaved = computed(() => (
  editedGroups.value.length > 0
  || Object.keys(appliedSaveSeq.value).some((id) => (
    statuses.value[id] === "confirmed" && !(props.saveSeq > appliedSaveSeq.value[id])
  ))
));

const proposalDiff = computed(() => {
  const id = current.value ? current.value.id : "";
  const previous = id ? previousProposals.value[id] : null;
  const now = proposal.value;
  if (!previous || !now) return { has: false, added: [], removed: [], changed: [], dictionaries: [] };
  const before = new Map(((previous.decisions) || []).map((item) => [item.targetField, decisionSignature(item)]));
  const after = new Map(((now.decisions) || []).map((item) => [item.targetField, decisionSignature(item)]));
  const added = [];
  const changed = [];
  const removed = [];
  after.forEach((signature, target) => {
    if (!before.has(target)) added.push(target);
    else if (before.get(target) !== signature) changed.push(target);
  });
  before.forEach((signature, target) => {
    if (!after.has(target)) removed.push(target);
  });
  const beforeDictionaries = new Set(((previous.newDictionaries) || []).map((item) => item.dict_code));
  const dictionaries = ((now.newDictionaries) || []).map((item) => item.dict_code).filter((code) => !beforeDictionaries.has(code));
  return { has: added.length + removed.length + changed.length + dictionaries.length > 0, added, removed, changed, dictionaries };
});

const diffForDisplay = computed(() => {
  const diff = workflowDiff.value || {};
  const has = ((diff.addedDecisions || []).length
    + (diff.changedDecisions || []).length
    + (diff.removedDecisions || []).length
    + (diff.addedDictionaries || []).length) > 0;
  if (!has) return proposalDiff.value;
  return {
    has: true,
    added: diff.addedDecisions || [],
    changed: diff.changedDecisions || [],
    removed: diff.removedDecisions || [],
    dictionaries: diff.addedDictionaries || []
  };
});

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
// 快捷任务随当前状态变化：先告诉用户现在能做什么，再保留自由输入。
const assistantQuickActions = computed(() => {
  if (blocked.value) {
    return [
      { key: "fix-all", label: "按检查建议调整", primary: true },
      { key: "conflict-reason", label: "查看冲突原因" },
      { key: "regen", label: "重新分析本组" }
    ];
  }
  if (workflowRequiresApproval.value) {
    return [
      { key: "fix-all", label: "按检查建议调整", primary: true },
      { key: "regen", label: "重新生成本组" }
    ];
  }
  if (!proposal.value) {
    return [
      { key: "generate", label: "生成本组建议", primary: true },
      { key: "required", label: "只处理必填字段" },
      { key: "reuse", label: "优先复用现有字段" }
    ];
  }
  if (currentStatus.value === "confirmed") {
    return [
      { key: "check-applied", label: "检查应用结果" },
      { key: "regen", label: "重新生成本组" },
      { key: "explain-selected", label: "解释选中字段依据" }
    ];
  }
  return [
    { key: "quality-check", label: "质量检查", primary: true },
    { key: "explain-decision", label: "解释决策依据" },
    { key: "prefer-reuse", label: "优先复用标准字段" },
    { key: "regen", label: "重新生成" }
  ];
});

const decisionCounts = computed(() => ({
  reuse: rowCounts.value.reuse,
  create: rowCounts.value.create,
  default: rowCounts.value.default,
  system: rowCounts.value.system,
  skip: rowCounts.value.skip,
  missing: rowCounts.value.manual
}));

const currentApplied = computed(() => !!(current.value && statuses.value[current.value.id] === "confirmed"));
const currentSaved = computed(() => {
  if (!currentApplied.value || !current.value) return false;
  const base = appliedSaveSeq.value[current.value.id];
  if (!Number.isFinite(base)) return false;
  return props.saveSeq > base;
});

const assistantResults = computed(() => workbenchRows.value.map((row) => ({
  targetField: row.targetField,
  targetLabel: row.label,
  decisionType: row.decisionType,
  decisionLabel: decisionLabel(row.decisionType),
  tone: decisionTone(row.decisionType),
  standard: row.decisionType === "default"
    ? (row.defaultValue || "（空）")
    : (row.standardField && row.standardField.name ? row.standardField.name : "—"),
  mapping: row.decisionType === "default"
    ? "不建标准字段"
    : row.decisionType === "manual" ? "待人工处理"
      : row.decisionType === "system" ? "系统派生"
        : row.decisionType === "skip" ? "本组不处理"
          : (row.decisionType === "create" ? "新建字段" : "直接映射"),
  dictionary: row.dictionary ? row.dictionary.dict_code : "",
  confidence: (row.confidence || 0) / 100,
  reason: row.rationale,
  ruleReason: row.rules.map((rule) => [rule.code, rule.description].filter(Boolean).join(" · ")).filter(Boolean).join("；"),
  standardFieldLabel: row.standardField ? (row.standardField.label || row.standardField.name) : "",
  mappingDetail: row.mapping ? mappingTransformSummary(row.mapping) : ""
})));

const assistantIssues = computed(() => activeIssues.value);

const assistantAllClear = computed(() => (
  !!proposal.value && workbenchRows.value.length > 0 && !loading.value && !blocked.value && assistantIssues.value.length === 0
));

// 模型自己也会判断意图；这里先用问句特征决定是否进入问答模式，避免问答时闪出执行过程。
function looksLikeQuestion(text) {
  return /[?？]|吗|呢|哪些|什么|为什么|怎么|如何|多少|是否|解释/.test(String(text || ""));
}

const assistantStatus = computed(() => {
  if (loading.value) return { text: "分析中", tone: "busy" };
  if (blocked.value) return { text: "需要处理", tone: "error" };
  if (workflowRequiresApproval.value) return { text: "待确认", tone: "warn" };
  if (current.value && currentStatus.value === "skipped") return { text: "已跳过", tone: "idle" };
  if (currentSaved.value) return { text: "已保存", tone: "ok" };
  if (currentApplied.value) return { text: "已应用", tone: "ok" };
  if (proposal.value) return { text: "建议已生成", tone: "ok" };
  return { text: "待开始", tone: "idle" };
});

// 本组对话优先；"全部"用于回看其他分组的上下文。
const visibleMessages = computed(() => {
  const list = messages.value || [];
  if (assistantFilter.value === "all" || assistantFilter.value === "chat") return list;
  const id = current.value ? current.value.id : "";
  if (!id) return list;
  return list.filter((message) => !message.groupId || message.groupId === id);
});

// 时间线只展示本轮工作流算出的差异；上一版遗留的差异留给中间栏的差异条。
const workflowDiffForDisplay = computed(() => {
  const diff = workflowDiff.value || {};
  const has = ((diff.addedDecisions || []).length
    + (diff.changedDecisions || []).length
    + (diff.removedDecisions || []).length
    + (diff.addedFields || []).length
    + (diff.removedFields || []).length
    + (diff.addedMappings || []).length
    + (diff.removedMappings || []).length
    + (diff.addedDictionaries || []).length
    + (diff.removedDictionaries || []).length) > 0;
  return has ? diff : null;
});

const assistantEvents = computed(() => {
  const events = [];
  const runKey = workflowRunId.value || "current";
  const list = visibleMessages.value;
  const messageEvent = (message, index) => ({
    id: "msg-" + index + "-" + (message.at || 0),
    type: message.role === "user" ? "user_message" : "assistant_answer",
    text: message.text,
    note: message.note || "",
    groupId: message.groupId || "",
    groupLabel: message.groupLabel || "",
    at: message.at
  });
  // 本轮的过程和结果卡片要落在用户这次提问之后、助手回答之前，
  // 否则回答会被顶到上一版结果卡片上面去。
  let split = list.length;
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index].role === "user") {
      split = index + 1;
      break;
    }
  }
  list.slice(0, split).forEach((message, index) => events.push(messageEvent(message, index)));
  const runAt = runStartedAt.value || 0;
  if (workflowIntent.value && !answering.value) {
    const type = workflowIntent.value.type || "";
    events.push({
      id: "intent-" + runKey,
      type: "intent",
      title: "当前意图",
      typeLabel: INTENT_LABELS[type] || type,
      confidence: workflowIntent.value.confidence,
      at: runAt
    });
  }
  if (workflowPlan.value.length && !answering.value) {
    events.push({
      id: "plan-" + runKey,
      type: "plan",
      title: "执行计划",
      tasks: workflowPlan.value.map((task) => TASK_LABELS[task.type] || task.type),
      at: runAt
    });
  }
  // 运行中把最近的阶段和决策逐条放进对话，生成结束后自动收成一条可展开记录。
  if (!answering.value && (runLog.value.length || progress.value.active)) {
    events.push({
      id: "stage-" + runKey,
      type: "stage",
      title: progress.value.stage ? stageLabel(progress.value.stage) : "执行过程",
      message: progress.value.message,
      done: progress.value.done,
      total: progress.value.total,
      lines: runLog.value.map((line) => ({ kind: line.kind, text: line.text })),
      active: progress.value.active,
      at: runAt
    });
  }
  if (workflowDiffForDisplay.value) {
    events.push({
      id: "diff-" + runKey,
      type: "diff",
      title: "与上一版比较",
      diff: workflowDiffForDisplay.value,
      at: runAt
    });
  }
  if (workflowRequiresApproval.value && !workflowConflicts.value.length) {
    events.push({
      id: "approval-" + runKey,
      type: "approval",
      title: "当前建议需要人工确认",
      text: "批准后工作流会继续执行并回填建议。",
      at: runAt
    });
  }
  // 本轮产生的回答（如果有）排在过程和结果卡片下面。
  list.slice(split).forEach((message, index) => events.push(messageEvent(message, split + index)));
  const lastAt = Number.MAX_SAFE_INTEGER;
  if ((loading.value || answering.value) && liveAnswer.value.trim()) {
    // 模型边生成边显示，避免长回答期间面板看起来卡住。
    events.push({
      id: "live-" + runKey,
      type: "assistant_answer",
      text: liveAnswer.value,
      streaming: true,
      groupId: current.value ? current.value.id : "",
      groupLabel: current.value ? current.value.label : "",
      at: lastAt
    });
  }
  if (error.value) {
    events.push({ id: "error-" + runKey, type: "error", title: "处理失败", text: error.value, at: lastAt });
  }
  // 按发生时间排：老建议卡片不会被顶到最新回答下面。
  return events.sort((left, right) => (left.at || 0) - (right.at || 0));
});

watch(() => props.open, (open) => {
  if (!open) {
    if (controller) controller.abort();
    saveSession();
    return;
  }
  error.value = "";
  notice.value = "";
  if (plan.value.length && loadedClassKey.value !== exposureClassKey.value) {
    resetData();
  }
  if (!plan.value.length) start();
}, { immediate: true });

watch(() => props.saveSeq, () => {
  editedGroups.value = [];
});

watch(exposureClassKey, (key) => {
  if (!props.open || bulkRunning.value || key === loadedClassKey.value) return;
  resetData();
  start();
});

watch(
  [plan, currentIndex, statuses, proposals, previousProposals, proposalTimes, selections, confirmations, appliedStats, messages, activeTarget, assistantOpen, assistantWidth, leftWidth, leftCollapsed, overrides, acknowledged, editedGroups, groupSessions, activeSessionId, sessionCursor],
  () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveSession, 300);
  },
  { deep: true }
);

function resetData() {
  void closeGroupSessions();
  plan.value = [];
  currentIndex.value = 0;
  brief.value = null;
  proposal.value = null;
  statuses.value = {};
  proposals.value = {};
  previousProposals.value = {};
  proposalFindings.value = {};
  proposalConflicts.value = {};
  proposalTimes.value = {};
  selections.value = {};
  confirmations.value = {};
  appliedStats.value = {};
  appliedSaveSeq.value = {};
  messages.value = [];
  progress.value = emptyProgress();
  activeTarget.value = "";
  expandedTarget.value = "";
  overrides.value = {};
  acknowledged.value = {};
  editedGroups.value = [];
  groupFilter.value = "all";
  decisionFilter.value = "all";
  onlyRequired.value = false;
  typeFilter.value = "";
  fieldSearch.value = "";
  proposalTab.value = "overview";
  runLog.value = [];
  liveAnswer.value = "";
  resetWorkflowState();
}

function resetWorkflowState() {
  workflowIntent.value = null;
  workflowPlan.value = [];
  workflowFindings.value = [];
  workflowConflicts.value = [];
  workflowDiff.value = {};
  workflowRequiresApproval.value = false;
  answering.value = false;
  answerPending.value = false;
}

function saveSession() {
  clearTimeout(saveTimer);
  saveTimer = null;
  if (!plan.value.length) return;
  try {
    localStorage.setItem(storageKey.value, JSON.stringify({
      schema: SESSION_SCHEMA,
      plan: plan.value,
      currentIndex: currentIndex.value,
      statuses: statuses.value,
      proposals: proposals.value,
      previousProposals: previousProposals.value,
      proposalFindings: proposalFindings.value,
      proposalConflicts: proposalConflicts.value,
      proposalTimes: proposalTimes.value,
      selections: selections.value,
      confirmations: confirmations.value,
      appliedStats: appliedStats.value,
      appliedSaveSeq: appliedSaveSeq.value,
      messages: messages.value,
      activeTarget: activeTarget.value,
      assistantOpen: assistantOpen.value,
      assistantWidth: assistantWidth.value,
      leftWidth: leftWidth.value,
      leftCollapsed: leftCollapsed.value,
      groupSessions: groupSessions.value,
      activeSessionId: activeSessionId.value,
      sessionCursor: sessionCursor.value,
      assistantFilter: assistantFilter.value,
      groupFilter: groupFilter.value,
      decisionFilter: decisionFilter.value,
      onlyRequired: onlyRequired.value,
      typeFilter: typeFilter.value,
      fieldSearch: fieldSearch.value,
      proposalTab: proposalTab.value,
      overrides: overrides.value,
      acknowledged: acknowledged.value,
      editedGroups: editedGroups.value,
      classes: props.exposureClasses.slice().sort(),
      at: Date.now()
    }));
    storageWarned = false;
  } catch {
    if (!storageWarned) {
      storageWarned = true;
      notice.value = "浏览器存储空间不足，本次对话没有保存；请先导出草稿或清理站点数据。";
    }
  }
}

function restoreMessages(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (typeof item === "string") {
        return { role: "assistant", text: item, note: "", groupId: "", groupLabel: "", at: 0 };
      }
      if (!item || typeof item !== "object" || typeof item.text !== "string" || !item.text) return null;
      return {
        role: item.role === "user" ? "user" : "assistant",
        text: item.text,
        note: item.note ? String(item.note) : "",
        groupId: item.groupId ? String(item.groupId) : "",
        groupLabel: item.groupLabel ? String(item.groupLabel) : "",
        at: Number(item.at) || 0
      };
    })
    .filter(Boolean);
}

function deriveConfirmations(data) {
  const result = {};
  (data.plan || []).forEach((group) => {
    if ((data.statuses || {})[group.id] !== "confirmed") return;
    const selected = ((data.selections || {})[group.id] || {}).decisions;
    if (Array.isArray(selected)) result[group.id] = selected.slice();
  });
  return result;
}

function restoreSession() {
  try {
    const raw = localStorage.getItem(storageKey.value);
    if (!raw) return false;
    const data = JSON.parse(raw);
    if (!Array.isArray(data.plan) || !data.plan.length) return false;
    const savedClasses = Array.isArray(data.classes) ? data.classes.slice().sort() : [];
    const currentClasses = props.exposureClasses.slice().sort();
    if (savedClasses.length !== currentClasses.length || savedClasses.some((code, index) => code !== currentClasses[index])) {
      try { localStorage.removeItem(storageKey.value); } catch { /* ignore */ }
      return false;
    }
    plan.value = data.plan;
    currentIndex.value = Math.min(Number(data.currentIndex) || 0, data.plan.length - 1);
    statuses.value = data.statuses || {};
    proposals.value = data.proposals || {};
    previousProposals.value = data.previousProposals || {};
    proposalFindings.value = data.proposalFindings && typeof data.proposalFindings === "object" ? data.proposalFindings : {};
    proposalConflicts.value = data.proposalConflicts && typeof data.proposalConflicts === "object" ? data.proposalConflicts : {};
    proposalTimes.value = data.proposalTimes || {};
    selections.value = data.selections || {};
    confirmations.value = data.confirmations || deriveConfirmations(data);
    appliedStats.value = data.appliedStats || {};
    appliedSaveSeq.value = data.appliedSaveSeq && typeof data.appliedSaveSeq === "object" ? data.appliedSaveSeq : {};
    messages.value = restoreMessages(data.messages);
    activeTarget.value = String(data.activeTarget || "");
    assistantOpen.value = data.assistantOpen !== false;
    assistantWidth.value = Number(data.assistantWidth) || 380;
    leftWidth.value = Number(data.leftWidth) || 258;
    leftCollapsed.value = data.leftCollapsed === true;
    groupSessions.value = data.groupSessions && typeof data.groupSessions === "object" ? data.groupSessions : {};
    activeSessionId.value = String(data.activeSessionId || "");
    sessionCursor.value = Number(data.sessionCursor) || 0;
    assistantFilter.value = ["group", "all", "chat"].includes(data.assistantFilter) ? data.assistantFilter : "group";
    groupFilter.value = ["all", "pending", "done"].includes(data.groupFilter) ? data.groupFilter : "all";
    decisionFilter.value = ["all", "reuse", "create", "default", "system", "skip", "manual"].includes(data.decisionFilter) ? data.decisionFilter : "all";
    onlyRequired.value = data.onlyRequired === true;
    typeFilter.value = String(data.typeFilter || "");
    fieldSearch.value = String(data.fieldSearch || "");
    proposalTab.value = ["overview", "fields", "dictionaries", "rules", "manual"].includes(data.proposalTab)
      ? data.proposalTab
      : (data.proposalTab === "missing" ? "manual" : "overview");
    overrides.value = data.overrides && typeof data.overrides === "object" ? data.overrides : {};
    acknowledged.value = data.acknowledged && typeof data.acknowledged === "object" ? data.acknowledged : {};
    editedGroups.value = Array.isArray(data.editedGroups) ? data.editedGroups : [];
    return true;
  } catch {
    return false;
  }
}

onMounted(() => window.addEventListener("beforeunload", saveSession));
onBeforeUnmount(() => {
  window.removeEventListener("beforeunload", saveSession);
  stopResize();
  stopAssistantResize();
  clearTimeout(saveTimer);
});

function messageSize(item) {
  return String(item.text || "").length + String(item.note || "").length;
}

function historyForModel() {
  const id = current.value ? current.value.id : "";
  const list = messages.value.filter((item) => (
    item && item.text && (!id || !item.groupId || item.groupId === id)
  ));
  if (!list.length) return [];
  const first = list[0];
  const recent = [];
  let chars = messageSize(first);
  for (let index = list.length - 1; index >= 1; index -= 1) {
    if (recent.length >= MESSAGE_LIMIT - 1) break;
    const item = list[index];
    const size = messageSize(item);
    if (recent.length && chars + size > MESSAGE_CHAR_BUDGET) break;
    recent.unshift(item);
    chars += size;
  }
  return [first, ...recent].map((item) => ({
    role: item.role === "user" ? "user" : "assistant",
    text: item.text,
    note: item.note || "",
    groupId: item.groupId || "",
    groupLabel: item.groupLabel || ""
  }));
}

function sessionEntry(groupId) {
  return (groupId && groupSessions.value[groupId]) || null;
}

function applySessionEvent(data) {
  if (!data || !data.sessionId) return;
  const groupId = current.value ? current.value.id : "";
  const previous = sessionEntry(groupId) || {};
  const entry = {
    sessionId: String(data.sessionId),
    cursor: Number(data.cursor) || 0,
    summary: data.summary && typeof data.summary === "object" ? data.summary : (previous.summary || {}),
    at: Date.now()
  };
  if (groupId) groupSessions.value = { ...groupSessions.value, [groupId]: entry };
  activeSessionId.value = entry.sessionId;
  sessionCursor.value = entry.cursor;
}

function ensureGroupSession(groupId) {
  if (!groupId) return Promise.resolve("");
  if (sessionPromises.has(groupId)) return sessionPromises.get(groupId);
  const task = (async () => {
    const existing = sessionEntry(groupId);
    if (existing && existing.sessionId) {
      try {
        const data = await fetchProductGroupSession(existing.sessionId);
        if (data && (!data.status || data.status === "active")) {
          const entry = {
            sessionId: data.sessionId,
            cursor: Number(data.cursor) || 0,
            summary: data.summary || existing.summary || {},
            at: Date.now()
          };
          groupSessions.value = { ...groupSessions.value, [groupId]: entry };
          activeSessionId.value = entry.sessionId;
          sessionCursor.value = entry.cursor;
          return entry.sessionId;
        }
      } catch (err) {
        // 只有明确的“会话不存在/已关闭”才重建；网络抖动时继续用本地会话。
        if (!err || (err.status !== 404 && err.status !== 409)) return existing.sessionId;
      }
      if (groupSessions.value[groupId]) {
        const next = { ...groupSessions.value };
        delete next[groupId];
        groupSessions.value = next;
      }
      if (activeSessionId.value === existing.sessionId) {
        activeSessionId.value = "";
        sessionCursor.value = 0;
      }
    }
    try {
      const data = await ensureProductGroupSession({
        version: props.version,
        family: props.family,
        groupId
      });
      const entry = {
        sessionId: data.sessionId,
        cursor: Number(data.cursor) || 0,
        summary: data.summary || {},
        at: Date.now()
      };
      groupSessions.value = { ...groupSessions.value, [groupId]: entry };
      if (current.value && current.value.id === groupId) {
        activeSessionId.value = entry.sessionId;
        sessionCursor.value = entry.cursor;
      }
      return entry.sessionId;
    } catch {
      if (current.value && current.value.id === groupId) {
        activeSessionId.value = "";
        sessionCursor.value = 0;
      }
      return "";
    }
  })();
  sessionPromises.set(groupId, task);
  const cleanup = () => {
    if (sessionPromises.get(groupId) === task) sessionPromises.delete(groupId);
  };
  task.then(cleanup, cleanup);
  return task;
}

async function closeGroupSessions() {
  const ids = Object.values(groupSessions.value || {}).map((entry) => entry && entry.sessionId).filter(Boolean);
  groupSessions.value = {};
  activeSessionId.value = "";
  sessionCursor.value = 0;
  sessionPromises.clear();
  await Promise.allSettled(ids.map((sessionId) => closeProductGroupSession(sessionId)));
}

function focusFieldsFor() {
  // 只把用户在表格里明确选中的字段作为上下文，不再从输入文本猜字段。
  return activeTarget.value ? [activeTarget.value] : [];
}

function decisionSummaryPayload() {
  const items = workbenchRows.value.slice(0, 100).map((row) => ({
    target: row.targetField,
    decisionType: row.decisionType,
    standardField: row.standardField ? row.standardField.name : "",
    mappingType: row.mapping ? row.mapping.mappingType : "",
    defaultValue: row.defaultValue || ""
  }));
  return { counts: rowCounts.value, items };
}

function basePayload(action, extra = {}) {
  const draft = props.getDraft ? props.getDraft() : {};
  const id = current.value ? current.value.id : "";
  return {
    action,
    version: props.version,
    family: props.family,
    entryIndex: props.entryIndex,
    groupId: id,
    exposureClasses: props.exposureClasses.slice(),
    sessionId: activeSessionId.value,
    cursor: sessionCursor.value,
    sessionSummary: (sessionEntry(id) && sessionEntry(id).summary) || {},
    focusFields: focusFieldsFor(),
    decisionSummary: decisionSummaryPayload(),
    messages: historyForModel().slice(-4),
    draftStandardFields: (draft && draft.standardFields) || [],
    draftMappings: (draft && draft.mappings) || [],
    draftDirty: !!(draft && draft.dirty),
    currentProposal: proposal.value,
    previousProposal: id ? previousProposals.value[id] || null : null,
    currentSelections: selection.value.decisions,
    ...extra
  };
}

async function start() {
  loading.value = true;
  error.value = "";
  bulkRunning.value = false;
  bulkStop.value = false;
  bulkDone.value = 0;
  bulkTotal.value = 0;
  try {
    if (restoreSession()) {
      loadedClassKey.value = exposureClassKey.value;
      const savedTarget = activeTarget.value;
      await openGroup(currentIndex.value, true);
      activeTarget.value = savedTarget;
      return;
    }
    const data = await assistProductGroup({
      action: "plan",
      version: props.version,
      family: props.family,
      entryIndex: props.entryIndex,
      exposureClasses: props.exposureClasses.slice()
    });
    plan.value = data.groups || [];
    loadedClassKey.value = exposureClassKey.value;
    currentIndex.value = 0;
    statuses.value = {};
    proposals.value = {};
    previousProposals.value = {};
    selections.value = {};
    confirmations.value = {};
    appliedStats.value = {};
    messages.value = [];
    activeTarget.value = "";
    if (plan.value.length) await openGroup(0, true);
  } catch (err) {
    error.value = err.message || "读取监管字段分组失败";
  } finally {
    loading.value = false;
  }
}

async function openGroup(index, internal = false) {
  if (bulkRunning.value && !internal) return;
  if (index < 0 || index >= plan.value.length) return;
  if (controller) controller.abort();
  currentIndex.value = index;
  brief.value = null;
  proposal.value = proposals.value[plan.value[index].id] || null;
  generatedAt.value = "";
  progress.value = emptyProgress();
  runLog.value = [];
  liveAnswer.value = "";
  proposalTab.value = "overview";
  activeTarget.value = "";
  expandedTarget.value = "";
  resetWorkflowState();
  const groupId = plan.value[index].id;
  workflowFindings.value = (proposalFindings.value[groupId] || []).slice();
  workflowConflicts.value = (proposalConflicts.value[groupId] || []).slice();
  briefLoading.value = true;
  try {
    const data = await assistProductGroup(basePayload("brief", { groupId: plan.value[index].id }));
    brief.value = data.group || null;
    proposal.value = proposals.value[plan.value[index].id] || proposal.value;
    if (proposal.value && !selections.value[plan.value[index].id]) selectProposal(proposal.value);
    if (current.value && current.value.id === groupId) await ensureGroupSession(groupId);
  } catch (err) {
    error.value = err.message || "读取本组监管字段失败";
  } finally {
    briefLoading.value = false;
  }
}

function selectProposal(body) {
  if (!current.value) return;
  const id = current.value.id;
  selections.value = {
    ...selections.value,
    [id]: {
      decisions: ((body && body.decisions) || [])
        .filter((item) => item.decisionType !== "missing")
        .map((item) => item.targetField),
      fields: ((body && body.standardFields) || []).map((item) => item.name),
      mappings: ((body && body.mappings) || []).map((item) => item.targetField),
      dictionaries: ((body && body.newDictionaries) || []).map((item) => item.dict_code)
    }
  };
}

function normalizeSelection(raw) {
  if (!raw) return null;
  if (Array.isArray(raw)) return { decisions: raw, fields: [], mappings: [], dictionaries: [] };
  return {
    decisions: Array.isArray(raw.decisions) ? raw.decisions : [],
    fields: Array.isArray(raw.fields) ? raw.fields : [],
    mappings: Array.isArray(raw.mappings) ? raw.mappings : [],
    dictionaries: Array.isArray(raw.dictionaries) ? raw.dictionaries : []
  };
}

function commitProposal(data, preserve = false, previous = null, options = {}) {
  if (!current.value || !data) return;
  const id = current.value.id;
  const groupLabel = current.value.label || id;
  if (previous) {
    previousProposals.value = { ...previousProposals.value, [id]: previous };
  }
  proposal.value = data;
  proposals.value = { ...proposals.value, [id]: data };
  proposalTimes.value = { ...proposalTimes.value, [id]: Date.now() };
  proposalFindings.value = { ...proposalFindings.value, [id]: (workflowFindings.value || []).slice() };
  proposalConflicts.value = { ...proposalConflicts.value, [id]: (workflowConflicts.value || []).slice() };
  generatedAt.value = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });

  const old = selections.value[id];
  const provided = normalizeSelection(options.selection);
  if (provided) {
    selections.value = { ...selections.value, [id]: provided };
  } else if (preserve && old) {
    const targets = (data.decisions || [])
      .filter((item) => item.decisionType !== "missing")
      .map((item) => item.targetField);
    const oldSelected = new Set(old.decisions || []);
    const previousTargets = new Set(((previous && previous.decisions) || []).map((item) => item.targetField));
    const kept = targets.filter((target) => oldSelected.has(target));
    const added = targets.filter((target) => !previousTargets.has(target));
    const keepNewOrSelected = (previousList, nextList, selectedList, keyOf) => {
      const before = new Set((previousList || []).map(keyOf));
      const selected = new Set(selectedList || []);
      return (nextList || [])
        .map(keyOf)
        .filter((key) => selected.has(key) || !before.has(key));
    };
    selections.value = {
      ...selections.value,
      [id]: {
        decisions: kept.concat(added),
        fields: keepNewOrSelected(previous && previous.standardFields, data.standardFields, old.fields, (item) => item.name),
        mappings: keepNewOrSelected(previous && previous.mappings, data.mappings, old.mappings, (item) => item.targetField),
        dictionaries: keepNewOrSelected(previous && previous.newDictionaries, data.newDictionaries, old.dictionaries, (item) => item.dict_code)
      }
    };
  } else {
    selectProposal(data);
  }

  const oldConfirmed = confirmations.value[id] || [];
  let keptConfirmations = [];
  if (preserve && previous) {
    const before = new Map((previous.decisions || []).map((item) => [item.targetField, decisionSignature(item)]));
    const after = new Map((data.decisions || []).map((item) => [item.targetField, item]));
    keptConfirmations = oldConfirmed.filter((target) => {
      const next = after.get(target);
      return !!next && before.get(target) === decisionSignature(next);
    });
  }
  confirmations.value = { ...confirmations.value, [id]: keptConfirmations };
  statuses.value = { ...statuses.value, [id]: "proposal_ready" };

  // 结果由固定的任务概览和配置分析结果承载，对话里只保留模型真正给出的说明。
  const message = String(options.message || data.message || "").trim();
  if (message) {
    const summary = summarizeDecisionList(data.decisions || []);
    messages.value = messages.value.concat([{
      role: "assistant",
      text: message,
      note: message !== summary ? summary : "",
      groupId: id,
      groupLabel,
      at: Date.now()
    }]);
  }
}

function pushRunLine(kind, text) {
  const line = String(text || "").trim();
  if (!line) return;
  runLog.value = runLog.value.concat([{ kind, text: line }]);
}

async function runGeneration(action, options = {}) {
  if (!current.value || props.readOnly || loading.value) return;
  if (controller) controller.abort();
  const token = ++runToken;
  const alive = () => token === runToken;
  const id = current.value.id;
  const groupLabel = current.value.label || id;
  const previous = proposal.value || proposals.value[id] || null;
  const isAnswer = action === "answer";
  answering.value = isAnswer;
  answerPending.value = isAnswer;
  loading.value = !isAnswer;
  runStartedAt.value = Date.now();
  error.value = "";
  notice.value = "";
  liveAnswer.value = "";
  runLog.value = [];
  if (!isAnswer) {
    workflowFindings.value = [];
    workflowConflicts.value = [];
    workflowDiff.value = {};
    workflowRequiresApproval.value = false;
  }
  progress.value = {
    ...emptyProgress(),
    active: true,
    stage: "reading_group",
    message: isAnswer ? "正在读取本组字段、字典和映射…" : "正在准备本组监管字段画像…",
    total: briefFields.value.length
  };
  pushRunLine("status", isAnswer ? "正在读取本组字段、字典和映射…" : "正在准备本组监管字段画像…");
  const payload = basePayload(action);
  let result = null;
  controller = new AbortController();
  try {
    if (typeof assistProductGroupStream === "function") {
      await assistProductGroupStream(payload, {
        status(data) {
          progress.value = {
            ...progress.value,
            stage: data.stage || progress.value.stage,
            message: data.message || progress.value.message,
            total: data.total || progress.value.total
          };
          pushRunLine("status", data && data.message ? data.message : "");
        },
        token(data) {
          if (data && data.text) liveAnswer.value += data.text;
        },
        decision(data) {
          if (!data || !data.decision) return;
          const list = progress.value.decisions.slice();
          if (!list.some((item) => item.targetField === data.decision.targetField)) list.push(data.decision);
          progress.value = {
            ...progress.value,
            decisions: list,
            done: data.done || list.length,
            total: data.total || progress.value.total
          };
          const decision = data.decision;
          const fieldName = decision.standardField && decision.standardField.name;
          pushRunLine("decision", "✓ " + decision.targetField + " · " + (decision.decisionType || "") + (fieldName ? " → " + fieldName : ""));
        },
        field(data) {
          if (!data || !data.field) return;
          progress.value.fields = progress.value.fields.concat([data.field]);
          pushRunLine("field", "＋ 标准字段 " + (data.field.name || ""));
        },
        mapping(data) {
          if (!data || !data.mapping) return;
          progress.value.mappings = progress.value.mappings.concat([data.mapping]);
          const source = data.mapping.sourceField ? " ← " + data.mapping.sourceField : "";
          pushRunLine("mapping", "↳ 映射 " + data.mapping.targetField + source);
        },
        dictionary(data) {
          if (!data || !data.dictionary) return;
          progress.value.dictionaries = progress.value.dictionaries.concat([data.dictionary]);
          pushRunLine("dictionary", "◈ 字典 " + (data.dictionary.dict_code || ""));
        },
        result(data) {
          result = data;
        },
        error(data) {
          error.value = (data && (data.error || data.message)) || "生成失败";
        }
      }, controller.signal);
    }
  } catch (err) {
    if (!alive()) return;
    if (err && err.name === "AbortError") {
      loading.value = false;
      answerPending.value = false;
      progress.value = emptyProgress();
      runLog.value = [];
      return;
    }
    error.value = err.message || "";
  }
  if (!alive()) return;
  if (!result) {
    try {
      result = await assistProductGroup(payload);
    } catch (err) {
      if (!alive()) return;
      error.value = err.message || (isAnswer ? "回答本组问题失败" : (action === "refine" ? "调整本组建议失败" : "生成本组建议失败"));
      progress.value = emptyProgress();
      liveAnswer.value = "";
      runLog.value = [];
      answerPending.value = false;
      loading.value = false;
      controller = null;
      return;
    }
  }
  if (isAnswer) {
    if (!alive()) return;
    const answer = String((result && (result.message || result.reply)) || liveAnswer.value || "").trim();
    messages.value = messages.value.concat([{
      role: "assistant",
      text: answer || "没有返回回答。",
      groupId: id,
      groupLabel,
      at: Date.now()
    }]);
    liveAnswer.value = "";
    progress.value = emptyProgress();
    runLog.value = [];
    answerPending.value = false;
    error.value = "";
    loading.value = false;
    controller = null;
    return;
  }
  progress.value = emptyProgress();
  error.value = "";
  if (!alive()) return;
  answerPending.value = false;
  if (!current.value || current.value.id !== id) {
    runLog.value = [];
    loading.value = false;
    controller = null;
    return;
  }
  pushRunLine("status", "本组建议已生成，结果见下方「本组标准字段、字典与映射决策」。");
  commitProposal(result, options.preserve === true, previous);
  loading.value = false;
  controller = null;
}

function generate() {
  if (useWorkflow.value) runWorkflow("生成本组建议", { intentMode: "action", intentHint: "propose" });
  else runGeneration("propose", { preserve: false });
}

function noteRegenerate(text) {
  if (!current.value || props.readOnly || loading.value || bulkRunning.value) return false;
  const group = current.value;
  messages.value = messages.value.concat([{
    role: "user",
    text,
    groupId: group.id,
    groupLabel: group.label,
    at: Date.now()
  }]);
  return true;
}

function regenerate() {
  if (!noteRegenerate("重新生成本组")) return;
  if (useWorkflow.value) runWorkflow("重新生成本组", { intentMode: "action", intentHint: "propose" });
  else runGeneration("propose", { preserve: true });
}

function regenerateFresh() {
  if (!noteRegenerate("清空勾选后重新生成本组")) return;
  if (current.value) confirmations.value = { ...confirmations.value, [current.value.id]: [] };
  if (useWorkflow.value) runWorkflow("清空勾选后重新生成本组", { reset: true, intentMode: "action", intentHint: "propose" });
  else runGeneration("propose", { preserve: false });
}

function hasMappableTargets(group) {
  const stats = group && group.stats ? group.stats : {};
  return Number(stats.fields || 0) - Number(stats.systemCalc || 0) > 0;
}

function toggleBulk() {
  if (bulkRunning.value) {
    bulkStop.value = true;
    if (controller) controller.abort();
    return;
  }
  generateAll();
}

async function generateAll() {
  if (props.readOnly || loading.value || bulkRunning.value) return;
  const eligible = plan.value
    .map((group, index) => ({ group, index }))
    .filter(({ group }) => (
      hasMappableTargets(group)
      && !proposals.value[group.id]
      && !["confirmed", "skipped"].includes(statuses.value[group.id])
    ));
  if (!eligible.length) {
    notice.value = "所有未处理分组都已经生成过建议。";
    return;
  }
  bulkRunning.value = true;
  bulkStop.value = false;
  bulkDone.value = 0;
  bulkTotal.value = eligible.length;
  notice.value = "";
  error.value = "";
  const failed = [];
  const skipped = [];
  for (const { group, index } of eligible) {
    if (!props.open || bulkStop.value) break;
    await openGroup(index, true);
    if (!props.open) break;
    if (!brief.value) {
      failed.push(group.label);
      error.value = "";
      continue;
    }
    if (!(brief.value.fields || []).some((field) => !field.systemCalc)) {
      skipped.push(group.label);
      continue;
    }
    await runWorkflow("生成本组建议", { intentMode: "action", intentHint: "propose", bulk: true });
    if (error.value) {
      failed.push(group.label);
      error.value = "";
    } else {
      bulkDone.value += 1;
    }
  }
  bulkRunning.value = false;
  if (bulkStop.value) {
    notice.value = "已停止：完成 " + bulkDone.value + " / " + bulkTotal.value + " 组。";
    bulkStop.value = false;
    return;
  }
  const parts = ["已生成 " + bulkDone.value + " 组建议"];
  if (skipped.length) parts.push("跳过 " + skipped.length + " 组（仅系统计算字段）");
  if (failed.length) parts.push("失败 " + failed.length + " 组：" + failed.join("、"));
  notice.value = parts.join("；") + "。请逐组确认后保存。";
}

function draftDigest() {
  const draft = props.getDraft ? props.getDraft() : {};
  const text = JSON.stringify({ draft, selection: selections.value[current.value ? current.value.id : ""] || {} });
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return "client:" + (hash >>> 0).toString(16);
}

function groupPayload(text, options = {}) {
  const id = current.value ? current.value.id : "";
  const selectionToSend = options.reset ? emptySelection() : (selections.value[id] || emptySelection());
  const payload = {
    ...basePayload("auto"),
    text,
    intentMode: options.intentMode || "model",
    intentHint: options.intentHint || "",
    focusFields: options.focusFields || focusFieldsFor(),
    threadId: activeSessionId.value || workflowThreadId.value || [props.version || "", props.family || "", id].join(":"),
    runId: options.resume
      ? (workflowRunId.value || ("RUN-" + Date.now().toString(36).toUpperCase()))
      : ("RUN-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase()),
    proposalId: workflowProposalId.value || (proposal.value && proposal.value.id) || "",
    draftDigest: draftDigest(),
    selection: selectionToSend,
    constraints: options.constraints || [],
    baseDraftDigest: workflowDraftDigest.value,
    approvalStatus: options.approval ? "approved" : ""
  };
  lastWorkflowPayload.value = payload;
  return payload;
}

function pushWorkflowDecision(data) {
  if (!data || !data.decision) return;
  const list = progress.value.decisions.slice();
  if (!list.some((item) => item.targetField === data.decision.targetField)) list.push(data.decision);
  progress.value = { ...progress.value, decisions: list, done: data.done || list.length, total: data.total || progress.value.total };
}

function handleWorkflowEvents(handlers, alive = () => true, onIntent = null) {
  const wrap = (fn) => (data) => { if (alive()) fn(data); };
  return {
    status: wrap((data) => handlers.status(data)),
    intent: wrap((data) => {
      workflowIntent.value = (data && data.intent) || null;
      if (onIntent) onIntent(data && data.intent);
    }),
    plan: wrap((data) => { workflowPlan.value = data.plan || []; }),
    token: wrap((data) => { if (data && data.text) liveAnswer.value += data.text; }),
    decision: wrap(pushWorkflowDecision),
    field: wrap((data) => { if (data && data.field) progress.value.fields = progress.value.fields.concat([data.field]); }),
    mapping: wrap((data) => { if (data && data.mapping) progress.value.mappings = progress.value.mappings.concat([data.mapping]); }),
    dictionary: wrap((data) => { if (data && data.dictionary) progress.value.dictionaries = progress.value.dictionaries.concat([data.dictionary]); }),
    review: wrap((data) => { if (data && data.finding) workflowFindings.value = workflowFindings.value.concat([data.finding]); }),
    diff: wrap((data) => { workflowDiff.value = data.diff || {}; }),
    proposal: wrap((data) => { if (data && data.proposal) { workflowProposalId.value = (data.proposal && data.proposal.id) || workflowProposalId.value; } }),
    conflict: wrap((data) => { if (data && data.conflict) workflowConflicts.value = workflowConflicts.value.concat([data.conflict]); }),
    approval_required: wrap(() => { workflowRequiresApproval.value = true; }),
    session: wrap((data) => applySessionEvent(data)),
    result: wrap((data) => handlers.result(data)),
    error: wrap((data) => handlers.error(data))
  };
}

function storeBackgroundResult(groupId, result) {
  if (!groupId || !result) return;
  const group = plan.value.find((item) => item.id === groupId);
  const label = group ? group.label : groupId;
  if (result.proposal) {
    const proposalData = result.proposal;
    const provided = normalizeSelection(result.selection);
    proposals.value = { ...proposals.value, [groupId]: proposalData };
    proposalTimes.value = { ...proposalTimes.value, [groupId]: Date.now() };
    proposalFindings.value = { ...proposalFindings.value, [groupId]: (result.reviewFindings || []).slice() };
    proposalConflicts.value = { ...proposalConflicts.value, [groupId]: (result.conflicts || []).slice() };
    selections.value = {
      ...selections.value,
      [groupId]: provided || {
        decisions: (proposalData.decisions || []).filter((item) => item.decisionType !== "missing").map((item) => item.targetField),
        fields: (proposalData.standardFields || []).map((item) => item.name),
        mappings: (proposalData.mappings || []).map((item) => item.targetField),
        dictionaries: (proposalData.newDictionaries || []).map((item) => item.dict_code)
      }
    };
    confirmations.value = { ...confirmations.value, [groupId]: [] };
    statuses.value = { ...statuses.value, [groupId]: "proposal_ready" };
  }
  const message = String(result.message || (result.proposal && result.proposal.message) || "").trim();
  if (message) {
    messages.value = messages.value.concat([{
      role: "assistant",
      text: message,
      groupId,
      groupLabel: label,
      at: Date.now()
    }]);
  }
}

async function runWorkflow(text, options = {}) {
  if (!current.value || props.readOnly || loading.value || (bulkRunning.value && !options.bulk)) return;
  const groupId = current.value.id;
  await ensureGroupSession(groupId);
  if (!current.value || current.value.id !== groupId) return;
  // 新请求替换上一轮：旧请求的流式回调通过 runToken 失效。
  if (controller) controller.abort();
  const token = ++runToken;
  const alive = () => token === runToken;
  const answerMode = !options.resume && looksLikeQuestion(text);
  answering.value = answerMode;
  answerPending.value = answerMode;
  loading.value = !answerMode;
  const id = current.value.id;
  const previous = proposal.value || proposals.value[id] || null;
  runStartedAt.value = Date.now();
  error.value = "";
  notice.value = "";
  liveAnswer.value = "";
  runLog.value = [];
  workflowIntent.value = null;
  workflowPlan.value = [];
  workflowFindings.value = [];
  workflowConflicts.value = [];
  workflowDiff.value = {};
  workflowRequiresApproval.value = false;
  progress.value = { ...emptyProgress(), active: true, stage: "reading_group", message: "正在准备分组智能配置…", total: briefFields.value.length };
  pushRunLine("status", "正在准备分组智能配置…");
  controller = new AbortController();
  const payload = groupPayload(text, options);
  workflowRunId.value = payload.runId;
  workflowThreadId.value = payload.threadId;
  workflowDraftDigest.value = payload.draftDigest;
  const api = options.resume ? assistProductGroupWorkflowResume : assistProductGroupWorkflow;
  try {
    await api(payload, handleWorkflowEvents({
      status(data) {
        progress.value = {
          ...progress.value,
          stage: data.stage || progress.value.stage,
          message: data.message || progress.value.message,
          total: data.total || progress.value.total
        };
        pushRunLine("status", data.message || "");
      },
      result(result) {
        if (!result) return;
        if (!current.value || current.value.id !== id) {
          // 用户在等待期间切到了其它分组：结果仍要写回原分组，切回来时不能丢。
          storeBackgroundResult(id, result);
          return;
        }
        workflowIntent.value = result.intent ? { type: result.intent, confidence: result.confidence, plan: result.plan } : workflowIntent.value;
        workflowPlan.value = result.plan || workflowPlan.value;
        workflowFindings.value = result.reviewFindings || workflowFindings.value;
        workflowConflicts.value = result.conflicts || workflowConflicts.value;
        workflowDiff.value = result.diff || workflowDiff.value;
        workflowRequiresApproval.value = !!result.requiresApproval;
        workflowProposalId.value = result.proposalId || workflowProposalId.value;
        if (result.intent === "answer") {
          const answer = String(result.message || liveAnswer.value || "").trim();
          if (answer) {
            messages.value = messages.value.concat([{
              role: "assistant",
              text: answer,
              groupId: id,
              groupLabel: current.value ? current.value.label : id,
              at: Date.now()
            }]);
          }
          liveAnswer.value = "";
          runLog.value = [];
          answerPending.value = false;
          progress.value = emptyProgress();
          return;
        }
        if (result.proposal) {
          commitProposal(result.proposal, !options.reset, previous, {
            selection: result.selection,
            message: result.message || result.proposal.message || ""
          });
        } else if (result.message) {
          messages.value = messages.value.concat([{
            role: "assistant",
            text: String(result.message),
            groupId: id,
            groupLabel: current.value ? current.value.label : id,
            at: Date.now()
          }]);
        }
        progress.value = emptyProgress();
      },
      error(data) {
        answerPending.value = false;
        error.value = (data && (data.error || data.message)) || "分组智能配置失败";
      }
    }, alive, (intent) => {
      // 意图确定后校准模式：问答不显示执行过程，配置调整恢复正常的运行状态。
      const isAnswer = (intent && intent.type) === "answer";
      answering.value = isAnswer;
      answerPending.value = isAnswer;
      loading.value = !isAnswer;
      progress.value = { ...progress.value, active: !isAnswer };
    }), controller.signal);
    if (!alive()) return;
    // 工作流已是唯一处理路径；模型 JSON 异常时提示重试，不再回退到旧的流式接口。
    if (!answering.value && !options.resume && error.value && /Expecting|delimiter|JSON|模型没有返回/.test(error.value)) {
      error.value = "模型返回格式异常，未能生成调整方案。请重试，或直接在表格里逐字段调整。";
    }
  } catch (err) {
    if (!alive()) return;
    if (err && err.name === "AbortError") {
      loading.value = false;
      answerPending.value = false;
      progress.value = emptyProgress();
      return;
    }
    error.value = err.message || "分组智能配置失败";
    answering.value = false;
    answerPending.value = false;
    // 输入框的文本只走工作流；失败时提示重试，不切回旧的本地/旧流式处理。
    loading.value = false;
  } finally {
    if (alive()) {
      loading.value = false;
      answerPending.value = false;
      progress.value = emptyProgress();
      controller = null;
    }
  }
}

async function resumeWorkflow() {
  if (!lastWorkflowPayload.value) return;
  await runWorkflow(lastWorkflowPayload.value.text || "继续", { resume: true, approval: true });
}

async function applyReviewFinding(finding) {
  if (!finding || loading.value || props.readOnly) return;
  const text = String(finding.suggestedAction || ("按检查建议调整 " + (finding.targetField || "本组字段"))).trim();
  const group = current.value;
  messages.value = messages.value.concat([{
    role: "user",
    text,
    groupId: group ? group.id : "",
    groupLabel: group ? group.label : "",
    at: Date.now()
  }]);
  await runWorkflow(text);
  if (finding.targetField) locateTarget(finding.targetField, "assistant");
}

function armRunTimeout(limit = 240000, message = "生成超过 4 分钟，已停止。请重试，或直接在表格里逐字段调整。") {
  if (runTimer) window.clearTimeout(runTimer);
  runTimer = window.setTimeout(() => {
    runTimer = null;
    if (!loading.value && !answerPending.value) return;
    cancelRun(message);
  }, limit);
}

function disarmRunTimeout() {
  if (!runTimer) return;
  window.clearTimeout(runTimer);
  runTimer = null;
}

function cancelRun(message = "") {
  if (!loading.value && !answerPending.value && !progress.value.active) return;
  runToken += 1;
  if (controller) controller.abort();
  controller = null;
  loading.value = false;
  answering.value = false;
  answerPending.value = false;
  liveAnswer.value = "";
  progress.value = emptyProgress();
  const id = current.value ? current.value.id : "";
  if (id) {
    workflowFindings.value = (proposalFindings.value[id] || []).slice();
    workflowConflicts.value = (proposalConflicts.value[id] || []).slice();
  }
  if (message) {
    error.value = message;
    notice.value = "";
  } else {
    error.value = "";
    notice.value = "已停止本次生成。可以重试，或直接在表格里逐字段调整。";
  }
}

watch([loading, answerPending], ([isLoading, isAnswering]) => {
  if (isLoading) armRunTimeout(240000);
  else if (isAnswering) armRunTimeout(120000, "回答超过 2 分钟，已停止。请重试，或直接查看表格中的字段。");
  else disarmRunTimeout();
});

function cancelAnswer() {
  if (!answering.value && !answerPending.value) return;
  runToken += 1;
  if (controller) controller.abort();
  controller = null;
  loading.value = false;
  answering.value = false;
  answerPending.value = false;
  liveAnswer.value = "";
  runLog.value = [];
  progress.value = emptyProgress();
  notice.value = "已停止本次回答。";
}

async function handleAssistantSend(text) {
  const value = String(text || "").trim();
  if (!value || loading.value || props.readOnly) return;
  if (answerPending.value) {
    notice.value = "当前仍在处理上一条消息，请稍候或点「停止」后再发送。";
    return;
  }
  const group = current.value;
  messages.value = messages.value.concat([{
    role: "user",
    text: value,
    groupId: group ? group.id : "",
    groupLabel: group ? group.label : "",
    at: Date.now()
  }]);
  // 输入框自由文本一律交给分组工作流的模型意图识别，不在浏览器里改决策。
  await runWorkflow(value);
}

async function retryWorkflow() {
  if (lastWorkflowPayload.value && lastWorkflowPayload.value.text) {
    await runWorkflow(lastWorkflowPayload.value.text);
    return;
  }
  regenerate();
}

async function fixAllFindings() {
  const actions = workflowFindings.value.map((finding) => finding.suggestedAction).filter(Boolean);
  if (!actions.length) return;
  await handleAssistantSend("按检查建议调整：" + actions.join("；"));
}

function focusDiff() {
  const diff = document.querySelector(".pgw-diff-wrap");
  if (diff) diff.scrollIntoView({ block: "center", behavior: "smooth" });
}

async function copyResult() {
  const text = proposal.value ? (proposal.value.summary || summarizeDecisionList(proposal.value.decisions || [])) : "";
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    notice.value = "已复制本组配置结果。";
  } catch {
    notice.value = "复制失败，请手动选择文本。";
  }
}

function focusDecisionSection() {
  nextTick(() => {
    const section = document.querySelector(".wzw");
    if (!section) return;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    section.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
  });
}

function focusDecisionType(type) {
  if (!type) return;
  decisionFilter.value = type;
  proposalTab.value = "overview";
  focusDecisionSection();
}

function openProposalTab(tab) {
  if (!tab) return;
  const next = tab === "missing" ? "manual" : tab;
  if (next !== "overview" && !proposal.value) return;
  proposalTab.value = next;
  if (next === "overview") focusDecisionSection();
}

function handleIssueAction(issue) {
  if (!issue) return;
  if (issue.action === "fix") {
    if (issue.finding) applyReviewFinding(issue.finding);
    return;
  }
  if (!issue.targetField) {
    openProposalTab("overview");
    return;
  }
  locateTarget(issue.targetField, "decision");
}

function handleAssistantAction(payload) {
  const key = payload && payload.key;
  if (key === "apply-finding") { applyReviewFinding(payload.finding); return; }
  if (key === "apply-issue-finding") { applyReviewFinding(payload.finding); return; }
  if (key === "approve") { resumeWorkflow(); return; }
  if (key === "regenerate" || key === "regen") { regenerate(); return; }
  if (key === "generate") { generate(); return; }
  if (key === "apply-group") { applyGroup(); return; }
  if (key === "retry") { retryWorkflow(); return; }
  if (key === "fix-all") { fixAllFindings(); return; }
  if (key === "focus-diff") { focusDiff(); return; }
  if (key === "copy-result") { copyResult(); return; }
  if (key === "keep") { notice.value = "已保留当前草稿，未应用模型建议。"; return; }
  if (key === "focus-type") { focusDecisionType(payload.type); return; }
  if (key === "open-tab") { openProposalTab(payload.tab); return; }
  if (key === "locate-field") { locateTarget(payload.targetField, "decision"); return; }
  if (key === "adopt-field") {
    const target = payload.targetField;
    if (!target || !current.value) return;
    const groupId = current.value.id;
    const hasOverride = Object.prototype.hasOwnProperty.call(overrides.value[groupId] || {}, target);
    if (hasOverride) revertRow(target);
    const field = briefFields.value.find((item) => item.name === target);
    const base = field ? baseDecisionFor(field) : null;
    if (base && normalizeDecision(base.decisionType) !== "manual" && base.decisionType !== "system") {
      const currentSelection = selections.value[groupId] || emptySelection();
      if (!(currentSelection.decisions || []).includes(target)) {
        markGroupDirty(groupId);
        selections.value = {
          ...selections.value,
          [groupId]: { ...currentSelection, decisions: (currentSelection.decisions || []).concat([target]) }
        };
      }
    }
    notice.value = "已采纳 " + target + " 的模型建议。";
    return;
  }
  if (key === "explain-field") {
    if (payload.targetField) locateTarget(payload.targetField, "decision");
    handleAssistantSend("请解释 " + payload.targetField + " 的处理依据");
    return;
  }
  if (key === "issue-action") { handleIssueAction(payload.issue); return; }
  if (key === "acknowledge-issue") { acknowledgeIssue(payload.issue); return; }
  if (key === "open-summary") { openSummary(); return; }
  if (key === "history") { historyOpen.value = true; return; }
  if (key === "restore-history") { restorePreviousProposal(); return; }
  if (key === "clear-context") { activeTarget.value = ""; return; }
  if (payload && payload.label) handleAssistantSend(payload.label);
}

function resetAssistantWidth() {
  assistantWidth.value = 380;
}

function markGroupDirty(groupId) {
  if (!groupId) return;
  // 用户一改草稿，上一轮“草稿已变化”的检查结论就失效了。
  const dropStale = (list) => (list || []).filter((item) => !(item && item.code === "DRAFT_STALE"));
  if (workflowFindings.value.some((item) => item && item.code === "DRAFT_STALE")) {
    workflowFindings.value = dropStale(workflowFindings.value);
  }
  if ((proposalFindings.value[groupId] || []).some((item) => item && item.code === "DRAFT_STALE")) {
    proposalFindings.value = { ...proposalFindings.value, [groupId]: dropStale(proposalFindings.value[groupId]) };
  }
  if (!editedGroups.value.includes(groupId)) {
    editedGroups.value = editedGroups.value.concat([groupId]);
  }
  if (statuses.value[groupId] === "confirmed") {
    statuses.value = { ...statuses.value, [groupId]: "proposal_ready" };
    const seq = { ...appliedSaveSeq.value };
    delete seq[groupId];
    appliedSaveSeq.value = seq;
  }
}

function toggleSelection(kind, value) {
  if (!current.value) return;
  const id = current.value.id;
  const currentSelection = selections.value[id] || emptySelection();
  const list = currentSelection[kind] || [];
  const next = list.includes(value) ? list.filter((item) => item !== value) : list.concat(value);
  if (kind === "decisions") markGroupDirty(id);
  if (kind === "decisions" && list.includes(value)) {
    confirmations.value = {
      ...confirmations.value,
      [id]: (confirmations.value[id] || []).filter((target) => target !== value)
    };
  }
  selections.value = {
    ...selections.value,
    [id]: { ...currentSelection, [kind]: next }
  };
}

function selectAllDecisions() {
  if (!current.value || props.readOnly) return;
  const id = current.value.id;
  markGroupDirty(id);
  const targets = workbenchRows.value
    .filter((row) => row.decisionType !== "system" && row.decisionType !== "manual")
    .map((row) => row.targetField);
  selections.value = {
    ...selections.value,
    [id]: { decisions: targets, fields: [], mappings: [], dictionaries: [] }
  };
}

function clearDecisions() {
  if (!current.value || props.readOnly) return;
  const id = current.value.id;
  markGroupDirty(id);
  confirmations.value = { ...confirmations.value, [id]: [] };
  selections.value = {
    ...selections.value,
    [id]: { decisions: [], fields: [], mappings: [], dictionaries: [] }
  };
}

function updateRow(targetField, patch) {
  if (!current.value || props.readOnly) return;
  const groupId = current.value.id;
  const groupOverrides = overrides.value[groupId] || {};
  const row = workbenchRows.value.find((item) => item.targetField === targetField);
  if (!row) return;
  markGroupDirty(groupId);
  const next = { ...(groupOverrides[targetField] || {}), ...patch };
  const type = normalizeDecision(next.decisionType || row.decisionType);
  if (patch.decisionType) {
    const field = row.field || {};
    const profile = field.profile || {};
    if (type === "reuse" || type === "create") {
      if (!Object.prototype.hasOwnProperty.call(patch, "standardFieldName")) {
        next.standardFieldName = next.standardFieldName
          || (row.standardField && row.standardField.name)
          || (profile.standardField && profile.standardField.name)
          || "";
      }
      if (!Object.prototype.hasOwnProperty.call(patch, "dictionaryCode")) {
        next.dictionaryCode = next.dictionaryCode || (row.dictionary && row.dictionary.dict_code) || "";
      }
    } else if (type === "default") {
      if (!Object.prototype.hasOwnProperty.call(patch, "defaultValue")) {
        next.defaultValue = next.defaultValue
          || row.defaultValue
          || (profile.mapping && profile.mapping.defaultValue)
          || "";
      }
    } else {
      next.standardFieldName = "";
      next.dictionaryCode = "";
      next.defaultValue = "";
    }
  }
  overrides.value = {
    ...overrides.value,
    [groupId]: { ...groupOverrides, [targetField]: next }
  };
  const id = groupId;
  const currentSelection = selections.value[id] || emptySelection();
  const list = currentSelection.decisions || [];
  if (type === "manual" || type === "system") {
    if (list.includes(targetField)) {
      selections.value = { ...selections.value, [id]: { ...currentSelection, decisions: list.filter((item) => item !== targetField) } };
    }
  } else if (!list.includes(targetField)) {
    selections.value = { ...selections.value, [id]: { ...currentSelection, decisions: list.concat([targetField]) } };
  }
  confirmations.value = {
    ...confirmations.value,
    [id]: (confirmations.value[id] || []).filter((target) => target !== targetField)
  };
}

function revertRow(targetField) {
  if (!current.value || props.readOnly) return;
  const groupId = current.value.id;
  const groupOverrides = { ...(overrides.value[groupId] || {}) };
  delete groupOverrides[targetField];
  markGroupDirty(groupId);
  overrides.value = { ...overrides.value, [groupId]: groupOverrides };
  const field = briefFields.value.find((item) => item.name === targetField)
    || { name: targetField, label: targetField, type: "string" };
  const base = baseDecisionFor(field);
  if (normalizeDecision(base.decisionType) === "manual" || base.decisionType === "system") {
    const currentSelection = selections.value[groupId] || emptySelection();
    selections.value = {
      ...selections.value,
      [groupId]: { ...currentSelection, decisions: (currentSelection.decisions || []).filter((item) => item !== targetField) }
    };
  }
}

function batchSet(key) {
  if (!current.value || props.readOnly) return;
  markGroupDirty(current.value.id);
  const scope = workbenchRows.value.filter((row) => {
    if (onlyRequired.value && !row.required) return false;
    if (typeFilter.value && row.type !== typeFilter.value) return false;
    if (decisionFilter.value !== "all" && row.decisionType !== decisionFilter.value) return false;
    return row.decisionType !== "system";
  });
  if (key === "required") {
    const targets = scope.filter((row) => row.required).map((row) => row.targetField);
    const id = current.value.id;
    const currentSelection = selections.value[id] || emptySelection();
    selections.value = {
      ...selections.value,
      [id]: { ...currentSelection, decisions: Array.from(new Set([...(currentSelection.decisions || []), ...targets])) }
    };
    return;
  }
  const type = ["reuse", "default", "skip", "manual"].includes(key) ? key : "reuse";
  scope.forEach((row) => updateRow(row.targetField, { decisionType: type }));
}

function applyProblems() {
  const problems = [];
  workbenchRows.value
    .filter((row) => row.selected && row.decisionType !== "manual" && row.decisionType !== "system")
    .forEach((row) => {
      if ((row.decisionType === "reuse" || row.decisionType === "create") && (!row.standardField || !row.standardField.name)) {
        problems.push(row.targetField + " 缺少标准字段");
      }
      if (row.decisionType === "default" && !String(row.defaultValue || "").trim()) {
        problems.push(row.targetField + " 默认值为空");
      }
    });
  return problems;
}

function applyGroup(continueNext = false) {
  if (bulkRunning.value || props.readOnly || !current.value || !proposal.value) return;
  if (blocked.value) {
    error.value = "存在冲突决策，请先在右侧助手里按建议调整后再应用。";
    assistantOpen.value = true;
    return;
  }
  const problems = applyProblems();
  if (problems.length) {
    error.value = "请先在在线配置里补全：" + problems.join("；");
    return;
  }
  const chosen = workbenchRows.value.filter((row) => row.selected && row.decisionType !== "manual");
  if (!chosen.length) {
    error.value = "请至少选择一个字段后再确认本组。";
    return;
  }
  const fields = [];
  const mappings = [];
  const dictionaries = [];
  const addField = (field) => {
    if (!field || !field.name || fields.some((item) => item.name === field.name)) return;
    fields.push(field);
  };
  const addMapping = (mapping) => {
    if (!mapping || !mapping.targetField || mappings.some((item) => item.targetField === mapping.targetField)) return;
    mappings.push(mapping);
  };
  const addDictionary = (dict) => {
    if (!dict || !dict.dict_code || dictionaries.some((item) => item.dict_code === dict.dict_code)) return;
    dictionaries.push(dict);
  };
  const dictionaryByCode = new Map();
  newDictionaries.value.forEach((dict) => {
    if (dict && dict.dict_code) dictionaryByCode.set(dict.dict_code, dict);
  });
  const draft = props.getDraft ? props.getDraft() : {};
  const existingStandardNames = new Set(((draft && draft.standardFields) || []).map((field) => field.name));

  chosen.forEach((row) => {
    if (row.decisionType === "reuse" || row.decisionType === "create") {
      if (row.standardField && row.standardField.name) {
        const standardName = row.standardField.name;
        // 复用已有标准字段时不重复写字段定义，避免把真实分组/字典覆盖成默认值。
        if (!existingStandardNames.has(standardName)) {
          addField({
            name: standardName,
            label: row.standardField.label && row.standardField.label !== standardName
              ? row.standardField.label
              : row.label || standardName,
            labelEn: row.standardField.labelEn || "",
            group: row.standardField.group || "",
            type: row.standardField.type || row.type || "string",
            inputMode: row.standardField.inputMode === "default" ? "default" : "manual",
            defaultValue: row.standardField.defaultValue || "",
            required: !!row.required,
            dictionary: row.dictionary ? row.dictionary.dict_code : "",
            description: row.standardField.description || row.label,
            enumValues: row.enumValues || []
          });
        }
        addMapping({
          targetField: row.targetField,
          sourceField: standardName,
          mappingType: "direct",
          defaultValue: row.defaultValue || null
        });
      }
      if (row.dictionary && row.dictionary.dict_code) {
        const full = dictionaryByCode.get(row.dictionary.dict_code);
        if (full && (full.items || []).length) addDictionary(full);
      }
    } else if (row.decisionType === "default") {
      addMapping({
        targetField: row.targetField,
        sourceField: "",
        mappingType: "constant",
        defaultValue: row.defaultValue
      });
    }
  });

  const hasOutput = chosen.length > 0 || fields.length > 0 || mappings.length > 0;
  if (newGroups.value.length && hasOutput) emit("apply-groups", newGroups.value);
  if (dictionaries.length && hasOutput) emit("apply-dictionaries", dictionaries);
  if (fields.length) emit("apply-fields", fields);
  if (mappings.length) emit("apply-mappings", mappings);
  const id = current.value.id;
  statuses.value = { ...statuses.value, [id]: "confirmed" };
  appliedSaveSeq.value = { ...appliedSaveSeq.value, [id]: props.saveSeq };
  confirmations.value = { ...confirmations.value, [id]: chosen.map((item) => item.targetField) };
  resetWorkflowState();
  const remainingFindings = { ...proposalFindings.value };
  const remainingConflicts = { ...proposalConflicts.value };
  delete remainingFindings[id];
  delete remainingConflicts[id];
  proposalFindings.value = remainingFindings;
  proposalConflicts.value = remainingConflicts;
  appliedStats.value = {
    ...appliedStats.value,
    [id]: {
      decisions: chosen.length,
      fields: fields.length,
      mappings: mappings.length,
      dictionaries: dictionaries.length,
      proposedDecisions: workbenchRows.value.length,
      proposedFields: proposalFields.value.length,
      proposedMappings: proposalMappings.value.length
    }
  };
  error.value = "";
  notice.value = "本组已应用到本地草稿：决策 " + chosen.length + " 条、字段 " + fields.length + " 个、映射 " + mappings.length + " 条、字典 " + dictionaries.length + " 个，尚未保存。";
  if (continueNext) nextGroup();
}

function acknowledgeIssue(issue) {
  if (!current.value || !issue || !issue.id) return;
  const id = current.value.id;
  const set = new Set(acknowledged.value[id] || []);
  set.add(issue.id);
  acknowledged.value = { ...acknowledged.value, [id]: Array.from(set) };
}

function askAssistantForField(targetField) {
  if (!targetField) return;
  activeTarget.value = targetField;
  assistantOpen.value = true;
  assistantFilter.value = "group";
  proposalTab.value = "overview";
  expandedTarget.value = targetField;
  const field = briefFields.value.find((item) => item.name === targetField);
  assistantDraft.value = "请优化 " + targetField + (field && field.label ? "（" + field.label + "）" : "") + " 的处理配置，并说明依据。";
}

function openSummary() {
  summaryOpen.value = true;
}

function selectDecisionFilter(key) {
  decisionFilter.value = key || "all";
  proposalTab.value = "overview";
}

const headerStatusText = computed(() => {
  if (!current.value) return "未生成";
  if (currentStatus.value === "confirmed") return "已确认";
  if (currentStatus.value === "skipped") return "已跳过";
  if (currentStatus.value === "proposal_ready" || proposal.value) return "建议已生成";
  return "未生成";
});
const headerStatusTone = computed(() => {
  if (!current.value) return "pending";
  const hasContent = !!proposal.value || Object.keys(overrides.value[current.value.id] || {}).length > 0;
  if (!hasContent && currentStatus.value === "pending") return "pending";
  return groupStatusInfo(
    current.value.id,
    proposal.value,
    hasContent ? workbenchRows.value.filter((row) => row.decisionType === "manual").length : null
  ).tone;
});
const headerGeneratedAt = computed(() => {
  if (!current.value) return "";
  const at = proposalTimes.value[current.value.id];
  return at ? formatClock(at) : (generatedAt.value || "");
});
const activeTargetLabel = computed(() => {
  if (!activeTarget.value) return "";
  const field = briefFields.value.find((item) => item.name === activeTarget.value);
  return field ? field.label : "";
});

function jumpToGroup(index) {
  summaryOpen.value = false;
  if (index >= 0 && index < plan.value.length) openGroup(index);
}

const historyItems = computed(() => {
  if (!current.value) return [];
  const id = current.value.id;
  const items = [];
  if (proposal.value) {
    items.push({
      key: "current",
      label: "当前建议",
      time: proposalTimes.value[id] ? formatClock(proposalTimes.value[id]) : "",
      current: true
    });
  }
  if (previousProposals.value[id]) {
    items.push({ key: "previous", label: "上一版建议", time: "", current: false });
  }
  return items;
});

function restorePreviousProposal() {
  if (!current.value) return;
  const id = current.value.id;
  const previous = previousProposals.value[id];
  if (!previous) return;
  const currentBody = proposals.value[id] || proposal.value;
  proposals.value = { ...proposals.value, [id]: previous };
  previousProposals.value = { ...previousProposals.value, [id]: currentBody };
  proposal.value = previous;
  proposalTimes.value = { ...proposalTimes.value, [id]: Date.now() };
  statuses.value = { ...statuses.value, [id]: "proposal_ready" };
  selectProposal(previous);
  overrides.value = { ...overrides.value, [id]: {} };
  confirmations.value = { ...confirmations.value, [id]: [] };
  historyOpen.value = false;
  notice.value = "已恢复上一版建议（尚未应用）。";
}

function skipGroup() {
  if (bulkRunning.value || !current.value || props.readOnly) return;
  const id = current.value.id;
  statuses.value = { ...statuses.value, [id]: "skipped" };
  confirmations.value = { ...confirmations.value, [id]: [] };
  resetWorkflowState();
  const remaining = { ...proposalFindings.value };
  const remainingConflicts = { ...proposalConflicts.value };
  delete remaining[id];
  delete remainingConflicts[id];
  proposalFindings.value = remaining;
  proposalConflicts.value = remainingConflicts;
  nextGroup();
}

async function resetFlow() {
  if (bulkRunning.value) return;
  const yes = await askConfirm(
    "重置会删除当前版本和产品族的本地分组进度、勾选与确认状态，并重新拉取分组计划。",
    { title: "重置分组进度", confirmText: "重置", danger: true }
  );
  if (!yes) return;
  try { localStorage.removeItem(storageKey.value); } catch { /* ignore */ }
  await closeGroupSessions();
  bulkRunning.value = false;
  bulkStop.value = false;
  bulkDone.value = 0;
  bulkTotal.value = 0;
  resetData();
  notice.value = "已重置分组进度和对话。";
  start();
}

function nextGroup() {
  if (bulkRunning.value) return;
  const next = plan.value.findIndex((group, index) => index > currentIndex.value && !["confirmed", "skipped"].includes(statuses.value[group.id]));
  if (next >= 0) {
    openGroup(next);
    return;
  }
  const first = plan.value.findIndex((group) => !["confirmed", "skipped"].includes(statuses.value[group.id]));
  if (first >= 0) openGroup(first);
}

function prevGroup() {
  if (bulkRunning.value) return;
  if (currentIndex.value > 0) openGroup(currentIndex.value - 1);
}

function moveGroup(index, delta) {
  if (bulkRunning.value) return;
  const target = index + delta;
  if (target < 0 || target >= plan.value.length) return;
  const list = plan.value.slice();
  const [item] = list.splice(index, 1);
  list.splice(target, 0, item);
  plan.value = list;
  if (currentIndex.value === index) currentIndex.value = target;
  else if (currentIndex.value === target) currentIndex.value = index;
}

function exportAllDraft() {
  const body = {
    product: props.family,
    version: props.version,
    plan: plan.value,
    statuses: statuses.value,
    proposals: proposals.value,
    previousProposals: previousProposals.value,
    proposalFindings: proposalFindings.value,
    proposalConflicts: proposalConflicts.value,
    selections: selections.value,
    confirmations: confirmations.value,
    overrides: overrides.value,
    acknowledged: acknowledged.value,
    appliedStats: appliedStats.value
  };
  const blob = new Blob([JSON.stringify(body, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = (props.family || "PRODUCT") + "_分组生成草稿.json";
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportGroup() {
  if (!current.value) return;
  const body = {
    group: { id: current.value.id, label: current.value.label, stats: current.value.stats },
    brief: brief.value,
    proposal: proposal.value,
    selection: selection.value,
    confirmations: currentConfirmations.value
  };
  const blob = new Blob([JSON.stringify(body, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "GROUP_" + current.value.id + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
}

function saveAll() {
  summaryOpen.value = false;
  emit("save-all");
}

function closeDetails(event) {
  const details = event && event.currentTarget && event.currentTarget.closest("details");
  if (details) details.open = false;
}

function handleExportAll(event) {
  closeDetails(event);
  exportAllDraft();
}

function handleReset(event) {
  closeDetails(event);
  resetFlow();
}

function locateTarget(targetField) {
  if (!targetField) return;
  activeTarget.value = targetField;
  expandedTarget.value = targetField;
  if (proposalTab.value !== "overview" && proposal.value) proposalTab.value = "overview";
  nextTick(() => {
    const safe = window.CSS && CSS.escape ? CSS.escape(targetField) : targetField;
    const row = document.querySelector('[data-row-target="' + safe + '"]');
    if (row) {
      const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      row.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
    }
  });
}

function openAssistant() {
  assistantOpen.value = true;
}

function showMissing(targetField) {
  if (!targetField) return;
  activeTarget.value = targetField;
  expandedTarget.value = targetField;
  proposalTab.value = "manual";
  nextTick(() => {
    const safe = window.CSS && CSS.escape ? CSS.escape(targetField) : targetField;
    const row = document.querySelector('[data-row-target="' + safe + '"]');
    if (row) row.scrollIntoView({ block: "nearest", behavior: "auto" });
  });
}

function toggleLeft() {
  leftCollapsed.value = !leftCollapsed.value;
}

function toggleAssistant() {
  assistantOpen.value = !assistantOpen.value;
}

function startResize(event) {
  leftResizing.value = true;
  resizeStartX = event.clientX;
  resizeStartWidth = leftWidth.value;
  window.addEventListener("mousemove", onResize);
  window.addEventListener("mouseup", stopResize);
}

function onResize(event) {
  if (!leftResizing.value) return;
  const next = resizeStartWidth + (event.clientX - resizeStartX);
  leftWidth.value = Math.max(200, Math.min(420, next));
}

function stopResize() {
  leftResizing.value = false;
  window.removeEventListener("mousemove", onResize);
  window.removeEventListener("mouseup", stopResize);
}

function startAssistantResize(event) {
  assistantResizing.value = true;
  assistantResizeStartX = event.clientX;
  assistantResizeStartWidth = assistantWidth.value;
  window.addEventListener("mousemove", onAssistantResize);
  window.addEventListener("mouseup", stopAssistantResize);
}

function onAssistantResize(event) {
  if (!assistantResizing.value) return;
  const next = assistantResizeStartWidth - (event.clientX - assistantResizeStartX);
  assistantWidth.value = Math.max(340, Math.min(560, next));
}

function stopAssistantResize() {
  assistantResizing.value = false;
  window.removeEventListener("mousemove", onAssistantResize);
  window.removeEventListener("mouseup", stopAssistantResize);
}
</script>

<template>
  <Drawer :open="open" full flush headless title="分组生成向导" @close="emit('close')">
    <div class="wz-app">
      <WizardTopBar
        :family="family"
        :version="version"
        :group-label="current ? current.label : ''"
        :group-id="current ? current.id : ''"
        :confirmed-count="confirmedCount"
        :total-groups="plan.length"
        :issue-count="activeIssues.length"
        :show-sidebar="!leftCollapsed"
        :show-assistant="assistantOpen"
        :dirty="hasUnsaved"
        :read-only="readOnly"
        :saving="saving"
        @toggle-sidebar="leftCollapsed = !leftCollapsed"
        @toggle-assistant="toggleAssistant"
        @open-summary="openSummary"
        @save-all="saveAll"
        @close="emit('close')"
      />

      <div class="wz-body">
        <GroupPlanRail
          v-show="!leftCollapsed"
          :style="{ width: leftWidth + 'px' }"
          :groups="groupSummaries"
          :active-index="currentIndex"
          :filter="groupFilter"
          :bulk-running="bulkRunning"
          :bulk-done="bulkDone"
          :bulk-total="bulkTotal"
          :read-only="readOnly"
          @select="openGroup"
          @move="moveGroup"
          @reset="resetFlow"
          @bulk="toggleBulk"
          @update:filter="groupFilter = $event"
        />
        <div
          v-if="!leftCollapsed"
          class="wz-splitter"
          :class="{ active: leftResizing }"
          title="拖动调整分组计划宽度，双击恢复默认"
          @mousedown.prevent="startResize"
          @dblclick="leftWidth = 258"
        ></div>

        <main class="wz-main">
          <WorkbenchHeader
            :group="current"
            :index="currentIndex"
            :total="plan.length"
            :status-text="headerStatusText"
            :status-tone="headerStatusTone"
            :generated-at="headerGeneratedAt"
            :description="(brief && brief.description) || (current && current.description) || ''"
            @prev="prevGroup"
            @next="nextGroup"
          />

          <WorkbenchSummaryBar
            :counts="rowCounts"
            :active="decisionFilter"
            :required-count="requiredCount"
            :dictionary-count="dictionaryCount"
            :read-only="readOnly"
            @update:active="selectDecisionFilter"
          />

          <p v-if="error" class="wz-flash danger">{{ error }}</p>
          <p v-if="notice" class="wz-flash info">{{ notice }}</p>

          <DecisionWorkbench
            :rows="workbenchRows"
            :counts="rowCounts"
            :tab="proposalTab"
            :decision-filter="decisionFilter"
            :only-required="onlyRequired"
            :type-filter="typeFilter"
            :search="fieldSearch"
            :type-options="typeOptions"
            :new-dictionaries="newDictionaries"
            :missing-items="missingItems"
            :has-proposal="!!proposal"
            :loading="loading || briefLoading"
            :read-only="readOnly"
            :expanded-target="expandedTarget"
            @update:tab="proposalTab = $event"
            @update:decisionFilter="selectDecisionFilter"
            @update:onlyRequired="onlyRequired = $event"
            @update:typeFilter="typeFilter = $event"
            @update:search="fieldSearch = $event"
            @toggle-select="toggleSelection('decisions', $event)"
            @update-row="updateRow"
            @revert-row="revertRow"
            @ask-assistant="askAssistantForField"
            @toggle-expand="expandedTarget = expandedTarget === $event ? '' : $event"
            @generate="generate"
            @locate="locateTarget"
          />

          <WorkbenchFooter
            :selected-count="selection.decisions.length"
            :total="workbenchRows.length"
            :has-proposal="!!proposal"
            :loading="loading"
            :read-only="readOnly"
            :blocked="blocked"
            :blocked-count="blockedCount"
            @select-all="selectAllDecisions"
            @clear="clearDecisions"
            @batch="batchSet"
            @regenerate="regenerate"
            @regenerate-fresh="regenerateFresh"
            @skip="skipGroup"
            @confirm="applyGroup(true)"
          />
        </main>

        <ProductGroupAssistant
          v-if="assistantOpen"
          :width="assistantWidth"
          :resizing="assistantResizing"
          :status-text="assistantStatus.text"
          :status-tone="assistantStatus.tone"
          :group-label="current ? current.label : '当前分组'"
          :group-id="current ? current.id : ''"
          :group-status="currentStatus"
          :applied="currentApplied"
          :saved="currentSaved"
          :saving="saving"
          :has-proposal="!!proposal"
          :counts="decisionCounts"
          :decision-total="workbenchRows.length"
          :selected-count="selection.decisions.length"
          :generated-at="generatedAt"
          :results="assistantResults"
          :issues="activeIssues"
          :all-clear="assistantAllClear"
          :events="assistantEvents"
          :filter="assistantFilter"
          :loading="loading"
          :read-only="readOnly"
          :quick-actions="assistantQuickActions"
          :model-value="assistantDraft"
          :run-active="progress.active && !answering"
          :run-stage="stageLabel(progress.stage)"
          :run-message="progress.message"
          :run-done="progress.done"
          :run-total="progress.total"
          :run-started-at="runStartedAt"
          :run-lines="runLog"
          :answer-pending="answerPending"
          :history-count="historyItems.length"
          :context-label="activeTarget"
          :context-zh="activeTargetLabel"
          @update:model-value="assistantDraft = $event"
          @update:filter="assistantFilter = $event"
          @send="handleAssistantSend"
          @action="handleAssistantAction"
          @resize-start="startAssistantResize"
          @resize-reset="resetAssistantWidth"
          @close="assistantOpen = false"
          @open-summary="openSummary"
          @acknowledge-issue="acknowledgeIssue"
          @history="historyOpen = true"
          @clear-context="activeTarget = ''"
          @cancel-pending="cancelAnswer"
          @cancel-run="cancelRun"
        />
        <div v-if="assistantOpen" class="wz-assistant-backdrop" @click="assistantOpen = false"></div>
      </div>
    </div>

    <WizardSummaryDialog
      :open="summaryOpen"
      :family="family"
      :version="version"
      :groups="groupSummaries"
      :totals="summaryTotals"
      :confirmed-count="confirmedCount"
      :total-fields="totalFields"
      :ungenerated="ungeneratedCount"
      :read-only="readOnly"
      :saving="saving"
      @close="summaryOpen = false"
      @jump="jumpToGroup"
      @save="saveAll"
      @export-json="exportAllDraft"
    />

    <div v-if="historyOpen" class="wz-hb" @click.self="historyOpen = false">
      <div class="wz-history" role="dialog" aria-modal="true" aria-label="建议历史">
        <header>
          <b>建议历史</b>
          <button type="button" aria-label="关闭" @click="historyOpen = false">×</button>
        </header>
        <div v-for="item in historyItems" :key="item.key" class="wz-history-row" :class="{ current: item.current }">
          <div>
            <b>{{ item.label }}</b>
            <span v-if="item.time" class="wz-history-time">{{ item.time }}</span>
          </div>
          <button v-if="!item.current" type="button" class="wz-btn" @click="restorePreviousProposal">恢复这一版</button>
          <span v-else class="wz-history-tag">当前</span>
        </div>
        <p v-if="historyItems.length < 2" class="wz-history-empty">当前分组只有一版建议，重新生成后会保留上一版。</p>
      </div>
    </div>
  </Drawer>
</template>

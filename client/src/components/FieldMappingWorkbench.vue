<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import Drawer from "@/components/Drawer.vue";
import RuleConfigShell from "@/components/rule-config/RuleConfigShell.vue";
import StatusChip from "@/components/rule-config/StatusChip.vue";
import FieldPicker from "@/components/FieldPicker.vue";
import MappingScopeTabs from "@/components/mapping/MappingScopeTabs.vue";
import MappingAssistantPanel from "@/components/mapping/MappingAssistantPanel.vue";
import { askConfirm } from "@/utils/confirm";
import { fetchRuleDocument, fetchRuleDocuments } from "@/api/config";
import WhenEditor from "@/components/WhenEditor.vue";
import {
  MAPPING_TYPES, STEP_CATEGORIES, engineTransformType, mappingTypeLabel, newStep,
  runLink, stepCategoryLabel, stepSummary, stepType, validateLink, mappingSourceType
} from "@/utils/mappingSteps";
import {
  applyIssueDecisions, buildTaskSummary, issueFingerprint, issueKey, pruneIssueDecisions
} from "@/utils/mappingAgent";

const props = defineProps({
  meta: { type: Object, default: null },
  document: { type: Object, required: true },
  docs: { type: Array, default: () => [] },
  standardFields: { type: Array, default: () => [] },
  standardFieldGroups: { type: Array, default: () => [] },
  dataStandards: { type: Array, default: () => [] },
  scopeClasses: { type: Array, default: () => [] },
  scopeClassLabels: { type: Object, default: () => ({}) },
  scopeFields: { type: Array, default: () => [] },
  scopeFieldDefs: { type: Array, default: () => [] },
  scopeFieldDefsByClass: { type: Object, default: () => ({}) },
  scopeByClass: { type: Object, default: () => ({}) },
  scopeRequiredByClass: { type: Object, default: () => ({}) },
  scopeClassState: { type: Object, default: () => ({}) },
  requiredFields: { type: Array, default: () => [] },
  dictionaries: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  workspaceTitle: { type: String, default: "" },
  version: { type: String, default: "" },
  family: { type: String, default: "" },
  entryIndex: { type: Number, default: -1 },
  jurisdiction: { type: String, default: "" }
});
const emit = defineEmits([
  "save", "edit-scope", "update:dirty", "create-source", "edit-source",
  "open-field-library", "open-assistant", "update:assistant-count",
  "back", "save-all", "export-fields", "reload-scope", "apply-standard-fields",
  "apply-dictionaries", "reset-product", "open-standards", "applied",
  "remove-sources", "update-sources"
]);
const route = useRoute();
const readOnly = computed(() => !!props.readOnly);

const classDoc = ref(null);
const weightDoc = ref(null);
const loading = ref(true);
const ready = ref(false);
const error = ref("");
const notice = ref("");
const links = ref([]);
const selectedId = ref("");
const configOpen = ref(false);
// 抽屉里的编辑是直接改 links 的；关闭抽屉时用这份快照回滚，保存时丢弃。
let editSnapshot = null;
let editSnapshotId = "";
let editHistoryIndex = -1;
let editCreatedLinkId = "";
const checkOpen = ref(false);
const stepPicker = ref("");
const editingStepId = ref("");
const testValues = ref({});
const testResult = ref(null);
const searchSource = ref("");
const searchTarget = ref("");
const targetFilterOpen = ref(false);
const sourceFilterOpen = ref(false);
const groupSource = ref("");
const groupTarget = ref("");
const statusSource = ref("all");
const standardSource = ref("all");
const statusTarget = ref("all");
const targetFilterCount = computed(() => (
  (groupTarget.value ? 1 : 0)
  + (statusTarget.value !== "all" ? 1 : 0)
));
const sourceFilterCount = computed(() => (
  (groupSource.value ? 1 : 0)
  + (standardSource.value !== "all" ? 1 : 0)
));
const zoom = ref(1);
const pan = ref({ x: 12, y: 12 });
const canvas = ref(null);
const connecting = ref(null);
const highlight = ref("");
const selectedSources = ref([]);
const selectedTargets = ref([]);
const targetSelectOpen = ref(false);
const offsets = ref({});
const viewMode = ref((() => { try { return localStorage.getItem("rwa-fm-view") || "list"; } catch (err) { return "list"; } })());

function sideCollapsed(key) {
  try {
    const stored = localStorage.getItem(key);
    if (stored === "1") return true;
    if (stored === "0") return false;
  } catch (err) { /* 存储不可用时只看窗口宽度 */ }
  return window.innerWidth < 1360;
}
const targetCollapsed = ref(sideCollapsed("rwa-fm-side-target"));
const sourceCollapsed = ref(sideCollapsed("rwa-fm-side-source"));

function toggleSide(side) {
  const target = side === "target" ? targetCollapsed : sourceCollapsed;
  target.value = !target.value;
  try {
    localStorage.setItem(side === "target" ? "rwa-fm-side-target" : "rwa-fm-side-source", target.value ? "1" : "0");
  } catch (err) { /* 记不住就只影响这一次 */ }
}
function readSideWidth(key, fallback) {
  try {
    const value = Number(localStorage.getItem(key));
    if (Number.isFinite(value) && value > 0) return value;
  } catch (err) { /* 本地宽度记不住时用默认值 */ }
  return fallback;
}
const LEFT_WIDTH_MIN = 220;
const LEFT_WIDTH_MAX = 520;
const RIGHT_WIDTH_MIN = 300;
const RIGHT_WIDTH_MAX = 640;
const leftWidth = ref(readSideWidth("rwa-fm-left-width", 272));
const rightWidth = ref(readSideWidth("rwa-fm-right-width", window.innerWidth < 1280 ? 336 : 356));
let sideResize = null;

function clampLeftWidth(value) {
  const max = Math.min(LEFT_WIDTH_MAX, Math.max(LEFT_WIDTH_MIN + 40, window.innerWidth - rightWidth.value - 360));
  return Math.min(max, Math.max(LEFT_WIDTH_MIN, value));
}
function clampRightWidth(value) {
  const max = Math.min(RIGHT_WIDTH_MAX, Math.max(RIGHT_WIDTH_MIN + 40, window.innerWidth - leftWidth.value - 360));
  return Math.min(max, Math.max(RIGHT_WIDTH_MIN, value));
}
function startSideResize(side, event) {
  if (event.button !== 0) return;
  if (side === "target" && targetCollapsed.value) return;
  if (side === "source" && sourceCollapsed.value) return;
  sideResize = {
    side,
    startX: event.clientX,
    startWidth: side === "target" ? leftWidth.value : rightWidth.value
  };
  window.addEventListener("pointermove", onSideResizeMove);
  window.addEventListener("pointerup", stopSideResize);
  window.addEventListener("pointercancel", stopSideResize);
  document.body.style.cursor = "col-resize";
  document.body.style.userSelect = "none";
  event.preventDefault();
}
function onSideResizeMove(event) {
  if (!sideResize) return;
  const delta = event.clientX - sideResize.startX;
  if (sideResize.side === "target") leftWidth.value = clampLeftWidth(sideResize.startWidth + delta);
  else rightWidth.value = clampRightWidth(sideResize.startWidth - delta);
}
function stopSideResize() {
  if (sideResize) {
    try {
      localStorage.setItem("rwa-fm-left-width", String(Math.round(leftWidth.value)));
      localStorage.setItem("rwa-fm-right-width", String(Math.round(rightWidth.value)));
    } catch (err) { /* 记不住就只影响这一次 */ }
  }
  sideResize = null;
  document.body.style.cursor = "";
  document.body.style.userSelect = "";
  window.removeEventListener("pointermove", onSideResizeMove);
  window.removeEventListener("pointerup", stopSideResize);
  window.removeEventListener("pointercancel", stopSideResize);
}
function resetSideWidth(side) {
  if (side === "target") leftWidth.value = clampLeftWidth(272);
  else rightWidth.value = clampRightWidth(window.innerWidth < 1280 ? 336 : 356);
  try {
    localStorage.setItem(
      side === "target" ? "rwa-fm-left-width" : "rwa-fm-right-width",
      String(Math.round(side === "target" ? leftWidth.value : rightWidth.value))
    );
  } catch (err) { /* 记不住就只影响这一次 */ }
}
function onWindowResizeForSides() {
  leftWidth.value = clampLeftWidth(leftWidth.value);
  rightWidth.value = clampRightWidth(rightWidth.value);
}
const openSourceGroups = ref({});
const openTargetGroups = ref({});
const mappingSearch = ref("");
const mappingStatus = ref("all");
const mappingStage = ref("all");
const mappingLimit = ref(20);
const mappingPage = ref(1);
const mappingPageSize = ref(20);
const MAPPING_PAGE_SIZES = [20, 50, 100];
const selectedMappings = ref([]);
const newSources = ref({});
const initialLinks = ref([]);
let panState = null;
let nodeDrag = null;

// 画布交互
const canvasSearch = ref("");
const hoverNodeId = ref("");

// 撤销 / 重做
const history = ref([]);
const historyIndex = ref(-1);
const historyApplying = ref(false);
const HISTORY_LIMIT = 60;

// 抽屉与辅助面板
const showDiff = ref(false);
const showImport = ref(false);
const showScopeResolve = ref(false);
const unregisteredOpen = ref(false);
const invalidTargetOpen = ref(false);
const showTemplates = ref(false);
const conflictNotice = ref("");
const savedAt = ref("");
const importLoading = ref(false);
const importOptions = ref([]);
const importDocId = ref("");
const importDoc = ref(null);
const importMode = ref("fill");
const storedTransform = ref(null);
const templateTargets = ref([]);
const templateSourceId = ref("");
const listPanel = ref(null);

// 参考导出的映射工作台：右侧检查助手 / 产品字段库、处理策略和本地跳过计划。
const rightMode = ref((() => {
  try { return localStorage.getItem("rwa-fm-right") || "assistant"; } catch (err) { return "assistant"; }
})());
const groupFilter = ref("all");
const strategyFilter = ref("");
const assistantSearch = ref("");
const assistantSearchOpen = ref(false);
const libraryToolsOpen = ref(false);
const issueBasis = ref(null);
const analysisAt = ref("");
const assistantPanelRef = ref(null);
const groupSummaryOpen = ref(false);
const storageScope = computed(() => String(
  (props.meta && (props.meta.id || props.meta.name))
  || (props.document && (props.document.mapping_name || props.document.name))
  || "default"
));

function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (err) {
    return fallback;
  }
}
function writeStored(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (err) { /* 本地状态记不住不影响编辑 */ }
}
const plansKey = computed(() => "rwa-fm-plans:" + storageScope.value);
const skippedKey = computed(() => "rwa-fm-skip:" + storageScope.value);
const resolvedKey = computed(() => "rwa-fm-resolved:" + storageScope.value);
const issueStateKey = computed(() => "rwa-fm-issue-state:" + storageScope.value + ":" + (groupTarget.value || "all"));
const reviewedKey = computed(() => "rwa-fm-reviewed:" + storageScope.value);
const newPlans = ref(readStored(plansKey.value, {}));
const skippedTargets = ref(readStored(skippedKey.value, []));
const resolvedIssues = ref(readStored(resolvedKey.value, []));
const issueDecisions = ref(readStored(issueStateKey.value, {}));
const reviewedGroups = ref(readStored(reviewedKey.value, []));
const dragTarget = ref("");
const activeTarget = ref("");
const fieldDetail = ref(null);
const standardDetail = ref(null);
function showStandard(code) {
  const standard = standardMap.value.get(String(code || ""));
  if (standard) standardDetail.value = standard;
}

watch(plansKey, () => {
  newPlans.value = readStored(plansKey.value, {});
  skippedTargets.value = readStored(skippedKey.value, []);
  resolvedIssues.value = readStored(resolvedKey.value, []);
  issueDecisions.value = readStored(issueStateKey.value, {});
  reviewedGroups.value = readStored(reviewedKey.value, []);
});
watch(issueStateKey, () => {
  issueDecisions.value = readStored(issueStateKey.value, {});
});

function savePlans() { writeStored(plansKey.value, newPlans.value); }
function saveSkipped() { writeStored(skippedKey.value, skippedTargets.value); }
function saveResolved() { writeStored(resolvedKey.value, resolvedIssues.value); }
function saveIssueDecisions() { writeStored(issueStateKey.value, issueDecisions.value); }
function saveReviewed() { writeStored(reviewedKey.value, reviewedGroups.value); }
function isGroupReviewed(code) { return reviewedGroups.value.includes(code); }
function markGroupReviewed(code) {
  if (!code || reviewedGroups.value.includes(code)) return;
  reviewedGroups.value = reviewedGroups.value.concat(code);
  saveReviewed();
}
function setRightMode(mode) {
  rightMode.value = mode === "library" ? "library" : "assistant";
  sourceCollapsed.value = false;
  try { localStorage.setItem("rwa-fm-right", rightMode.value); } catch (err) { /* ignore */ }
}
function openAssistantPane() { setRightMode("assistant"); }
function openLibraryPane() { setRightMode("library"); }
function setGroupTarget(code, options = {}) {
  groupTarget.value = code || "";
  mappingLimit.value = 20;
  resetMappingPage();
  targetSelectOpen.value = false;
  if (code) {
    const open = options.open !== false;
    openTargetGroups.value = Object.assign({}, openTargetGroups.value, { ["g:" + code]: open });
  }
  nextTick(scrollToMappingList);
}

const NODE_W = 250;
const NODE_H = 46;
const ROW_H = 56;
const LEFT_X = 16;
const RIGHT_X = 490;
const WORLD_W = 760;

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

const standardGroupMeta = computed(() => {
  const map = new Map();
  (props.standardFieldGroups || []).forEach((group, index) => {
    const id = group && (group.group_id || group.id);
    if (!id) return;
    map.set(id, {
      label: group.label || id,
      order: index
    });
  });
  return map;
});

const sourceFields = computed(() => {
  const seen = new Set();
  return (props.standardFields || []).filter((standard) => {
    if (!standard || standard.deleted || !standard.name || seen.has(standard.name)) return false;
    seen.add(standard.name);
    return true;
  }).map((standard) => {
    const type = standard.type || "string";
    const group = standard.group || "UNGROUPED";
    const meta = standardGroupMeta.value.get(group);
    return {
      name: standard.name,
      label: standard.label || standard.name,
      labelEn: standard.labelEn || standard.label_en || "",
      standardCode: standard.standard_code || "",
      type: type,
      unit: standard.unit || "",
      description: standard.description || standard.label || standard.name,
      inputMode: standard.inputMode || standard.input_mode || (type === "constant" ? "default" : "manual"),
      defaultValue: String(standard.defaultValue ?? standard.default_value ?? ""),
      dictionary: standard.dictionary || "",
      required: !!standard.required,
      status: standard.status || "ACTIVE",
      precision: standard.precision == null ? null : standard.precision,
      scale: standard.scale == null ? null : standard.scale,
      format: standard.format || "",
      aliases: Array.isArray(standard.aliases) ? standard.aliases : [],
      group: group,
      groupLabel: meta ? meta.label : group === "UNGROUPED" ? "未分组" : group,
      groupOrder: meta ? meta.order : 999
    };
  });
});

const targetGroupMeta = computed(() => {
  const map = new Map();
  let sequence = 0;
  const add = (doc) => {
    (doc && doc.field_groups ? doc.field_groups : []).forEach((group, index) => {
      if (!group || !group.group_id || map.has(group.group_id)) return;
      map.set(group.group_id, {
        label: group.label || group.group_id,
        description: group.description || "",
        order: typeof group.order === "number" ? group.order : index + sequence
      });
      sequence += 1;
    });
  };
  add(classDoc.value);
  add(weightDoc.value);
  return map;
});

const scopeActive = computed(() => (props.scopeClasses || []).length > 0);
const activeScope = ref("all");
const activeScopeSet = computed(() => {
  if (activeScope.value === "all") return null;
  const list = props.scopeByClass && props.scopeByClass[activeScope.value];
  return Array.isArray(list) ? new Set(list) : null;
});
const activeScopeRequired = computed(() => {
  if (activeScope.value === "all") return null;
  const list = props.scopeRequiredByClass && props.scopeRequiredByClass[activeScope.value];
  return Array.isArray(list) ? new Set(list) : null;
});
const activeScopeState = computed(() => (
  activeScope.value === "all" ? "ready" : (props.scopeClassState && props.scopeClassState[activeScope.value]) || "loading"
));
function inActiveScope(field) {
  if (!field) return false;
  if (activeScope.value === "all") return true;
  // 该暴露类型还没读回字段集合时，不把并集当成它的范围。
  if (activeScopeState.value !== "ready") return false;
  const set = activeScopeSet.value;
  if (!set) return false;
  if (set.has(field.name)) return true;
  if (activeScopeRequired.value && activeScopeRequired.value.has(field.name)) return true;
  return requiredFieldSet.value.has(field.name);
}
watch(activeScope, () => {
  groupTarget.value = "";
  mappingStatus.value = "all";
  mappingLimit.value = 20;
});
watch(() => props.scopeClasses, (list) => {
  if (activeScope.value !== "all" && !(list || []).includes(activeScope.value)) activeScope.value = "all";
}, { deep: true });
const scopeFieldSet = computed(() => new Set(props.scopeFields || []));
const scopeDefMap = computed(() => new Map((props.scopeFieldDefs || []).filter((field) => field && field.name).map((field) => [field.name, field])));
// 选中单个暴露类型时优先用该类型的字段画像，用来展示只属于这个类型的规则用途。
const activeScopeDefMap = computed(() => {
  if (activeScope.value === "all") return scopeDefMap.value;
  const list = (props.scopeFieldDefsByClass || {})[activeScope.value];
  if (!Array.isArray(list) || !list.length) return scopeDefMap.value;
  return new Map(list.filter((field) => field && field.name).map((field) => [field.name, field]));
});
const requiredFieldSet = computed(() => new Set(props.requiredFields || []));

const allTargetFields = computed(() => {
  const list = [];
  const seen = new Set();
  const push = (field, docLabel) => {
    if (!field || !field.name || seen.has(field.name)) return;
    seen.add(field.name);
    const scopeDef = activeScopeDefMap.value.get(field.name) || scopeDefMap.value.get(field.name) || null;
    const group = (scopeDef && scopeDef.group) || field.group || "UNGROUPED";
    const meta = targetGroupMeta.value.get(group);
    const source = field.source || "";
    list.push({
      name: field.name,
      label: field.label || field.name,
      labelEn: field.labelEn || field.label_en || (scopeDef && scopeDef.labelEn) || "",
      standardCode: field.standard_code || (scopeDef && scopeDef.standardCode) || "",
      type: (scopeDef && scopeDef.type) || field.type || "string",
      group: group,
      groupLabel: (scopeDef && scopeDef.groupLabel) || (meta ? meta.label : group === "UNGROUPED" ? "未分组" : group),
      groupOrder: scopeDef && scopeDef.groupOrder != null ? scopeDef.groupOrder : (meta ? meta.order : 999),
      groupDescription: meta ? meta.description : "",
      required: field.required === true || field.missing_policy === "fail" || requiredFieldSet.value.has(field.name) || !!(scopeDef && scopeDef.required),
      missingPolicy: (scopeDef && scopeDef.missingPolicy) || field.missing_policy || "",
      source: source,
      ruleOutput: group === "RULE_OUTPUT",
      systemCalc: source === "calc" || group === "RULE_OUTPUT" || !!(scopeDef && scopeDef.systemCalc),
      externalInput: source === "external" || !!(scopeDef && scopeDef.externalInput),
      preparedInput: source === "prepared" || !!(scopeDef && scopeDef.preparedInput),
      inScope: !scopeActive.value || scopeFieldSet.value.has(field.name),
      options: (scopeDef && Array.isArray(scopeDef.options)) ? scopeDef.options : (Array.isArray(field.options) ? field.options : []),
      meaning: (scopeDef && scopeDef.meaning) || field.meaning || "",
      note: (scopeDef && scopeDef.note) || field.note || "",
      dictionaryCode: (scopeDef && scopeDef.dictionaryCode) || field.dictionary || "",
      unit: (scopeDef && scopeDef.unit) || field.unit || "",
      derivation: (scopeDef && scopeDef.derivation) || field.derivation || null,
      usedBy: (scopeDef && Array.isArray(scopeDef.usedBy)) ? scopeDef.usedBy : [],
      usageKinds: (scopeDef && Array.isArray(scopeDef.usageKinds)) ? scopeDef.usageKinds : [],
      doc: docLabel,
      defined: true
    });
  };
  ((classDoc.value && classDoc.value.fields) || []).forEach((field) => push(field, "分类"));
  ((weightDoc.value && weightDoc.value.fields) || []).forEach((field) => push(field, "权重"));
  (props.document.mappings || []).forEach((mapping) => {
    if (!mapping || !mapping.target_field || seen.has(mapping.target_field)) return;
    seen.add(mapping.target_field);
    const scopeDef = activeScopeDefMap.value.get(mapping.target_field) || scopeDefMap.value.get(mapping.target_field) || null;
    const group = (scopeDef && scopeDef.group) || "UNGROUPED";
    const meta = targetGroupMeta.value.get(group);
    list.push({
      name: mapping.target_field,
      label: mapping.target_field,
      type: mapping.target_type || "string",
      standardCode: mapping.target_standard || "",
      group: group,
      groupLabel: (scopeDef && scopeDef.groupLabel) || (meta ? meta.label : "未在规则集定义"),
      groupOrder: scopeDef && scopeDef.groupOrder != null ? scopeDef.groupOrder : (meta ? meta.order : 1000),
      groupDescription: meta ? meta.description : "",
      required: mapping.required === true || requiredFieldSet.value.has(mapping.target_field) || !!(scopeDef && scopeDef.required),
      missingPolicy: mapping.missing_policy || "",
      source: "",
      ruleOutput: group === "RULE_OUTPUT",
      systemCalc: group === "RULE_OUTPUT" || !!(scopeDef && scopeDef.systemCalc),
      externalInput: !!(scopeDef && scopeDef.externalInput),
      preparedInput: !!(scopeDef && scopeDef.preparedInput),
      inScope: !scopeActive.value || scopeFieldSet.value.has(mapping.target_field),
      options: [],
      meaning: "",
      note: "",
      dictionaryCode: "",
      unit: mapping.unit || "",
      derivation: null,
      usedBy: [],
      usageKinds: [],
      doc: "未定义",
      defined: false
    });
  });
  return list;
});

const targetFields = computed(() => allTargetFields.value.filter((field) => !field.systemCalc && !field.externalInput));
const externalTargetFields = computed(() => allTargetFields.value.filter((field) => field.externalInput && field.inScope));
const scopedTargetFields = computed(() => targetFields.value.filter((field) => field.inScope));
const baseTargetFields = computed(() => (scopeActive.value ? scopedTargetFields.value : targetFields.value));
const mappingBaseTargets = computed(() => baseTargetFields.value);
const visibleScopeTargets = computed(() => baseTargetFields.value);
const scopedSystemTargets = computed(() => (
  allTargetFields.value.filter((field) => field.systemCalc && (!scopeActive.value || field.inScope))
));
const filteredSystemTargets = computed(() => {
  const text = searchTarget.value.trim().toLowerCase();
  if (statusTarget.value === "mapped" || statusTarget.value === "unmapped" || statusTarget.value === "required-unmapped") return [];
  return scopedSystemTargets.value.filter((field) => {
    if (statusTarget.value === "required" && !field.required) return false;
    if (groupTarget.value && (field.group || "UNGROUPED") !== groupTarget.value) return false;
    if (!text) return true;
    return (field.name + " " + field.label + " " + field.doc).toLowerCase().includes(text);
  });
});
const scopedExternalTargets = computed(() => (
  allTargetFields.value.filter((field) => field.externalInput && (!scopeActive.value || field.inScope))
));
const filteredExternalTargets = computed(() => {
  const text = searchTarget.value.trim().toLowerCase();
  if (statusTarget.value === "mapped" || statusTarget.value === "unmapped" || statusTarget.value === "required-unmapped") return [];
  return scopedExternalTargets.value.filter((field) => {
    if (statusTarget.value === "required" && !field.required) return false;
    if (groupTarget.value && (field.group || "UNGROUPED") !== groupTarget.value) return false;
    if (!text) return true;
    return (field.name + " " + field.label + " " + field.doc).toLowerCase().includes(text);
  });
});
const displayTargets = computed(() => filteredTargets.value);
const displayScopeTargets = computed(() => visibleScopeTargets.value);
const calcTargetNames = computed(() => new Set(allTargetFields.value.filter((field) => field.systemCalc).map((field) => field.name)));
const outOfScopeLinkCount = computed(() => {
  if (!scopeActive.value) return 0;
  const names = new Set(scopedTargetFields.value.map((field) => field.name));
  return links.value.filter((link) => targetFields.value.some((field) => field.name === link.target) && !names.has(link.target)).length;
});
const calcLinkCount = computed(() => links.value.filter((link) => calcTargetNames.value.has(link.target)).length);
const externalTargetNames = computed(() => new Set(externalTargetFields.value.map((field) => field.name)));
const externalLinkCount = computed(() => links.value.filter((link) => externalTargetNames.value.has(link.target)).length);

const sourceMap = computed(() => {
  const map = {};
  sourceFields.value.forEach((field) => { map[field.name] = field; });
  return map;
});

const targetMap = computed(() => {
  const map = {};
  allTargetFields.value.forEach((field) => { map[field.name] = field; });
  return map;
});
function invalidTargetReason(link) {
  if (!link || !link.target) return "";
  const field = targetMap.value[link.target];
  if (!field || field.defined === false) return "目标字段不在当前分类或权重规则文档中";
  if (field.ruleOutput) return "目标字段是规则输出字段，不能建立产品字段映射";
  if (field.externalInput) return "目标字段是外部输入字段，不能建立产品字段映射";
  if (field.systemCalc) return "目标字段是派生字段（source=calc），不能建立产品字段映射";
  return "";
}
const invalidTargetLinks = computed(() => (
  links.value.filter((link) => !!invalidTargetReason(link))
));
const standardMap = computed(() => new Map(
  (props.dataStandards || [])
    .filter((item) => item && item.standard_code)
    .map((item) => [item.standard_code, item])
));
const activeStandards = computed(() => (
  (props.dataStandards || []).filter((item) => item && item.standard_code && item.status !== "DISABLED")
));
function standardOf(field) {
  if (!field || !field.standardCode) return null;
  return standardMap.value.get(field.standardCode) || null;
}
function standardValueType(field) {
  const standard = standardOf(field);
  return (standard && standard.value_type) || (field && field.type) || "";
}
function standardCompatibility(sourceStandard, targetStandard) {
  if (!sourceStandard || !targetStandard) {
    return { key: "unbound", label: "未绑定标准", tone: "muted" };
  }
  if (sourceStandard.standard_code === targetStandard.standard_code) {
    return { key: "same", label: "同标准", tone: "ok" };
  }
  if (sourceStandard.value_type === targetStandard.value_type) {
    return { key: "compatible", label: "可直连", tone: "blue" };
  }
  if (targetStandard.value_type === "string") {
    return { key: "compatible", label: "可直连", tone: "blue" };
  }
  return { key: "incompatible", label: "需转换", tone: "danger" };
}
function standardReferenceCount(code) {
  if (!code) return { fields: 0, targets: 0, mappings: 0 };
  const fields = sourceFields.value.filter((field) => field.standardCode === code).length;
  const targets = allTargetFields.value.filter((field) => field.standardCode === code).length;
  const mappings = links.value.filter((link) => {
    const source = sourceMap.value[lineSources(link)[0]];
    const target = targetMap.value[link.target];
    return (source && source.standardCode === code) || (target && target.standardCode === code);
  }).length;
  return { fields, targets, mappings };
}
function standardDomainText(standard) {
  if (!standard) return "—";
  const domain = standard.domain || {};
  if (domain.dictionary) return domain.dictionary;
  if (Array.isArray(domain.options) && domain.options.length) return domain.options.length + " 个枚举值";
  return "—";
}

const mappedTargets = computed(() => {
  const set = new Set();
  links.value.forEach((link) => set.add(link.target));
  return set;
});

const mappedSourceCount = computed(() => {
  const set = new Set();
  links.value.forEach((link) => {
    if (link.enabled === false) return;
    if (scopeActive.value && !scopeFieldSet.value.has(link.target)) return;
    (link.sources || [link.source]).filter(Boolean).forEach((name) => set.add(name));
  });
  return set;
});

/** 映射里出现、但产品注册字段列表里没有登记的源字段。 */
const standardFieldNameSet = computed(() => new Set(sourceFields.value.map((field) => field.name)));
const unregisteredSourceItems = computed(() => {
  const map = new Map();
  links.value.forEach((link) => {
    if (link.mappingType === "constant") return;
    lineSources(link).forEach((name) => {
      if (!name || standardFieldNameSet.value.has(name)) return;
      if (!map.has(name)) {
        const original = link.original || {};
        map.set(name, {
          name: name,
          label: original.description || name,
          type: original.source_type || "string",
          links: []
        });
      }
      map.get(name).links.push(link);
    });
  });
  return Array.from(map.values());
});

const completion = computed(() => {
  const fields = baseTargetFields.value.filter(inActiveScope);
  const total = fields.length;
  const mapped = fields.filter((field) => mappedTargets.value.has(field.name)).length;
  const required = fields.filter((field) => field.required);
  const requiredMapped = required.filter((field) => mappedTargets.value.has(field.name)).length;
  return {
    total: total,
    mapped: mapped,
    rate: total ? Math.round((mapped / total) * 100) : 0,
    required: required.length,
    requiredMapped: requiredMapped,
    requiredRate: required.length ? Math.round((requiredMapped / required.length) * 100) : 100
  };
});
const WARNING_TYPE_LABELS = {
  pending: "非必填未配置",
  steps: "处理步骤缺失",
  disabled: "映射停用",
  "unregistered-source": "未登记映射源"
};
const saveCheck = computed(() => validateForSave());
const validationWarnings = computed(() => saveCheck.value.warnings || []);
const warningGroups = computed(() => {
  const counts = {};
  validationWarnings.value.forEach((item) => {
    const key = item.type || "other";
    counts[key] = (counts[key] || 0) + 1;
  });
  return Object.keys(counts).map((key) => ({
    key,
    label: WARNING_TYPE_LABELS[key] || key,
    count: counts[key]
  }));
});
const warningSummaryText = computed(() => (
  warningGroups.value.map((item) => item.label + " " + item.count + " 项").join("；")
));

function groupOptionsOf(fields) {
  const seen = new Map();
  fields.forEach((field) => {
    const code = field.group || "UNGROUPED";
    if (!seen.has(code)) seen.set(code, field.groupLabel || code);
  });
  return Array.from(seen.entries()).map(([code, label]) => ({ code, label }));
}
const sourceGroupOptions = computed(() => groupOptionsOf(sourceFields.value));
const targetGroupOptions = computed(() => groupOptionsOf(displayScopeTargets.value));
const sourceStatusCounts = computed(() => {
  const referenced = sourceFields.value.filter((field) => mappedSourceCount.value.has(field.name)).length;
  return {
    all: sourceFields.value.length,
    referenced: referenced,
    unreferenced: sourceFields.value.length - referenced
  };
});

const filteredSources = computed(() => {
  const text = searchSource.value.trim().toLowerCase();
  const activeTargetField = targetMap.value[activeTarget.value] || null;
  const activeTargetStandard = standardOf(activeTargetField);
  return sourceFields.value.filter((field) => {
    if (groupSource.value && (field.group || "UNGROUPED") !== groupSource.value) return false;
    if (statusSource.value === "referenced" && !mappedSourceCount.value.has(field.name)) return false;
    if (statusSource.value === "unreferenced" && mappedSourceCount.value.has(field.name)) return false;
    if (standardSource.value === "unbound" && field.standardCode) return false;
    if (standardSource.value === "same" && (!field.standardCode || !activeTargetStandard || field.standardCode !== activeTargetStandard.standard_code)) return false;
    if (standardSource.value === "compatible") {
      const compat = standardCompatibility(standardOf(field), activeTargetStandard);
      if (!["same", "compatible"].includes(compat.key)) return false;
    }
    if (!text) return true;
    const standard = standardOf(field);
    return (field.name + " " + field.label + " " + field.description + " " + (field.standardCode || "") + " " + ((standard && standard.label) || ""))
      .toLowerCase().includes(text);
  });
});

const filteredTargets = computed(() => {
  const text = searchTarget.value.trim().toLowerCase();
  return visibleScopeTargets.value.filter((field) => {
    if (groupTarget.value && (field.group || "UNGROUPED") !== groupTarget.value) return false;
    if (statusTarget.value === "mapped" && !mappedTargets.value.has(field.name)) return false;
    if (statusTarget.value === "unmapped" && mappedTargets.value.has(field.name)) return false;
    if (statusTarget.value === "required" && !field.required) return false;
    if (statusTarget.value === "required-unmapped" && (!field.required || mappedTargets.value.has(field.name))) return false;
    if (!text) return true;
    return (field.name + " " + field.label + " " + field.doc).toLowerCase().includes(text);
  });
});

// 供字段选择器使用：带上已用标记
const pickerSources = computed(() => sourceFields.value.map((field) => Object.assign({}, field, {
  mapped: mappedSourceCount.value.has(field.name)
})));

function fieldEnglishName(field) {
  return field.labelEn || field.label_en || field.name || "";
}

const dictionaryMap = computed(() => {
  const map = new Map();
  (props.dictionaries || []).forEach((dict) => {
    if (!dict) return;
    const code = dict.dict_code || dict.code;
    if (code) map.set(code, dict.dict_name || dict.name || code);
  });
  return map;
});
function dictionaryLabel(code) {
  if (!code) return "";
  return dictionaryMap.value.get(code) || code;
}
function showFieldDetail(field) {
  fieldDetail.value = field || null;
}
function applyFieldToActive(field) {
  if (!field || !activeTarget.value) return;
  bindSourceNameToTarget(field.name, activeTarget.value);
  fieldDetail.value = null;
  setRightMode("assistant");
}

function sourceGroupOf(field) {
  return {
    key: "g:" + (field.group || "UNGROUPED"),
    code: field.group || "UNGROUPED",
    label: field.groupLabel || field.group || "未分组",
    order: field.groupOrder == null ? 999 : field.groupOrder
  };
}

function targetGroupOf(field) {
  return {
    key: "g:" + (field.group || "UNGROUPED"),
    code: field.group || "UNGROUPED",
    label: field.groupLabel || field.group || "未分组",
    order: field.groupOrder == null ? 999 : field.groupOrder
  };
}

function groupFields(fields, groupOf, selectedSet) {
  const map = new Map();
  fields.forEach((field) => {
    const group = groupOf(field);
    if (!map.has(group.key)) {
      map.set(group.key, { key: group.key, code: group.code, label: group.label, order: group.order, fields: [], selected: 0 });
    }
    const item = map.get(group.key);
    item.fields.push(field);
    if (selectedSet && selectedSet.has(field.name)) item.selected += 1;
  });
  return Array.from(map.values()).sort((left, right) => {
    const delta = (left.order == null ? 999 : left.order) - (right.order == null ? 999 : right.order);
    return delta || String(left.label).localeCompare(String(right.label), "zh");
  });
}

const sourceGroups = computed(() => groupFields(filteredSources.value, sourceGroupOf, selectedSourceSet.value));
const targetGroups = computed(() => groupFields(displayTargets.value, targetGroupOf, selectedTargetSet.value));

function groupOpen(kind, key) {
  const state = kind === "source" ? openSourceGroups.value : openTargetGroups.value;
  if (state[key] !== undefined) return !!state[key];
  return false;
}

function toggleGroup(kind, key) {
  const state = kind === "source" ? openSourceGroups : openTargetGroups;
  state.value = { ...state.value, [key]: !state.value[key] };
}

function expandGroups(kind, open) {
  const groups = kind === "source" ? sourceGroups.value : leftTargetGroups.value;
  const next = {};
  groups.forEach((group) => { next[group.key] = open; });
  if (kind === "source") openSourceGroups.value = next;
  else openTargetGroups.value = next;
}

const selectedSourceSet = computed(() => new Set(selectedSources.value));
const selectedTargetSet = computed(() => new Set(selectedTargets.value));

function lineSources(link) {
  if (link.sources && link.sources.length) return link.sources;
  if (link.mappingType === "constant") return [];
  return [link.source];
}

const visibleSourceSet = computed(() => {
  if (!selectedSources.value.length && !selectedTargets.value.length) {
    return new Set(sourceFields.value.map((field) => field.name));
  }
  const set = new Set(selectedSources.value);
  links.value.forEach((link) => {
    if (selectedTargetSet.value.has(link.target)) {
      lineSources(link).forEach((name) => set.add(name));
    }
  });
  return set;
});

const visibleTargetSet = computed(() => {
  if (!selectedSources.value.length && !selectedTargets.value.length) {
    return new Set(mappingBaseTargets.value.map((field) => field.name));
  }
  const set = new Set(selectedTargets.value);
  links.value.forEach((link) => {
    if (lineSources(link).some((name) => selectedSourceSet.value.has(name))) set.add(link.target);
  });
  return set;
});

const visibleSources = computed(() => sourceFields.value.filter((field) => visibleSourceSet.value.has(field.name)));
const visibleTargets = computed(() => targetFields.value.filter((field) => visibleTargetSet.value.has(field.name)));

const hoverName = computed(() => String(hoverNodeId.value || "").replace(/^[st]_/, ""));
const canvasMatchNames = computed(() => {
  const text = canvasSearch.value.trim().toLowerCase();
  if (!text) return null;
  const set = new Set();
  sourceFields.value.forEach((field) => {
    if ((field.name + " " + field.label).toLowerCase().includes(text)) set.add(field.name);
  });
  targetFields.value.forEach((field) => {
    if ((field.name + " " + field.label).toLowerCase().includes(text)) set.add(field.name);
  });
  return set;
});

function offsetFor(kind, name) {
  const item = offsets.value[kind + ":" + name];
  return item ? { dx: item.dx || 0, dy: item.dy || 0 } : { dx: 0, dy: 0 };
}

const sourceNodes = computed(() => visibleSources.value.map((field, index) => {
  const offset = offsetFor("source", field.name);
  return {
    ...field,
    id: "s_" + field.name,
    kind: "source",
    x: LEFT_X + offset.dx,
    y: 28 + index * ROW_H + offset.dy,
    w: NODE_W,
    h: NODE_H,
    selected: selectedSourceSet.value.has(field.name)
  };
}));

const targetNodes = computed(() => visibleTargets.value.map((field, index) => {
  const offset = offsetFor("target", field.name);
  return {
    ...field,
    id: "t_" + field.name,
    kind: "target",
    x: RIGHT_X + offset.dx,
    y: 28 + index * ROW_H + offset.dy,
    w: NODE_W,
    h: NODE_H,
    mapped: mappedTargets.value.has(field.name),
    selected: selectedTargetSet.value.has(field.name)
  };
}));

const worldSize = computed(() => {
  let maxX = WORLD_W;
  let maxY = 200;
  sourceNodes.value.concat(targetNodes.value).forEach((node) => {
    maxX = Math.max(maxX, node.x + node.w + 40);
    maxY = Math.max(maxY, node.y + node.h + 40);
  });
  return { w: maxX, h: maxY };
});

const worldStyle = computed(() => ({
  transform: "translate(" + pan.value.x + "px," + pan.value.y + "px) scale(" + zoom.value + ")"
}));

const selectedLink = computed(() => links.value.find((link) => link.id === selectedId.value) || null);
const selectedTargetField = computed(() => (
  selectedLink.value ? targetMap.value[selectedLink.value.target] || null : null
));
const selectedSourceField = computed(() => {
  const link = selectedLink.value;
  const name = link ? lineSources(link)[0] : "";
  return name ? sourceMap.value[name] || null : null;
});
const selectedTargetStandard = computed(() => standardOf(selectedTargetField.value));
const selectedSourceStandard = computed(() => standardOf(selectedSourceField.value));
const selectedStandardCompat = computed(() => standardCompatibility(selectedSourceStandard.value, selectedTargetStandard.value));

const configTitle = computed(() => {
  const link = selectedLink.value;
  if (!link) return "映射配置";
  const from = lineSources(link)
    .map((name) => {
      const field = sourceMap.value[name];
      return field && field.label && field.label !== name ? name + " · " + field.label : name;
    })
    .join(" + ");
  const target = targetMap.value[link.target];
  const to = target && target.label && target.label !== link.target ? link.target + " · " + target.label : link.target;
  return from + " → " + to;
});

const editingStep = computed(() => {
  if (!selectedLink.value) return null;
  return (selectedLink.value.steps || []).find((step) => step.id === editingStepId.value) || null;
});
const editingStepDef = computed(() => (editingStep.value ? stepType(editingStep.value.type) : null));

const stepOptions = computed(() => STEP_CATEGORIES);

const stepFields = computed(() => [
  { name: "$value", label: "当前值", type: "string" },
  ...sourceFields.value.map((field) => ({ name: field.name, label: field.label, type: field.type }))
]);


const issueMap = computed(() => {
  const map = {};
  links.value.forEach((link) => { map[link.id] = validateLink(link, sourceMap.value, targetMap.value); });
  return map;
});

function lineStatus(link) {
  if (link.enabled === false) return "disabled";
  if ((issueMap.value[link.id] || []).length) return "invalid";
  if (link.mappingType === "constant") return String(link.defaultValue || "").trim() ? "configured" : "pending";
  if (link.mappingType !== "direct" && !(link.steps || []).length) return "pending";
  return "configured";
}

function lineTitle(link) {
  const status = { configured: "已配置", pending: "待配置", invalid: "配置有误", disabled: "已禁用" }[lineStatus(link)] || "";
  const value = link.mappingType === "constant" ? " 默认值 " + (link.defaultValue || "（空）") : "";
  return lineSources(link).join(" + ") + " → " + link.target + " · " + mappingTypeLabel(link.mappingType) + value + " · " + (link.steps || []).length + " 个步骤 · " + status;
}

const lines = computed(() => {
  const entries = [];
  links.value.forEach((link) => {
    lineSources(link).forEach((sourceName, sourceIndex) => {
      const from = sourceNodes.value.find((node) => node.name === sourceName);
      const to = targetNodes.value.find((node) => node.name === link.target);
      if (!from || !to) return;
      entries.push({ link: link, sourceName: sourceName, sourceIndex: sourceIndex, from: from, to: to });
    });
  });
  const byTarget = new Map();
  const bySource = new Map();
  entries.forEach((entry) => {
    if (!byTarget.has(entry.to.name)) byTarget.set(entry.to.name, []);
    byTarget.get(entry.to.name).push(entry);
    if (!bySource.has(entry.from.name)) bySource.set(entry.from.name, []);
    bySource.get(entry.from.name).push(entry);
  });
  byTarget.forEach((list) => list.sort((a, b) => a.from.y - b.from.y));
  bySource.forEach((list) => list.sort((a, b) => a.to.y - b.to.y));
  return entries.map((entry) => {
    const inList = byTarget.get(entry.to.name) || [];
    const outList = bySource.get(entry.from.name) || [];
    const inIndex = inList.indexOf(entry);
    const outIndex = outList.indexOf(entry);
    const x1 = entry.from.x + entry.from.w;
    const y1 = outList.length > 1
      ? entry.from.y + entry.from.h * (outIndex + 1) / (outList.length + 1)
      : entry.from.y + entry.from.h / 2;
    const x2 = entry.to.x;
    const y2 = inList.length > 1
      ? entry.to.y + entry.to.h * (inIndex + 1) / (inList.length + 1)
      : entry.to.y + entry.to.h / 2;
    const mx = (x1 + x2) / 2;
    return {
      id: entry.link.id + "_" + entry.sourceIndex,
      linkId: entry.link.id,
      sourceName: entry.sourceName,
      targetName: entry.to.name,
      d: "M" + x1 + "," + y1 + " C" + mx + "," + y1 + " " + mx + "," + y2 + " " + x2 + "," + y2,
      lx: mx,
      ly: (y1 + y2) / 2,
      selected: selectedId.value === entry.link.id,
      type: entry.link.mappingType,
      status: lineStatus(entry.link),
      title: lineTitle(entry.link),
      label: mappingTypeLabel(entry.link.mappingType) + " · " + (entry.link.steps || []).length + " 步"
    };
  });
});

const tempLine = computed(() => {
  if (!connecting.value) return null;
  const from = sourceNodes.value.find((node) => node.name === connecting.value.source);
  if (!from) return null;
  const x1 = from.x + from.w;
  const y1 = from.y + from.h / 2;
  const x2 = connecting.value.x;
  const y2 = connecting.value.y;
  const mx = (x1 + x2) / 2;
  return { d: "M" + x1 + "," + y1 + " C" + mx + "," + y1 + " " + mx + "," + y2 + " " + x2 + "," + y2 };
});

const LINK_STATUS_LABELS = {
  configured: "已配置",
  pending: "待配置",
  invalid: "配置冲突",
  disabled: "已停用"
};

const ruleFieldNames = computed(() => {
  const set = new Set();
  const walkDoc = (doc) => {
    const visit = (node) => {
      if (!node || typeof node !== "object") return;
      (node.fields || []).forEach((name) => set.add(name));
      (node.children || []).forEach(visit);
      if (node.otherwise && node.otherwise.id) visit(node.otherwise);
    };
    ((doc && doc.rules) || []).forEach(visit);
  };
  walkDoc(classDoc.value);
  walkDoc(weightDoc.value);
  return set;
});

const overview = computed(() => {
  const fields = baseTargetFields.value.filter(inActiveScope);
  const required = fields.filter((field) => field.required);
  const ruleFields = fields.filter((field) => ruleFieldNames.value.has(field.name));
  const ruleMapped = ruleFields.filter((field) => mappedTargets.value.has(field.name)).length;
  return {
    sourceTotal: sourceFields.value.length,
    sourceUsed: sourceFields.value.filter((field) => mappedSourceCount.value.has(field.name)).length,
    targetTotal: fields.length,
    targetMapped: fields.filter((field) => mappedTargets.value.has(field.name)).length,
    requiredTotal: required.length,
    requiredUnmapped: required.filter((field) => !mappedTargets.value.has(field.name)).length,
    ruleTotal: ruleFields.length,
    ruleMapped: ruleMapped,
    progress: fields.length ? Math.round(fields.filter((field) => mappedTargets.value.has(field.name)).length / fields.length * 100) : 0
  };
});

function buildMappingRow(field, inScope) {
  const system = !!field.systemCalc;
  const legacyLink = targetLinks(field.name)[0] || null;
  // 系统计算字段和规则输出字段不参与产品字段映射；但保留历史映射作为只读上下文展示。
  const link = system ? null : legacyLink;
  const sourceLink = system ? legacyLink : link;
  const sources = sourceLink
    ? lineSources(sourceLink).map((name) => sourceMap.value[name] || { name: name, label: name, type: "string" })
    : [];
  const sourceLabels = sources
    .filter((item) => item.label && item.label !== item.name)
    .map((item) => item.label);
  const status = link ? lineStatus(link) : system ? "system" : "unmapped";
  const issues = link ? (issueMap.value[link.id] || []) : [];
  const skipped = !system && !link && skippedTargets.value.includes(field.name);
  const plan = system ? null : (newPlans.value[field.name] || null);
  const suggestion = !system && !link && !skipped ? suggestSourceDetail(field.name) : null;
  const targetStandard = standardOf(field);
  const sourceStandard = sources.length ? standardOf(sources[0]) : null;
  const standardCompat = link && link.mappingType !== "constant" && sources.length
    ? standardCompatibility(sourceStandard, targetStandard)
    : { key: "none", label: "", tone: "" };
  return {
    field: field,
    link: link,
    sources: sources,
    sourceLabelText: sourceLabels.join(" + "),
    status: status,
    statusLabel: link
      ? (LINK_STATUS_LABELS[status] || status)
      : system ? (field.ruleOutput ? "规则输出" : "系统计算") : skipped ? "已跳过" : plan && plan.strategy === "new" ? "待新建" : "待处理",
    typeLabel: link ? mappingTypeLabel(link.mappingType) : system ? (field.ruleOutput ? "规则输出" : "系统计算") : "—",
    stepCount: link ? (link.steps || []).length : 0,
    isRuleField: usageKindsOf(field).length > 0 || ruleFieldNames.value.has(field.name),
    inScope: inScope,
    issueText: issues.join("；"),
    system: system,
    legacyMapping: system && sources.length > 0,
    skipped: skipped,
    plan: plan,
    suggestion: suggestion,
    standardCompat: standardCompat
  };
}

function buildRowsForTargets(fields) {
  const inScopeNames = new Set(scopedTargetFields.value.map((field) => field.name));
  return fields.map((field) => buildMappingRow(field, inScopeNames.has(field.name)));
}

const mappingRowsAll = computed(() => buildRowsForTargets(mappingBaseTargets.value));
const selectionRows = computed(() => buildRowsForTargets(targetFields.value));
const selectedMappingRows = computed(() => {
  if (!selectionActive.value) return [];
  const sources = new Set(selectedSources.value);
  const targets = new Set(selectedTargets.value);
  return selectionRows.value.filter((row) => {
    if (!row.inScope) return false;
    if (targets.has(row.field.name)) return true;
    if (sources.size && row.sources.some((source) => sources.has(source.name))) return true;
    return false;
  });
});
const statusScopeRows = computed(() => buildRowsForTargets(scopedTargetFields.value).filter((row) => inActiveScope(row.field)));
const statusGroupRows = computed(() => statusScopeRows.value.filter((row) => (
  !groupTarget.value || (row.field.group || "UNGROUPED") === groupTarget.value
)));
const taskRowMap = computed(() => new Map(mappingRowsAll.value.map((row) => [row.field.name, row])));

/** 状态页签和表格共用同一套判定，页签上的数字就是点进去能看到的行数。 */
function rowMatchesStatus(row, key) {
  if (key === "pending") return !row.link && !row.system && !row.skipped && !row.plan;
  if (key === "new") return !row.link && !row.system && !!row.plan && row.plan.strategy === "new";
  if (key === "required-pending") return !row.system && !!row.field.required && !row.link;
  if (key === "mapped") return !!row.link;
  if (key === "error" || key === "conflict") return !!row.link && row.status === "invalid";
  if (key === "disabled") return row.status === "disabled";
  if (key === "skipped") return !row.link && row.skipped;
  if (key === "system") return row.system;
  if (key === "quality-failed") {
    return assistantOpenIssueItems.value.some((issue) => issue.targetField === row.field.name && issue.severity === "error");
  }
  if (key === "quality-warning") {
    return assistantOpenIssueItems.value.some((issue) => issue.targetField === row.field.name && issue.severity !== "error");
  }
  if (key === "unchecked") {
    return !row.link && !row.system && !row.skipped && !row.plan
      && !assistantIssueItemsAll.value.some((issue) => issue.targetField === row.field.name);
  }
  return true;
}

function rowStrategy(row) {
  if (!row) return "";
  if (row.system) return "system";
  if (row.link) return row.link.mappingType === "constant" ? "constant" : "reuse";
  if (row.skipped) return "skip";
  if (row.plan && row.plan.strategy === "new") return "new";
  return "";
}

function rowStrategyHint(row) {
  if (!row) return "";
  if (row.system) return "由计算引擎生成";
  if (row.link) {
    return row.link.mappingType === "constant"
      ? "固定常量值 " + (row.link.defaultValue || "（未填）")
      : mappingTypeLabel(row.link.mappingType);
  }
  if (row.plan && row.plan.strategy === "new") return "待新建 " + row.plan.code;
  if (row.skipped) return "本地跳过，不写入映射文档";
  if (row.suggestion) return "建议复用 " + row.suggestion.field.name + " · 匹配度 " + row.suggestion.score + "%";
  return "待选择处理策略";
}

function filterMappingRows(rows) {
  const text = mappingSearch.value.trim().toLowerCase();
  return rows.filter((row) => {
    if (!inActiveScope(row.field)) return false;
    if (groupTarget.value && (row.field.group || "UNGROUPED") !== groupTarget.value) return false;
    if (ruleOnly.value && !row.isRuleField) return false;
    if (mappingTypeFilter.value && (!row.link || row.link.mappingType !== mappingTypeFilter.value)) return false;
    if (strategyFilter.value && rowStrategy(row) !== strategyFilter.value) return false;
    if (!text) return true;
    return [
      row.field.name, row.field.label, row.field.type, row.field.doc,
      row.plan ? row.plan.code + " " + row.plan.label : "",
      row.suggestion ? row.suggestion.field.name + " " + row.suggestion.field.label : "",
      ...row.sources.map((item) => item.name + " " + item.label),
      row.typeLabel
    ].join(" ").toLowerCase().includes(text);
  });
}

const mappingRowsScoped = computed(() => filterMappingRows(mappingRowsAll.value));

const mappingRows = computed(() => mappingRowsScoped.value.filter((row) => {
  if (!rowMatchesStage(row, mappingStage.value)) return false;
  if (!rowMatchesStatus(row, mappingStatus.value)) return false;
  return true;
}));

function rowStage(row) {
  if (!row) return "strategy";
  if (row.link) {
    if (row.status === "invalid" || row.link.enabled === false) return "repair";
    if (row.link.mappingType === "constant" && !row.link.defaultValue) return "improve";
    if (!["direct", "constant"].includes(row.link.mappingType) && !(row.link.steps || []).length) return "improve";
    return "done";
  }
  if (row.system || row.skipped) return "nonmap";
  if (row.plan && row.plan.strategy === "new") return "create";
  if (row.suggestion) return "map";
  return "strategy";
}
function rowMatchesStage(row, stage) {
  return !stage || stage === "all" || rowStage(row) === stage;
}
const stageCountRows = computed(() => (
  selectionActive.value
    ? selectedMappingRows.value
    : filterMappingRows(statusGroupRows.value)
));
const stageCounts = computed(() => {
  const counts = { all: stageCountRows.value.length };
  MAPPING_STAGE_TABS.forEach((item) => {
    if (item.key === "all") return;
    counts[item.key] = 0;
  });
  stageCountRows.value.forEach((row) => {
    const stage = rowStage(row);
    if (counts[stage] != null) counts[stage] += 1;
  });
  return counts;
});

function groupStatusOf(item) {
  if (item.invalid) return { key: "blocked", label: "冲突 " + item.invalid, tone: "danger" };
  if (item.requiredUnmapped) return { key: "blocked", label: "阻断 " + item.requiredUnmapped, tone: "danger" };
  if (!item.pending && !item.newCount) {
    return { key: "confirmed", label: "已确认", tone: "ok" };
  }
  if (item.newCount && item.pending === item.newCount) return { key: "new", label: "新建 " + item.newCount, tone: "blue" };
  return { key: "progress", label: item.mapped + "/" + item.inScopeTotal, tone: "muted" };
}

const groupSummaries = computed(() => {
  const map = new Map();
  statusScopeRows.value.forEach((row) => {
    const field = row.field;
    const code = field.group || "UNGROUPED";
    if (!map.has(code)) {
      map.set(code, {
        code: code,
        key: "g:" + code,
        label: field.groupLabel || code,
        description: field.groupDescription || "",
        order: field.groupOrder == null ? 999 : field.groupOrder,
        total: 0, inScopeTotal: 0, mapped: 0,
        required: 0, requiredUnmapped: 0, invalid: 0, pending: 0,
        newCount: 0, skipped: 0, suggestion: 0, system: 0
      });
    }
    const item = map.get(code);
    item.total += 1;
    item.inScopeTotal += 1;
    const hasAnyLink = targetLinks(field.name).length > 0;
    if (row.system) {
      item.system += 1;
      if (hasAnyLink) item.mapped += 1;
      return;
    }
    if (row.link) {
      item.mapped += 1;
      if (row.status === "invalid") item.invalid += 1;
    } else {
      if (row.skipped) item.skipped += 1;
      else {
        item.pending += 1;
        if (row.plan && row.plan.strategy === "new") item.newCount += 1;
        if (row.suggestion) item.suggestion += 1;
      }
    }
    if (field.required) {
      item.required += 1;
      if (!row.link) item.requiredUnmapped += 1;
    }
  });
  return Array.from(map.values())
    .sort((left, right) => (left.order - right.order) || String(left.label).localeCompare(String(right.label), "zh"))
    .map((item, index) => Object.assign({}, item, { index: index + 1, status: groupStatusOf(item) }));
});

const groupSummaryMap = computed(() => {
  const map = {};
  groupSummaries.value.forEach((group) => { map[group.code] = group; });
  return map;
});

function usageKindsOf(field) {
  if (!field) return [];
  if (Array.isArray(field.usageKinds) && field.usageKinds.length) return field.usageKinds;
  return Array.from(new Set((field.usedBy || []).map((item) => item && item.kind).filter(Boolean)));
}
function scopeClassLabel(code) {
  return (props.scopeClassLabels && props.scopeClassLabels[code]) || code || "";
}
const USAGE_ROLE_LABELS = {
  field: "规则字段",
  condition: "条件字段",
  input: "结果输入",
  adjustment: "调整项",
  derivation: "派生输入"
};
const MISSING_POLICY_LABELS = {
  not_applicable: "允许缺失",
  default: "缺失取默认值",
  manual_review: "缺失转人工复核",
  fail: "缺失即阻断"
};
function usageOfKind(field, kind) {
  return ((field && field.usedBy) || []).filter((item) => item && item.kind === kind);
}
function usageSections(field) {
  return [
    { kind: "classification", label: "风险暴露划分" },
    { kind: "weight", label: "风险权重划分" }
  ].map((section) => {
    const items = usageOfKind(field, section.kind);
    return Object.assign({}, section, {
      items,
      head: items.slice(0, 3),
      rest: items.slice(3)
    });
  });
}
function usageRoleLabel(role) {
  return USAGE_ROLE_LABELS[role] || role || "";
}
function missingPolicyLabel(code) {
  return MISSING_POLICY_LABELS[code] || code || "未设置";
}
function optionPreview(field) {
  return ((field && field.options) || []).slice(0, 12);
}
function derivationText(derivation) {
  if (!derivation) return "";
  if (derivation.summary) return derivation.summary;
  const parts = [];
  if (derivation.kindLabel) parts.push(derivation.kindLabel);
  if (Array.isArray(derivation.inputs) && derivation.inputs.length) parts.push("输入 " + derivation.inputs.join("、"));
  if (derivation.expression) parts.push("表达式 " + derivation.expression);
  if (derivation.tableRef) parts.push("表 " + derivation.tableRef);
  if (derivation.caseCount) parts.push(derivation.caseCount + " 个分支");
  return parts.join("；");
}
const leftTargetFieldsBase = computed(() => {
  const text = searchTarget.value.trim().toLowerCase();
  return displayScopeTargets.value.filter((field) => {
    if (!field.inScope) return false;
    if (!inActiveScope(field)) return false;
    if (mappingStatus.value !== "all") {
      const row = taskRowMap.value.get(field.name);
      if (!row || !rowMatchesStatus(row, mappingStatus.value)) return false;
    }
    const mapped = mappedTargets.value.has(field.name);
    if (statusTarget.value === "mapped" && !mapped) return false;
    if (statusTarget.value === "unmapped" && mapped) return false;
    if (statusTarget.value === "required" && !field.required) return false;
    if (statusTarget.value === "required-unmapped" && (!field.required || mapped)) return false;
    if (!text) return true;
    return (field.name + " " + field.label + " " + field.doc).toLowerCase().includes(text);
  });
});
const leftTargetFields = computed(() => leftTargetFieldsBase.value);
const leftTargetGroups = computed(() => groupFields(leftTargetFields.value, targetGroupOf, selectedTargetSet.value));
const leftGroups = computed(() => leftTargetGroups.value.filter((group) => {
  if (groupTarget.value && group.code === groupTarget.value) return true;
  if (groupFilter.value === "all") return true;
  const summary = groupSummaryMap.value[group.code];
  if (!summary) return groupFilter.value === "pending";
  return groupFilter.value === "confirmed"
    ? summary.status.key === "confirmed"
    : summary.status.key !== "confirmed";
}));
const activeGroupSummary = computed(() => groupSummaries.value.find((group) => group.code === groupTarget.value) || null);

const planNewCount = computed(() => baseTargetFields.value.filter(inActiveScope).filter((field) => {
  const plan = newPlans.value[field.name];
  return !targetLinks(field.name).length && plan && plan.strategy === "new";
}).length);
const scopedRowCount = computed(() => mappingRowsAll.value.filter((row) => inActiveScope(row.field)).length);
const conflictCount = computed(() => mappingRowsAll.value.filter((row) => (
  inActiveScope(row.field) && !!row.link && row.status === "invalid"
)).length);

const ASSISTANT_RANK = { block: 0, review: 1, hint: 2 };
const assistantIssues = computed(() => {
  const scopedRows = mappingRowsAll.value
    .filter((row) => inActiveScope(row.field))
    .filter((row) => !groupTarget.value || (row.field.group || "UNGROUPED") === groupTarget.value);
  const list = [];
  scopedRows.forEach((row) => {
    if (row.system) return;
    const field = row.field;
    if (row.link) {
      (issueMap.value[row.link.id] || []).forEach((message, index) => {
        list.push({
          key: "invalid:" + row.link.id + ":" + index,
          severity: "block",
          type: "invalid",
          code: field.name,
          title: field.label,
          group: field.group,
          message: message,
          target: field.name,
          link: row.link
        });
      });
      if (row.link.enabled === false) {
        list.push({
          key: "disabled:" + row.link.id,
          severity: "hint",
          type: "disabled",
          code: field.name,
          title: field.label,
          group: field.group,
          message: "映射已停用，不会参与当前计算。",
          target: field.name,
          link: row.link
        });
      }
      if (row.link.mappingType !== "direct" && row.link.mappingType !== "constant" && !(row.link.steps || []).length) {
        list.push({
          key: "steps:" + row.link.id,
          severity: "review",
          type: "steps",
          code: field.name,
          title: field.label,
          group: field.group,
          message: "映射方式为 " + mappingTypeLabel(row.link.mappingType) + "，但还没有配置处理步骤。",
          target: field.name,
          link: row.link
        });
      }
      return;
    }
    if (row.skipped) return;
    if (row.plan && row.plan.strategy === "new") {
      list.push({
        key: "new:" + field.name,
        severity: field.required ? "block" : "review",
        type: "new",
        code: field.name,
        title: field.label,
        group: field.group,
        message: "待新建标准字段 " + row.plan.code + "，创建后请绑定到该目标字段。",
        target: field.name
      });
      return;
    }
    const suggestion = row.suggestion;
    if (suggestion) {
      const compatible = suggestionCompatible(row, suggestion.field);
      const prefix = field.required ? "必填监管目标字段尚未建立映射；" : "尚未配置；";
      list.push({
        key: "suggest:" + field.name,
        severity: field.required ? "block" : "hint",
        type: "suggest",
        code: field.name,
        title: field.label,
        group: field.group,
        message: prefix + "建议复用 " + suggestion.field.name + "（字段匹配度 " + suggestion.score + "%）"
          + (compatible ? "，可直接建立" + ((suggestion.field.inputMode || "manual") === "default" ? "默认值" : "直接") + "映射。" : "，但源字段与目标字段类型不同，需要人工配置转换步骤。"),
        target: field.name,
        suggestion: suggestion,
        compatible: compatible
      });
      return;
    }
    if (!field.required) return;
    list.push({
      key: "pending:" + field.name,
      severity: "block",
      type: "manual",
      code: field.name,
      title: field.label,
      group: field.group,
      message: "必填监管目标字段尚未建立映射，发布校验将被阻断。",
      target: field.name
    });
  });
  const manualPending = scopedRows.filter((row) => (
    !row.link && !row.system && !row.skipped && !row.plan && !row.suggestion && !row.field.required
  )).length;
  if (manualPending) {
    list.push({
      key: "group-pending:" + (groupTarget.value || "all") + ":" + manualPending,
      severity: "hint",
      type: "pending-group",
      code: manualPending + " 个字段",
      title: "待选择处理策略",
      group: groupTarget.value,
      message: "当前范围还有 " + manualPending + " 个非必填监管目标字段没有选择处理策略，可在表格中逐项配置、建立映射或跳过。",
      target: ""
    });
  }
  return list.sort((left, right) => (ASSISTANT_RANK[left.severity] - ASSISTANT_RANK[right.severity]));
});
const assistantCounts = computed(() => {
  const counts = { block: 0, review: 0, hint: 0 };
  assistantIssues.value.forEach((item) => { counts[item.severity] += 1; });
  return counts;
});
const assistantCount = computed(() => assistantIssueItemsAll.value.length);
const activeTargetRow = computed(() => (
  mappingRowsAll.value.find((row) => row.field.name === activeTarget.value) || null
));
const activeTargetIssues = computed(() => (
  activeTarget.value
    ? assistantIssues.value.filter((issue) => issue.target === activeTarget.value)
    : []
));
const visibleAssistantIssues = computed(() => (
  activeTarget.value ? activeTargetIssues.value : filteredAssistantIssues.value
));
function selectTargetField(name) {
  activeTarget.value = String(name || "");
  if (activeTarget.value && !bindingTarget.value) setRightMode("assistant");
}
function clearActiveTarget() {
  activeTarget.value = "";
}
const filteredAssistantIssues = computed(() => {
  const text = assistantSearch.value.trim().toLowerCase();
  if (!text) return assistantIssues.value;
  return assistantIssues.value.filter((item) => (
    item.code + " " + item.title + " " + item.message
  ).toLowerCase().includes(text));
});
const assistantScopeLabel = computed(() => (
  activeGroupSummary.value
    ? "第 " + activeGroupSummary.value.index + " 组 · " + activeGroupSummary.value.label
    : "全部监管目标"
));

// 智能助手面板：把映射行适配成单独的助手结果、概览和检查项。
const modelFindings = ref([]);
const assistantScopedRows = computed(() => mappingRowsAll.value
  .filter((row) => inActiveScope(row.field))
  .filter((row) => !groupTarget.value || (row.field.group || "UNGROUPED") === groupTarget.value));
const assistantTaskCounts = computed(() => {
  const counts = { reuse: 0, create: 0, default: 0, system: 0, skip: 0, missing: 0 };
  assistantScopedRows.value.forEach((row) => {
    if (row.system) counts.system += 1;
    else if (row.link && row.link.mappingType === "constant") counts.default += 1;
    else if (row.link) counts.reuse += 1;
    else if (row.skipped) counts.skip += 1;
    else if (row.plan && row.plan.strategy === "new") counts.create += 1;
    else counts.missing += 1;
  });
  return counts;
});
const assistantDecisionTotal = computed(() => assistantScopedRows.value.length);
const assistantSelectedCount = computed(() => (
  assistantDecisionTotal.value - assistantTaskCounts.value.missing
));
const assistantResultRows = computed(() => assistantScopedRows.value.map((row) => {
  const type = row.link
    ? (row.link.mappingType === "constant" ? "default" : "reuse")
    : row.system ? "system"
      : row.skipped ? "skip"
        : row.plan && row.plan.strategy === "new" ? "create" : "manual";
  const labels = { reuse: "复用", create: "新建", default: "默认值", system: "系统计算", skip: "跳过", manual: "待人工" };
  const tones = { reuse: "reuse", create: "create", default: "default", system: "system", skip: "skip", manual: "manual" };
  const standard = row.link
    ? (row.link.mappingType === "constant"
      ? (row.link.defaultValue || "（空）")
      : row.sources.map((source) => source.name).join(" + "))
    : row.plan ? row.plan.code
      : row.system ? "系统计算"
        : row.skipped ? "本组不处理" : "—";
  const mapping = row.link
    ? mappingTypeLabel(row.link.mappingType)
    : row.system ? "系统派生"
      : row.skipped ? "本组不处理"
        : row.plan ? "新建字段" : "待人工处理";
  return {
    targetField: row.field.name,
    targetLabel: row.field.label,
    decisionType: type,
    decisionLabel: labels[type] || type,
    tone: tones[type] || "manual",
    standard,
    mapping,
    dictionary: row.field.dictionaryCode || "",
    confidence: row.suggestion ? row.suggestion.score / 100 : 0,
    reason: rowStrategyHint(row),
    ruleReason: (row.field.usedBy || []).slice(0, 2)
      .map((usage) => [usage.ruleLabel, usage.whenText].filter(Boolean).join(" · "))
      .filter(Boolean)
      .join("；"),
    standardFieldLabel: row.sources.map((source) => source.label || source.name).join(" + "),
    mappingDetail: row.link && (row.link.steps || []).length
      ? row.link.steps.map((step) => step.name).join(" → ")
      : ""
  };
}));
function issueCategoryOf(type) {
  if (["invalid", "steps", "disabled", "manual", "pending"].includes(type)) return "config_error";
  if (["new", "suggest"].includes(type)) return "optimization";
  return "business_reasonableness";
}
function localIssueFingerprintInputs(issue) {
  return {
    linkId: issue.link ? issue.link.id : "",
    mappingType: issue.link ? issue.link.mappingType : "",
    source: issue.link ? [].concat(issue.link.sources || [issue.link.source || ""]).join(",") : "",
    enabled: issue.link ? issue.link.enabled !== false : null,
    suggestion: issue.suggestion ? issue.suggestion.field.name : "",
    plan: issue.plan ? issue.plan.code : ""
  };
}
function localIssueEvidence(issue) {
  const row = mappingRowsAll.value.find((item) => item.field.name === issue.target) || null;
  const field = row ? row.field : null;
  if (!field) return [];
  return [
    { label: "目标字段", value: field.name },
    { label: "字段类型", value: field.type || "string" },
    { label: "必填", value: field.required ? "是" : "否" },
    { label: "检查规则", value: issue.message }
  ];
}
const assistantIssueItemsAll = computed(() => {
  const local = assistantIssues.value.map((issue) => {
    const source = "local";
    const id = issueKey({
      source,
      type: issue.type,
      target: issue.target,
      linkId: issue.link && issue.link.id,
      keySuffix: issue.message
    });
    return {
      id,
      kind: issue.severity === "block" ? "blocking" : issue.severity === "review" ? "low" : "pending",
      severity: issue.severity === "block" ? "error" : issue.severity === "review" ? "warning" : "info",
      tone: issue.severity === "block" ? "rose" : issue.severity === "review" ? "amber" : "blue",
      tag: "规则检查",
      source,
      category: issueCategoryOf(issue.type),
      targetField: issue.target,
      targetLabel: issue.title,
      message: issue.message,
      suggestedAction: issue.suggestion
        ? "复用 " + issue.suggestion.field.name + (issue.compatible ? "" : "，并配置类型转换")
        : "",
      evidence: localIssueEvidence(issue),
      fingerprintInputs: localIssueFingerprintInputs(issue),
      action: issue.suggestion && issue.compatible ? "fix" : "locate",
      actionLabel: issue.suggestion && issue.compatible ? "采纳建议" : "定位并处理",
      secondaryActionLabel: "查看依据",
      raw: issue
    };
  });
  const review = modelFindings.value.map((finding, index) => {
    const source = finding.source || "review";
    const target = finding.targetField || "";
    return {
      id: issueKey({ source, type: finding.code || "review", target }),
      kind: finding.severity === "error" ? "blocking" : "pending",
      severity: finding.severity === "error" ? "error" : "warning",
      tone: finding.severity === "error" ? "rose" : "amber",
      tag: source === "model" ? "模型提示" : "配置检查",
      source,
      category: finding.category || "standard_mismatch",
      targetField: target,
      targetLabel: finding.title || finding.code || "",
      message: finding.message || "",
      suggestedAction: finding.suggestedAction || "",
      evidence: Array.isArray(finding.evidence) ? finding.evidence : [],
      fingerprintInputs: { code: finding.code || "", message: finding.message || "" },
      action: finding.suggestedAction ? "fix" : "locate",
      actionLabel: finding.suggestedAction ? "按建议调整" : "定位字段",
      secondaryActionLabel: "查看依据",
      finding,
      raw: Object.assign({}, finding, {
        key: "review-" + index + "-" + (finding.code || ""),
        target,
        title: finding.title || finding.code || ""
      })
    };
  });
  return applyIssueDecisions(local.concat(review), issueDecisions.value);
});
const assistantOpenIssueItems = computed(() => assistantIssueItemsAll.value.filter((item) => (
  !["acknowledged", "resolved"].includes(item.status)
)));
const assistantAcknowledgedCount = computed(() => assistantIssueItemsAll.value.filter((item) => item.status === "acknowledged").length);
const assistantUnifiedCounts = computed(() => {
  const counts = { block: 0, review: 0, hint: 0 };
  assistantOpenIssueItems.value.forEach((item) => {
    if (item.severity === "error") counts.block += 1;
    else if (item.severity === "warning") counts.review += 1;
    else counts.hint += 1;
  });
  return counts;
});
const assistantTaskSummary = computed(() => buildTaskSummary({
  rows: assistantScopedRows.value,
  issues: assistantIssueItemsAll.value,
  proposal: null,
  applied: false,
  readOnly: readOnly.value
}));
const assistantIssueItems = computed(() => {
  if (!activeTarget.value) return assistantIssueItemsAll.value;
  return assistantIssueItemsAll.value.filter((item) => (
    item.targetField === activeTarget.value
    || (item.raw && item.raw.target === activeTarget.value)
  ));
});
const assistantQuickActions = computed(() => {
  const actions = [];
  if (readOnly.value) {
    if (activeTarget.value) actions.push({ key: "explain-field", label: "解释当前字段", targetField: activeTarget.value });
    actions.push({ key: "quality-check", label: "查看配置依据" });
    actions.push({ key: "open-summary", label: "查看汇总" });
    return actions;
  }
  if (assistantUnifiedCounts.value.block) actions.push({ key: "fix-all", label: "按检查建议调整", primary: true });
  else actions.push({ key: "generate", label: "生成建议", primary: true });
  actions.push({ key: "quality-check", label: "质量检查" });
  actions.push({ key: "recheck-issues", label: "重新检查" });
  if (activeTarget.value) actions.push({ key: "explain-field", label: "解释当前字段", targetField: activeTarget.value });
  actions.push({ key: "focus-conflict", label: "查看冲突原因" });
  if (assistantAcknowledgedCount.value) actions.push({ key: "restore-resolved", label: "恢复已确认 " + assistantAcknowledgedCount.value });
  actions.push({ key: "open-summary", label: "查看汇总" });
  return actions;
});
const assistantBaseStatus = computed(() => {
  if (assistantUnifiedCounts.value.block) return { text: "需要处理", tone: "error" };
  if (assistantUnifiedCounts.value.review) return { text: "待复核", tone: "warn" };
  if (assistantAcknowledgedCount.value) return { text: "已确认保留", tone: "ok" };
  return { text: "就绪", tone: "idle" };
});
function onAssistantReview(findings) {
  modelFindings.value = Array.isArray(findings) ? findings.slice() : [];
}
function locateAssistantField(name) {
  if (!name) return;
  if (!scopedTargetFields.value.some((field) => field.name === name)) {
    notice.value = "字段 " + name + " 不在当前适用风险暴露范围内，不参与本次映射。";
    return;
  }
  activeTarget.value = name;
  mappingStatus.value = "all";
  mappingStage.value = "all";
  revealMappingRow(name);
  if (!expandedRows.value.includes(name)) expandedRows.value = expandedRows.value.concat(name);
  scrollToTarget(name);
}
function adoptAssistantField(name) {
  const row = mappingRowsAll.value.find((item) => item.field.name === name);
  if (!row) return;
  if (row.suggestion && suggestionCompatible(row, row.suggestion.field)) {
    adoptSuggestion(row);
    return;
  }
  if (row.plan && row.plan.strategy === "new") {
    emit("create-source", strategyPrefill(row, row.plan.code));
    return;
  }
  locateAssistantField(name);
}
function applyAssistantType(type) {
  strategyFilter.value = "";
  mappingStage.value = "all";
  if (type === "missing" || type === "manual") {
    mappingStatus.value = "pending";
  } else if (type === "create") {
    mappingStatus.value = "new";
  } else if (type === "skip") {
    mappingStatus.value = "skipped";
  } else if (type === "reuse") {
    mappingStatus.value = "mapped";
    strategyFilter.value = "reuse";
  } else if (type === "default") {
    mappingStatus.value = "mapped";
    strategyFilter.value = "constant";
  } else if (type === "system") {
    mappingStatus.value = "all";
    strategyFilter.value = "system";
  } else if (type === "quality-failed" || type === "quality-warning" || type === "unchecked") {
    mappingStatus.value = type;
  } else {
    mappingStatus.value = "all";
  }
  mappingLimit.value = 20;
  resetMappingPage();
}
function handleAssistantAction(payload) {
  const key = payload && payload.key;
  if (!key) return;
  if (key === "locate-field") { locateAssistantField(payload.targetField); return; }
  if (key === "adopt-field") { adoptAssistantField(payload.targetField); return; }
  if (key === "issue-action") {
    const issue = payload.issue || {};
    const raw = issue.raw || issue;
    const row = mappingRowsAll.value.find((item) => item.field.name === raw.target);
    if (raw.suggestion && row && suggestionCompatible(row, raw.suggestion.field)) {
      adoptAssistantField(raw.target);
    } else {
      focusAssistantIssue(raw);
    }
    return;
  }
  if (key === "issue-secondary") { showIssueBasis(payload.issue || null); return; }
  if (key === "acknowledge-issue") { resolveAssistantIssue(payload.issue || null); return; }
  if (key === "reopen-issue") { reopenAssistantIssue(payload.issue || null); return; }
  if (key === "recheck-issues") { recheckIssues(); return; }
  if (key === "fix-all") { fixAllSuggestions(); return; }
  if (key === "focus-conflict") { focusConflictIssues(); return; }
  if (key === "focus-proposal") {
    mappingStatus.value = "all";
    resetMappingPage();
    mappingLimit.value = 20;
    setRightMode("assistant");
    scrollToMappingList();
    return;
  }
  if (key === "select-group") { setGroupTarget(payload.groupId || ""); return; }
  if (key === "recheck-issues") { recheckIssues(); return; }
  if (key === "reanalyze") { reanalyze(); return; }
  if (key === "open-summary") { groupSummaryOpen.value = true; return; }
  if (key === "restore-resolved") { restoreResolvedIssues(); return; }
  if (key === "focus-type") { applyAssistantType(payload.type); return; }
  if (key === "open-tab") { applyAssistantType(payload.tab); return; }
  if (key === "clear-context") { clearActiveTarget(); return; }
}

const selectionActive = computed(() => selectedSources.value.length > 0 || selectedTargets.value.length > 0);
const selectedSourceUsage = computed(() => (
  selectedSources.value.reduce((sum, name) => sum + sourceLinkCount(name), 0)
));
const selectionEmptyText = computed(() => {
  if (selectedSources.value.length && !selectedTargets.value.length) {
    if (!selectedSourceUsage.value) return "选中的产品标准字段还没有被任何监管字段使用（×0）。";
    return "选中的产品标准字段有映射，但目标字段当前不可显示；请检查系统计算/规则输出字段或映射文档。";
  }
  return "选中的字段没有匹配的映射关系。";
});const linkedMappingRows = computed(() => (
  selectionActive.value
    ? selectedMappingRows.value.filter((row) => rowMatchesStage(row, mappingStage.value) && rowMatchesStatus(row, mappingStatus.value))
    : mappingRows.value
));
const mappingTotal = computed(() => linkedMappingRows.value.length);
const mappingPageCount = computed(() => Math.max(1, Math.ceil(mappingTotal.value / mappingPageSize.value)));
const mappingPageSafe = computed(() => Math.min(Math.max(1, mappingPage.value), mappingPageCount.value));
const mappingPageStart = computed(() => (mappingPageSafe.value - 1) * mappingPageSize.value);
const mappingPageEnd = computed(() => Math.min(mappingTotal.value, mappingPageStart.value + mappingPageSize.value));
const visibleMappingRows = computed(() => linkedMappingRows.value.slice(mappingPageStart.value, mappingPageStart.value + mappingPageSize.value));
const hasMoreMappings = computed(() => mappingPageSafe.value < mappingPageCount.value);
function resetMappingPage() {
  mappingPage.value = 1;
}
function resetMappingScroll() {
  nextTick(() => {
    const panel = listPanel.value;
    const scroller = panel && panel.querySelector ? panel.querySelector(".fm-map-scroll") : null;
    if (scroller) scroller.scrollTop = 0;
  });
}
function setMappingPage(page) {
  mappingPage.value = Math.min(Math.max(1, Number(page) || 1), mappingPageCount.value);
  scrollToMappingList();
  resetMappingScroll();
}
function setMappingPageSize(size) {
  mappingPageSize.value = MAPPING_PAGE_SIZES.includes(Number(size)) ? Number(size) : 20;
  mappingPage.value = 1;
  scrollToMappingList();
  resetMappingScroll();
}
function revealMappingRow(name) {
  const index = linkedMappingRows.value.findIndex((row) => row.field.name === name);
  if (index < 0) return;
  mappingPage.value = Math.floor(index / mappingPageSize.value) + 1;
}
const suggestions = computed(() => {
  const map = {};
  visibleMappingRows.value.forEach((row) => {
    if (!row.link && !row.system && !row.skipped) map[row.field.name] = suggestSource(row.field.name);
  });
  return map;
});
const selectedMappingCards = computed(() => {
  const names = new Set(scopedTargetFields.value.map((field) => field.name));
  return links.value
    .filter((link) => selectedMappings.value.includes(link.id) && names.has(link.target))
    .map((link) => ({ link: link }));
});
const allVisibleRowsSelected = computed(() => {
  const rows = visibleMappingRows.value.filter((row) => !row.system);
  if (!rows.length) return false;
  return rows.every((row) => (
    row.link ? selectedMappings.value.includes(row.link.id) : selectedTargets.value.includes(row.field.name)
  ));
});

const expandedRows = ref([]);
const mappingTypeFilter = ref("");
const batchType = ref("direct");
const ruleOnly = ref(false);
const bindingTarget = ref("");
const batchEditOpen = ref(false);
const batchEditForm = ref({ group: "", standardCode: "", inputMode: "keep", defaultValue: "", required: "keep" });

function rowExpanded(name) {
  return expandedRows.value.includes(name);
}
function toggleRow(name) {
  expandedRows.value = rowExpanded(name)
    ? expandedRows.value.filter((item) => item !== name)
    : expandedRows.value.concat(name);
}
function selectRow(row) {
  if (!row) return;
  selectTargetField(row.field.name);
  toggleRow(row.field.name);
}

function removeRowMapping(row) {
  if (!guardEdit()) return;
  if (!row || !row.link) return;
  links.value = links.value.filter((link) => link.id !== row.link.id);
  selectedMappings.value = selectedMappings.value.filter((id) => id !== row.link.id);
  if (selectedId.value === row.link.id) {
    clearEditSnapshot();
    configOpen.value = false;
  }
}

function batchSetType() {
  if (!guardEdit()) return;
  const linksSelected = selectedMappingCards.value.map((card) => card.link);
  if (!linksSelected.length) return;
  linksSelected.forEach((link) => setMappingType(link, batchType.value));
  notice.value = "已把 " + linksSelected.length + " 条映射改为 " + mappingTypeLabel(batchType.value) + "，尚未保存";
}

function indexOfSource(name) {
  return filteredSources.value.findIndex((field) => field.name === name);
}
function indexOfTarget(name) {
  return filteredTargets.value.findIndex((field) => field.name === name);
}

function toggleMappingSelection(id) {
  selectedMappings.value = selectedMappings.value.includes(id)
    ? selectedMappings.value.filter((item) => item !== id)
    : selectedMappings.value.concat(id);
}

function toggleAllVisibleRows() {
  const rows = visibleMappingRows.value.filter((row) => !row.system);
  if (!rows.length) return;
  if (allVisibleRowsSelected.value) {
    const ids = rows.filter((row) => row.link).map((row) => row.link.id);
    const targets = rows.filter((row) => !row.link).map((row) => row.field.name);
    selectedMappings.value = selectedMappings.value.filter((id) => !ids.includes(id));
    selectedTargets.value = selectedTargets.value.filter((name) => !targets.includes(name));
    return;
  }
  selectedMappings.value = Array.from(new Set(selectedMappings.value.concat(rows.filter((row) => row.link).map((row) => row.link.id))));
  selectedTargets.value = Array.from(new Set(selectedTargets.value.concat(rows.filter((row) => !row.link).map((row) => row.field.name))));
}

function scrollToMappingList() {
  nextTick(() => {
    if (listPanel.value && listPanel.value.scrollIntoView) listPanel.value.scrollIntoView({ behavior: "smooth", block: "start" });
  });
}

function setMappingStatus(status) {
  mappingStatus.value = status || "all";
  mappingStage.value = "all";
  mappingLimit.value = 20;
  resetMappingPage();
  scrollToMappingList();
}
function setMappingStage(stage) {
  mappingStage.value = stage || "all";
  mappingStatus.value = "all";
  mappingLimit.value = 20;
  resetMappingPage();
  scrollToMappingList();
}

function focusRequiredUnmapped() {
  mappingStatus.value = "required-pending";
  mappingLimit.value = 20;
  scrollToMappingList();
}

function focusInvalid() {
  mappingStatus.value = "error";
  mappingLimit.value = 20;
  scrollToMappingList();
}

function focusDisabled() {
  mappingStatus.value = "disabled";
  mappingLimit.value = 20;
  scrollToMappingList();
}

function focusUnusedSources() {
  statusSource.value = "unreferenced";
  scrollToMappingList();
}

function focusRuleFields() {
  ruleOnly.value = !ruleOnly.value;
  scrollToMappingList();
}

function clearMappingFocus() {
  mappingStatus.value = "all";
  mappingStage.value = "all";
  ruleOnly.value = false;
  mappingLimit.value = 20;
  resetMappingPage();
}

const MAPPING_STATUS_LABELS = {
  all: "全部",
  pending: "待处理",
  new: "待新建标准字段",
  "required-pending": "必填未配",
  mapped: "已配置",
  error: "配置冲突",
  conflict: "配置冲突",
  disabled: "已停用",
  skipped: "已跳过",
  system: "系统/规则输出",
  "quality-failed": "检查失败",
  "quality-warning": "检查警告",
  unchecked: "待决策"
};
const MAPPING_STAGE_TABS = [
  { key: "all", label: "全部" },
  { key: "strategy", label: "待定策略" },
  { key: "create", label: "待建字段" },
  { key: "map", label: "待映射" },
  { key: "improve", label: "待完善" },
  { key: "repair", label: "待修复" },
  { key: "done", label: "已完成" },
  { key: "nonmap", label: "非映射" }
];
const MAPPING_STAGE_LABELS = Object.fromEntries(MAPPING_STAGE_TABS.map((item) => [item.key, item.label]));
const mappingStatusLabel = computed(() => MAPPING_STATUS_LABELS[mappingStatus.value] || "");
const mappingStageLabel = computed(() => MAPPING_STAGE_LABELS[mappingStage.value] || "");
const STRATEGY_LABELS = {
  reuse: "复用标准字段",
  new: "新建标准字段",
  constant: "默认值 / 常量",
  system: "系统计算",
  skip: "跳过（本产品不处理）"
};
const strategyFilterLabel = computed(() => STRATEGY_LABELS[strategyFilter.value] || "");

async function removeSelectedMappings() {
  if (!guardEdit()) return;
  if (!selectedMappingCards.value.length) return;
  const yes = await askConfirm("取消选中的 " + selectedMappingCards.value.length + " 条映射关系。字段本身不会被删除。", {
    title: "批量取消映射",
    confirmText: "取消映射",
    danger: true
  });
  if (!yes) return;
  const ids = new Set(selectedMappingCards.value.map((card) => card.link.id));
  links.value = links.value.filter((link) => !ids.has(link.id));
  selectedMappings.value = [];
  selectedId.value = "";
  if (configOpen.value) {
    clearEditSnapshot();
    configOpen.value = false;
  }
}

function openBatchEdit() {
  if (readOnly.value || props.saving || !selectedSources.value.length) return;
  batchEditForm.value = { group: "", standardCode: "", inputMode: "keep", defaultValue: "", required: "keep" };
  error.value = "";
  batchEditOpen.value = true;
}

function applyBatchEdit() {
  if (readOnly.value || props.saving || !selectedSources.value.length) return;
  const form = batchEditForm.value;
  const patch = {};
  if (form.group) patch.group = form.group;
  if (form.standardCode) patch.standard_code = form.standardCode;
  if (form.inputMode !== "keep") {
    if (form.inputMode === "default" && !String(form.defaultValue || "").trim()) {
      error.value = "批量设为默认值时必须填写默认值";
      return;
    }
    patch.input_mode = form.inputMode;
    if (form.inputMode === "default") patch.default_value = String(form.defaultValue || "");
  }
  if (form.required !== "keep") patch.required = form.required === "yes";
  if (!Object.keys(patch).length) {
    error.value = "没有选择要修改的属性";
    return;
  }
  const count = selectedSources.value.length;
  emit("update-sources", { names: selectedSources.value.slice(), patch });
  batchEditOpen.value = false;
  error.value = "";
  notice.value = "已更新 " + count + " 个标准字段，保存后写入产品注册";
}

async function removeSources(names) {
  if (readOnly.value || props.saving) return;
  const list = Array.from(new Set((names || []).filter(Boolean)));
  if (!list.length) return;
  const set = new Set(list);
  const affected = links.value.filter((link) => lineSources(link).some((name) => set.has(name)));
  const removed = affected.filter((link) => lineSources(link).every((name) => set.has(name)));
  const affectedTargets = Array.from(new Set(affected.map((link) => link.target)));
  const requiredTargets = baseTargetFields.value.filter((field) => field.required && affectedTargets.includes(field.name));
  const detail = [
    "将从这个产品族移除 " + list.length + " 个标准字段。",
    affected.length
      ? "影响 " + affected.length + " 条映射，其中 " + removed.length + " 条会整体移除。"
      : "没有被任何映射引用。",
    affectedTargets.length
      ? "涉及目标字段：" + affectedTargets.slice(0, 8).join("、") + (affectedTargets.length > 8 ? " 等" : "")
      : "",
    requiredTargets.length
      ? "其中 " + requiredTargets.length + " 个必填目标字段会变成未映射，保存前需要处理。"
      : "",
    "删除只改本地草稿，保存后写入产品注册；保存前刷新页面可以放弃本次删除。"
  ].filter(Boolean).join("\n");
  const yes = await askConfirm("删除选中的 " + list.length + " 个标准字段？", {
    title: "删除标准字段",
    detail: detail,
    confirmText: "删除字段",
    cancelText: "取消",
    danger: true
  });
  if (!yes) return;
  links.value = links.value.flatMap((link) => {
    const sources = lineSources(link);
    if (!sources.some((name) => set.has(name))) return [link];
    const remaining = sources.filter((name) => !set.has(name));
    if (!remaining.length) return [];
    return [Object.assign({}, link, { sources: remaining, source: remaining[0] })];
  });
  const nextNewSources = Object.assign({}, newSources.value);
  Object.keys(nextNewSources).forEach((targetName) => {
    if (set.has(nextNewSources[targetName])) delete nextNewSources[targetName];
  });
  newSources.value = nextNewSources;
  const liveIds = new Set(links.value.map((link) => link.id));
  selectedMappings.value = selectedMappings.value.filter((id) => liveIds.has(id));
  selectedSources.value = selectedSources.value.filter((name) => !set.has(name));
  if (selectedId.value && !liveIds.has(selectedId.value)) {
    clearEditSnapshot();
    configOpen.value = false;
    selectedId.value = "";
  }
  if (fieldDetail.value && set.has(fieldDetail.value.name)) fieldDetail.value = null;
  batchEditOpen.value = false;
  emit("remove-sources", list);
  notice.value = "已删除 " + list.length + " 个标准字段，相关映射已同步更新，保存后写入产品注册";
}

function removeOneSource(field) {
  if (!field) return;
  removeSources([field.name]);
}

function batchRemoveSources() {
  removeSources(selectedSources.value.slice());
}

async function batchDirectMap() {
  if (!guardEdit()) return;
  const sources = selectedSources.value.slice();
  const targets = selectedTargets.value.slice();
  if (!sources.length || !targets.length) {
    error.value = "先分别在左右两侧选择源字段和目标字段";
    return;
  }
  if (sources.length !== targets.length) {
    error.value = "批量直接映射要求左右两侧选中的数量一致";
    return;
  }
  const occupied = targets.filter((name) => mappedTargets.value.has(name));
  if (occupied.length) {
    error.value = "目标字段已经存在映射：" + occupied.join("、") + "，请取消选择后再批量建立";
    return;
  }
  const pairs = sources.map((source, index) => ({ source: source, target: targets[index] }));
  const detail = pairs.slice(0, 10).map((pair) => pair.source + " → " + pair.target).join("\n")
    + (pairs.length > 10 ? "\n…… 共 " + pairs.length + " 组" : "");
  const yes = await askConfirm("确认按下面的对应关系建立直接映射？", {
    title: "批量建立直接映射",
    detail: detail,
    confirmText: "建立映射"
  });
  if (!yes) return;
  sources.forEach((sourceName, index) => {
    clearLocalStrategy(targets[index]);
    const source = sourceMap.value[sourceName] || {};
    const isDefault = (source.inputMode || "manual") === "default";
    links.value.push({
      id: newLinkId(),
      source: sourceName,
      sources: [sourceName],
      target: targets[index],
      mappingType: isDefault ? "constant" : "direct",
      defaultValue: isDefault ? String(source.defaultValue || "") : "",
      steps: [],
      enabled: true,
      original: null
    });
  });
  selectedSources.value = [];
  selectedTargets.value = [];
  error.value = "";
  notice.value = "已建立 " + sources.length + " 条直接映射，尚未保存到文档";
}

function setViewMode(mode) {
  viewMode.value = mode;
  try { localStorage.setItem("rwa-fm-view", mode); } catch (err) { /* ignore */ }
  if (mode === "canvas") nextTick(fit);
}

function setPrimarySource(link, name) {
  if (!guardEdit()) return;
  if (!name) {
    link.sources = [];
    link.source = "";
    return;
  }
  link.sources = [name];
  link.source = name;
}

function createLinkFromList(targetName) {
  if (!guardEdit()) return;
  const sourceName = newSources.value[targetName];
  if (!sourceName) {
    error.value = "先为目标字段选择源字段";
    return;
  }
  clearLocalStrategy(targetName);
  if (targetLinks(targetName).length) {
    editLink(targetLinks(targetName)[0]);
    return;
  }
  const source = sourceMap.value[sourceName] || {};
  const isDefault = (source.inputMode || "manual") === "default";
  const link = {
    id: newLinkId(),
    source: sourceName,
    sources: [sourceName],
    target: targetName,
    mappingType: isDefault ? "constant" : "direct",
    defaultValue: isDefault ? String(source.defaultValue || "") : "",
    steps: [],
    enabled: true,
    original: null
  };
  links.value.push(link);
  editLink(link);
}

function saveAndClose() {
  if (!selectedLink.value) return;
  if (selectedLink.value.mappingType === "constant") {
    if (!String(selectedLink.value.defaultValue || "").trim()) {
      error.value = "先填写默认值";
      return;
    }
  } else if (!lineSources(selectedLink.value)[0]) {
    error.value = "先选择源字段";
    return;
  }
  save();
  editCreatedLinkId = "";
  clearEditSnapshot();
  configOpen.value = false;
}

const outOfScopeLinks = computed(() => {
  if (!scopeActive.value) return [];
  const names = new Set(scopedTargetFields.value.map((field) => field.name));
  const known = new Set(targetFields.value.map((field) => field.name));
  return links.value.filter((link) => known.has(link.target) && !names.has(link.target));
});

const issues = computed(() => {
  const list = [];
  links.value.forEach((link) => {
    (issueMap.value[link.id] || []).forEach((message) => {
      list.push({ severity: "error", category: "invalid", message: message, link: link, action: "edit" });
    });
    if (link.enabled === false) {
      list.push({ severity: "warning", category: "disabled", message: "映射 " + lineSources(link).join(" + ") + " → " + link.target + " 已停用", link: link, action: "edit" });
    }
    if (link.mappingType !== "direct" && !(link.steps || []).length) {
      list.push({ severity: "warning", category: "steps", message: "映射 " + lineSources(link).join(" + ") + " → " + link.target + " 还没配置处理步骤", link: link, action: "edit" });
    }
  });
  invalidTargetLinks.value.forEach((link) => {
    list.push({
      severity: "error",
      category: "invalid-target",
      message: "映射 " + lineSources(link).join(" + ") + " → " + link.target + "：" + invalidTargetReason(link),
      link: link,
      action: "invalid-target"
    });
  });
  unregisteredSourceItems.value.forEach((item) => {
    list.push({
      severity: "warning",
      category: "unregistered-source",
      message: "源字段 " + item.name + " 出现在 " + item.links.length + " 条映射中，但不在产品标准字段列表里",
      action: "unregistered",
      sourceItem: item
    });
  });
  baseTargetFields.value.filter((field) => field.required && !mappedTargets.value.has(field.name)).forEach((field) => {
    list.push({ severity: "error", category: "required", message: "必填目标字段 " + field.name + " 还没有映射", field: field, action: "map" });
  });
  baseTargetFields.value.filter((field) => (
    !field.required
    && !mappedTargets.value.has(field.name)
    && !skippedTargets.value.includes(field.name)
  )).forEach((field) => {
    list.push({ severity: "warning", category: "pending", message: "非必填字段 " + field.name + " 尚未配置", field: field, action: "map" });
  });
  const rank = { error: 0, warning: 1, info: 2 };
  return list.sort((left, right) => rank[left.severity] - rank[right.severity]);
});

const ISSUE_GROUP_LABELS = {
  invalid: "配置错误",
  required: "必填未映射",
  disabled: "已停用映射",
  steps: "未配置处理步骤",
  "invalid-target": "非法映射目标",
  "unregistered-source": "未登记映射源",
  pending: "非必填未配置"
};
const ISSUE_GROUP_ORDER = ["invalid", "required", "invalid-target", "disabled", "steps", "unregistered-source", "pending"];
const issueGroupOpen = ref({});

const groupedIssues = computed(() => {
  const map = new Map();
  issues.value.forEach((item) => {
    if (!map.has(item.category)) {
      map.set(item.category, { key: item.category, label: ISSUE_GROUP_LABELS[item.category] || item.category, severity: item.severity, items: [] });
    }
    map.get(item.category).items.push(item);
  });
  return ISSUE_GROUP_ORDER.filter((key) => map.has(key)).map((key) => map.get(key));
});

function issueGroupIsOpen(group) {
  const state = issueGroupOpen.value[group.key];
  return state === undefined ? group.severity === "error" : state;
}

function toggleIssueGroup(group) {
  issueGroupOpen.value = Object.assign({}, issueGroupOpen.value, { [group.key]: !issueGroupIsOpen(group) });
}

const issueCounts = computed(() => {
  const counts = { error: 0, warning: 0, info: 0 };
  issues.value.forEach((item) => { counts[item.severity] += 1; });
  return counts;
});

function scrollToTarget(name) {
  nextTick(() => {
    revealMappingRow(name);
    nextTick(() => {
      const element = Array.from(document.querySelectorAll("[data-target]"))
        .find((item) => item.getAttribute("data-target") === String(name));
      if (element && element.scrollIntoView) element.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });
}

function openIssue(item) {
  checkOpen.value = false;
  if (item.action === "scope") {
    showScopeResolve.value = true;
    return;
  }
  if (item.action === "unregistered") {
    unregisteredOpen.value = true;
    return;
  }
  if (item.action === "invalid-target") {
    invalidTargetOpen.value = true;
    return;
  }
  if (item.link) {
    editLink(item.link);
    return;
  }
  if (item.field) {
    mappingStatus.value = "all";
    mappingLimit.value = 20;
    if (!rowExpanded(item.field.name)) expandedRows.value = expandedRows.value.concat(item.field.name);
    const suggestion = suggestSource(item.field.name);
    if (suggestion && !newSources.value[item.field.name]) {
      newSources.value = Object.assign({}, newSources.value, { [item.field.name]: suggestion.name });
    }
    scrollToTarget(item.field.name);
  }
}

function removeOutOfScopeLink(link) {
  if (!guardEdit()) return;
  links.value = links.value.filter((item) => item.id !== link.id);
  selectedMappings.value = selectedMappings.value.filter((id) => id !== link.id);
}

async function removeAllOutOfScope() {
  if (!guardEdit()) return;
  if (!outOfScopeLinks.value.length) return;
  const yes = await askConfirm("删除全部 " + outOfScopeLinks.value.length + " 条历史遗留映射？", {
    title: "清理历史遗留映射",
    confirmText: "全部删除",
    danger: true
  });
  if (!yes) return;
  const ids = new Set(outOfScopeLinks.value.map((link) => link.id));
  links.value = links.value.filter((link) => !ids.has(link.id));
  selectedMappings.value = selectedMappings.value.filter((id) => !ids.has(id));
}

function createUnregisteredSource(item) {
  if (!item || !item.name) return;
  if (readOnly.value || props.saving) return;
  emit("create-source", {
    draft: {
      name: item.name,
      label: item.label || item.name,
      label_en: item.name.replace(/_/g, " ").toUpperCase(),
      type: item.type || "string",
      group: "",
      required: false,
      status: "ACTIVE",
      description: item.label || item.name,
      dictionary: "",
      enum_values: [],
      input_mode: "manual",
      default_value: ""
    }
  });
}

async function removeUnregisteredSource(item) {
  if (!item || !item.links.length) return;
  if (!guardEdit()) return;
  const yes = await askConfirm("删除引用源字段 " + item.name + " 的 " + item.links.length + " 条映射？", {
    title: "删除未登记映射源",
    detail: "字段本身不在产品标准字段列表里，删除映射后可以从字段库重新创建。",
    confirmText: "删除映射",
    cancelText: "取消",
    danger: true
  });
  if (!yes) return;
  const ids = new Set(item.links.map((link) => link.id));
  links.value = links.value.filter((link) => !ids.has(link.id));
  const liveIds = new Set(links.value.map((link) => link.id));
  selectedMappings.value = selectedMappings.value.filter((id) => liveIds.has(id));
  if (selectedId.value && !liveIds.has(selectedId.value)) {
    clearEditSnapshot();
    configOpen.value = false;
    selectedId.value = "";
  }
  notice.value = "已删除 " + item.links.length + " 条未登记映射源的映射";
}

function removeInvalidTargetLink(link) {
  if (!link || !guardEdit()) return;
  links.value = links.value.filter((item) => item.id !== link.id);
  const liveIds = new Set(links.value.map((item) => item.id));
  selectedMappings.value = selectedMappings.value.filter((id) => liveIds.has(id));
  if (selectedId.value && !liveIds.has(selectedId.value)) {
    clearEditSnapshot();
    configOpen.value = false;
    selectedId.value = "";
  }
  notice.value = "已删除映射 " + lineSources(link).join(" + ") + " → " + link.target;
}

async function removeAllInvalidTargets() {
  if (!invalidTargetLinks.value.length) return;
  if (!guardEdit()) return;
  const yes = await askConfirm("删除全部 " + invalidTargetLinks.value.length + " 条非法目标映射？", {
    title: "清理非法映射目标",
    detail: "这些映射的目标字段是派生字段、规则输出、外部输入，或不在当前分类/权重规则文档中。",
    confirmText: "全部删除",
    cancelText: "取消",
    danger: true
  });
  if (!yes) return;
  const ids = new Set(invalidTargetLinks.value.map((link) => link.id));
  links.value = links.value.filter((link) => !ids.has(link.id));
  const liveIds = new Set(links.value.map((link) => link.id));
  selectedMappings.value = selectedMappings.value.filter((id) => liveIds.has(id));
  if (selectedId.value && !liveIds.has(selectedId.value)) {
    clearEditSnapshot();
    configOpen.value = false;
    selectedId.value = "";
  }
  notice.value = "已删除 " + ids.size + " 条非法目标映射，保存后写入映射文档";
}

function targetLinks(name) {
  return links.value.filter((link) => link.target === name);
}

function sourceLinkCount(name) {
  return links.value.filter((link) => (
    link.enabled !== false
    && (!scopeActive.value || scopeFieldSet.value.has(link.target))
    && lineSources(link).includes(name)
  )).length;
}

function newLinkId() {
  try {
    if (typeof crypto !== "undefined" && crypto.randomUUID) return "link_" + crypto.randomUUID();
  } catch (err) { /* ignore */ }
  return "link_" + Date.now() + "_" + Math.random().toString(36).slice(2, 8);
}

function linkFromMapping(mapping, id) {
  const params = (mapping.transform && mapping.transform.parameters) || {};
  const transformType = (mapping.transform && mapping.transform.type) || "direct";
  let mappingType = params.mappingType;
  if (!mappingType) {
    if (transformType === "direct") mappingType = "direct";
    else if (transformType === "constant") mappingType = "constant";
    else if (transformType === "conditional") mappingType = "conditional";
    else if (transformType === "calculation") mappingType = "calculation";
    else mappingType = "transform";
  }
  let steps = clone(params.steps || []);
  if (!steps.length && mapping.transform && mapping.transform.mapping && typeof mapping.transform.mapping === "object") {
    const step = newStep("code_map");
    step.params.map = Object.keys(mapping.transform.mapping).map((from) => ({ from: from, to: mapping.transform.mapping[from] }));
    steps = [step];
  }
  steps = steps.map((step, index) => {
    if (!step || step.id) return step;
    return Object.assign({}, step, { id: "step_" + index + "_" + (step.type || "step") });
  });
  return {
    id: id || newLinkId(),
    source: mapping.source_field || "",
    sources: clone(params.sources && params.sources.length ? params.sources : [mapping.source_field]).filter(Boolean),
    target: mapping.target_field,
    mappingType: mappingType,
    defaultValue: String(params.value ?? mapping.default_value ?? ""),
    steps: steps,
    enabled: params.enabled !== false,
    original: mapping
  };
}

function loadLinks() {
  const used = new Set();
  links.value = (props.document.mappings || []).map((mapping) => {
    const candidates = linkFromMapping(mapping, "");
    const sources = (candidates.sources || [candidates.source]).join("+");
    let base = "link:" + mapping.target_field + "|" + sources;
    let id = base;
    let seq = 1;
    while (used.has(id)) id = base + "#" + (seq++);
    used.add(id);
    return Object.assign(candidates, { id: id });
  });
  initialLinks.value = clone(links.value);
  resetHistory();
  ready.value = true;
}

function resetHistory() {
  history.value = [clone(links.value)];
  historyIndex.value = 0;
}

function pushHistory() {
  if (historyApplying.value) return;
  const snapshot = clone(links.value);
  const current = history.value[historyIndex.value];
  if (current && JSON.stringify(current) === JSON.stringify(snapshot)) return;
  history.value = history.value.slice(0, historyIndex.value + 1).concat([snapshot]);
  if (history.value.length > HISTORY_LIMIT) history.value = history.value.slice(history.value.length - HISTORY_LIMIT);
  historyIndex.value = history.value.length - 1;
}

function applyHistory(index) {
  if (readOnly.value) return;
  if (index < 0 || index >= history.value.length) return;
  const from = historyIndex.value;
  historyApplying.value = true;
  historyIndex.value = index;
  links.value = clone(history.value[index]);
  selectedMappings.value = [];
  selectedId.value = "";
  configOpen.value = false;
  clearEditSnapshot();
  error.value = "";
  notice.value = index < from
    ? (index === 0 ? "已撤销到打开页面时的状态" : "已撤销上一步修改")
    : "已重做一步修改";
  nextTick(() => { historyApplying.value = false; });
}

function undo() {
  applyHistory(historyIndex.value - 1);
}

function redo() {
  applyHistory(historyIndex.value + 1);
}

const canUndo = computed(() => historyIndex.value > 0);
const canRedo = computed(() => historyIndex.value < history.value.length - 1);

watch(links, () => {
  if (!historyApplying.value) pushHistory();
}, { deep: true });

const dirty = computed(() => JSON.stringify(links.value) !== JSON.stringify(initialLinks.value));

function markSaved() {
  initialLinks.value = clone(links.value);
  savedAt.value = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  conflictNotice.value = "";
  editCreatedLinkId = "";
  resetHistory();
}

watch(dirty, (value) => emit("update:dirty", value), { immediate: true });

function guardEdit() {
  if (!readOnly.value) return true;
  error.value = "当前监管版本已发布，字段映射只读；请先撤回发布再修改。";
  return false;
}

const changeSummary = computed(() => {
  const before = new Map();
  (initialLinks.value || []).forEach((link) => {
    before.set(link.target, link);
  });
  const after = new Map();
  (links.value || []).forEach((link) => {
    after.set(link.target, link);
  });
  const added = [];
  const changed = [];
  const removed = [];
  after.forEach((link, target) => {
    const old = before.get(target);
    if (!old) added.push(link);
    else if (JSON.stringify(old) !== JSON.stringify(link)) changed.push({ before: old, after: link });
  });
  before.forEach((link, target) => {
    if (!after.has(target)) removed.push(link);
  });
  return { added: added, changed: changed, removed: removed };
});

function suggestSourceDetail(targetName) {
  const target = targetMap.value[targetName] || {};
  const normalize = (value) => String(value || "").toLowerCase().replace(/[\s_\-()（）]/g, "");
  const targetKeys = [normalize(target.name), normalize(target.label)].filter(Boolean);
  let best = null;
  let bestScore = 0;
  sourceFields.value.forEach((field) => {
    const name = normalize(field.name);
    const label = normalize(field.label);
    if (!name && !label) return;
    let score = 0;
    targetKeys.forEach((key) => {
      if (!key) return;
      if (name === key || label === key) score = Math.max(score, 100);
      else if (name && (name.includes(key) || key.includes(name)) && Math.min(name.length, key.length) >= 3) score = Math.max(score, 72);
      else if (label && (label.includes(key) || key.includes(label)) && Math.min(label.length, key.length) >= 2) score = Math.max(score, 60);
      else {
        const left = new Set(name.split(""));
        const right = new Set(key.split(""));
        let overlap = 0;
        left.forEach((ch) => { if (right.has(ch)) overlap += 1; });
        score = Math.max(score, Math.round((overlap / Math.max(left.size, 1)) * 40));
      }
    });
    if (score > bestScore) {
      bestScore = score;
      best = field;
    }
  });
  return bestScore >= 45 ? { field: best, score: bestScore } : null;
}

function suggestSource(targetName) {
  const detail = suggestSourceDetail(targetName);
  return detail ? detail.field : null;
}

function suggestionCompatible(row, field) {
  if (!row || !field) return false;
  const targetType = row.field && row.field.type;
  const sourceType = field.type;
  if (!targetType || !sourceType) return true;
  return targetType === sourceType || targetType === "string";
}


function applySuggestion(targetName) {
  const field = suggestSource(targetName);
  if (!field) return;
  newSources.value = Object.assign({}, newSources.value, { [targetName]: field.name });
}

function clearNewPlan(name) {
  if (!name || !(name in newPlans.value)) return;
  const next = Object.assign({}, newPlans.value);
  delete next[name];
  newPlans.value = next;
  savePlans();
}
function clearSkipped(name) {
  if (!name || !skippedTargets.value.includes(name)) return;
  skippedTargets.value = skippedTargets.value.filter((item) => item !== name);
  saveSkipped();
}
function clearLocalStrategy(name) {
  clearNewPlan(name);
  clearSkipped(name);
}
function suggestStandardCode(field) {
  const base = String((field && field.name) || "NEW_FIELD").toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  const used = new Set(sourceFields.value.map((item) => String(item.name || "").toUpperCase()));
  let code = base;
  let index = 2;
  while (used.has(code)) {
    code = base + "_" + index;
    index += 1;
  }
  return code;
}
function strategyPrefill(row, code) {
  const field = row.field;
  return {
    target: {
      name: field.name,
      label: field.label,
      labelEn: field.labelEn || field.label_en || "",
      type: field.type,
      group: field.group,
      required: field.required
    },
    code: code || suggestStandardCode(field)
  };
}

async function chooseStrategy(row, value) {
  if (!row || !value || row.system || !guardEdit()) return;
  const name = row.field.name;
  if (value === "reuse") {
    clearLocalStrategy(name);
    if (row.link) {
      editLink(row.link);
      if (row.link.mappingType === "constant") {
        setMappingType(row.link, "direct");
        row.link.defaultValue = "";
      }
    } else {
      startBind(name);
    }
    return;
  }
  if (value === "constant") {
    clearLocalStrategy(name);
    if (row.link) {
      editLink(row.link);
      setMappingType(row.link, "constant");
      return;
    }
    const link = {
      id: newLinkId(),
      source: "",
      sources: [],
      target: name,
      mappingType: "constant",
      defaultValue: "",
      steps: [],
      enabled: true,
      original: null
    };
    links.value.push(link);
    editLink(link);
    editCreatedLinkId = link.id;
    return;
  }
  if (value === "new") {
    if (row.link) {
      const yes = await askConfirm("改为新建标准字段会取消 " + name + " 现有的映射关系。", {
        title: "改用新建标准字段",
        confirmText: "取消现有映射并新建"
      });
      if (!yes) return;
      links.value = links.value.filter((link) => link.id !== row.link.id);
    }
    const code = suggestStandardCode(row.field);
    newPlans.value = Object.assign({}, newPlans.value, {
      [name]: { strategy: "new", code: code, label: row.field.label, at: new Date().toISOString() }
    });
    savePlans();
    clearSkipped(name);
    emit("create-source", strategyPrefill(row, code));
    notice.value = "已登记待新建标准字段 " + code + "，创建后会自动绑定到 " + name + "。";
    return;
  }
  if (value === "skip") {
    if (row.field.required) {
      error.value = "必填监管目标字段不能跳过。";
      return;
    }
    if (row.link) {
      const yes = await askConfirm("跳过 " + name + " 会取消它现有的映射关系。", {
        title: "跳过该字段",
        confirmText: "取消映射并跳过",
        danger: true
      });
      if (!yes) return;
      links.value = links.value.filter((link) => link.id !== row.link.id);
    }
    clearNewPlan(name);
    if (!skippedTargets.value.includes(name)) {
      skippedTargets.value = skippedTargets.value.concat(name);
      saveSkipped();
    }
    notice.value = "已跳过 " + name + "（只保存在本机，不写入映射文档）。";
  }
}

function handleRowSourceClick(row) {
  if (!row) return;
  if (row.link) {
    editLink(row.link);
    return;
  }
  if (row.plan && row.plan.strategy === "new") {
    emit("create-source", strategyPrefill(row, row.plan.code));
    return;
  }
  if (row.skipped || row.system) return;
  startBind(row.field.name);
}

function rowActionLabel(row) {
  if (!row) return "";
  if (row.link) return row.status === "invalid" ? "修复" : "编辑";
  if (row.plan && row.plan.strategy === "new") return "编辑新字段";
  if (row.system) return "—";
  if (row.skipped) return "恢复";
  return "配置";
}

function doRowAction(row) {
  if (!row) return;
  if (row.link) {
    editLink(row.link);
    return;
  }
  if (row.plan && row.plan.strategy === "new") {
    emit("create-source", strategyPrefill(row, row.plan.code));
    return;
  }
  if (row.skipped) {
    clearSkipped(row.field.name);
    notice.value = "已恢复 " + row.field.name + "，可以重新选择处理策略。";
    return;
  }
  if (row.system) return;
  startBind(row.field.name);
}

function adoptSuggestion(row) {  if (!row || !row.suggestion || !guardEdit()) return;
  const field = row.suggestion.field;
  if (!suggestionCompatible(row, field)) {
    newSources.value = Object.assign({}, newSources.value, { [row.field.name]: field.name });
    expandedRows.value = expandedRows.value.includes(row.field.name)
      ? expandedRows.value
      : expandedRows.value.concat(row.field.name);
    bindingTarget.value = "";
    error.value = "建议字段 " + field.name + " 与目标字段类型不同，已带入选择器；请建立映射后补类型转换步骤。";
    return;
  }
  const link = {
    id: newLinkId(),
    source: field.name,
    sources: [field.name],
    target: row.field.name,
    mappingType: (field.inputMode || "manual") === "default" ? "constant" : "direct",
    defaultValue: (field.inputMode || "manual") === "default" ? String(field.defaultValue || "") : "",
    steps: [],
    enabled: true,
    original: null
  };
  links.value.push(link);
  clearLocalStrategy(row.field.name);
  notice.value = "已采纳建议：" + field.name + " → " + row.field.name + "，尚未保存";
}

async function smartComplete() {
  if (!guardEdit()) return;
  const pendingRows = mappingRowsAll.value
    .filter((row) => inActiveScope(row.field))
    .filter((row) => !groupTarget.value || (row.field.group || "UNGROUPED") === groupTarget.value)
    .filter((row) => !row.link && !row.system && !row.skipped && !row.plan);
  const selected = new Set(selectedTargets.value);
  const chosen = selected.size
    ? pendingRows.filter((row) => selected.has(row.field.name))
    : pendingRows;
  if (!chosen.length) {
    notice.value = selected.size
      ? "选中的字段都已有配置，没有需要智能补全的待处理字段。"
      : "当前范围没有待处理的监管目标字段。";
    setRightMode("assistant");
    return;
  }
  const groups = new Map();
  chosen.forEach((row) => {
    const code = row.field.group || "UNGROUPED";
    if (!groups.has(code)) {
      groups.set(code, {
        groupId: code,
        groupLabel: row.field.groupLabel || code,
        fields: []
      });
    }
    groups.get(code).fields.push(row.field.name);
  });
  const groupList = Array.from(groups.values());
  setRightMode("assistant");
  await nextTick();
  if (assistantPanelRef.value && typeof assistantPanelRef.value.startSmartComplete === "function") {
    const started = assistantPanelRef.value.startSmartComplete(groupList);
    const skipped = selected.size ? Math.max(0, selected.size - chosen.length) : 0;
    notice.value = started
      ? "已启动智能补全：" + groupList.length + " 组、" + chosen.length + " 个待处理字段"
        + (skipped ? "；已跳过 " + skipped + " 个已配置或非待处理字段" : "")
        + "，生成后可在右侧逐条或批量采纳。"
      : "助手正在处理上一条请求，请稍候或停止后再试。";
    return;
  }
  notice.value = "智能助手还没有准备好，请稍后重试。";
}

function selectTargetGroup(group) {
  if (!group) return;
  if (groupTarget.value === group.code) {
    groupTarget.value = "";
    return;
  }
  setGroupTarget(group.code);
}
function toggleTargetGroupPanel(group) {
  if (!group) return;
  const wasOpen = groupOpen("target", group.key);
  toggleGroup("target", group.key);
  setGroupTarget(group.code, { open: !wasOpen });
}
function groupIndexLabel(index) {
  return String(index == null ? "" : index).padStart(2, "0");
}
function targetFieldState(field) {
  if (!field) return { label: "", tone: "" };
  if (field.ruleOutput) return { label: "规则输出", tone: "ok", title: "由暴露分类结果提供，不需要产品字段映射" };
  if (field.systemCalc) return { label: "系统计算", tone: "ok", title: "系统计算字段，由规则内部生成，不需要产品字段映射" };
  if (targetLinks(field.name).length) return { label: "✓", tone: "ok", title: "已映射" };
  if (skippedTargets.value.includes(field.name)) return { label: "已跳过", tone: "skip", title: "本地跳过" };
  const plan = newPlans.value[field.name];
  if (plan && plan.strategy === "new") return { label: "待新建", tone: "new", title: "待新建标准字段 " + plan.code };
  if (field.externalInput) return { label: "外部", tone: "ext", title: "外部输入字段" };
  if (field.required) return { label: "未配置", tone: "danger", title: "必填字段尚未映射" };
  if (suggestSourceDetail(field.name)) return { label: "待处理", tone: "warn", title: "有可参考的字段建议" };
  return { label: "待处理", tone: "warn", title: "尚未配置映射" };
}
function clearTargetGroup() {
  groupTarget.value = "";
  mappingLimit.value = 20;
  targetSelectOpen.value = false;
}
function goGroup(delta) {
  const list = groupSummaries.value;
  if (!list.length) return;
  const current = list.findIndex((group) => group.code === groupTarget.value);
  let nextIndex = 0;
  if (current >= 0) nextIndex = Math.min(list.length - 1, Math.max(0, current + delta));
  else nextIndex = delta > 0 ? 0 : list.length - 1;
  setGroupTarget(list[nextIndex].code);
}

const chatGroupId = computed(() => (
  groupTarget.value
  || (groupSummaries.value[0] && groupSummaries.value[0].code)
  || ""
));
const chatDraftMappings = computed(() => draftMappings());
const chatFocusFields = computed(() => (activeTarget.value ? [activeTarget.value] : []));

function decisionToMapping(decision) {
  if (!decision) return null;
  const target = decision.targetField || decision.target_field;
  if (!target) return null;
  const type = decision.decisionType || decision.decision_type || "";
  const mapping = decision.mapping || {};
  if (type === "reuse" || type === "create") {
    const source = mapping.sourceField || mapping.source_field
      || (decision.standardField && decision.standardField.name)
      || "";
    if (!source) return null;
    return {
      targetField: target,
      sourceField: source,
      mappingType: mapping.mappingType || mapping.mapping_type || "direct",
      defaultValue: mapping.defaultValue ?? ""
    };
  }
  if (type === "default") {
    return {
      targetField: target,
      sourceField: "",
      mappingType: "constant",
      defaultValue: mapping.defaultValue ?? decision.defaultValue ?? ""
    };
  }
  return null;
}

function applyChatProposal(payload) {
  const proposal = payload && payload.proposal;
  if (!proposal || !guardEdit()) return;
  const onlyTarget = String((payload && payload.onlyTarget) || "");
  const overwrite = !!(payload && payload.overwrite);
  const targetOf = (item) => String(item.targetField || item.target_field || "");
  const decisions = (proposal.decisions || []).filter((item) => !onlyTarget || targetOf(item) === onlyTarget);
  const blockedTargets = new Set(
    decisions
      .filter((decision) => decision.validation && decision.validation.level === "blocked")
      .map((decision) => targetOf(decision))
      .filter(Boolean)
  );
  const applicableDecisions = decisions.filter((decision) => !blockedTargets.has(targetOf(decision)));
  const blockedStandardNames = new Set(
    decisions
      .filter((decision) => blockedTargets.has(targetOf(decision)))
      .map((decision) => (decision.standardField && decision.standardField.name) || "")
      .filter(Boolean)
  );
  const proposalMappings = (Array.isArray(proposal.mappings) ? proposal.mappings : [])
    .filter((item) => !onlyTarget || targetOf(item) === onlyTarget)
    .filter((item) => !blockedTargets.has(targetOf(item)));
  const standardFields = (proposal.standardFields || proposal.standard_fields || []).filter((field) => {
    if (field && blockedStandardNames.has(field.name)) return false;
    if (!onlyTarget) return true;
    const name = field && field.name;
    return name && applicableDecisions.some((decision) => {
      const standard = decision.standardField || {};
      const mapping = decision.mapping || {};
      return (standard.name || mapping.sourceField || mapping.source_field) === name;
    });
  });
  const newDictionaries = (proposal.newDictionaries || []).filter((item) => (
    item && (item.dict_code || item.code)
  ));
  if (newDictionaries.length) emit("apply-dictionaries", newDictionaries);
  if (standardFields.length) emit("apply-standard-fields", standardFields);

  const existingTargets = new Set(links.value.map((link) => link.target));
  const skippedSet = new Set(skippedTargets.value);
  const mappings = [];
  let skippedCount = 0;
  let blockedCount = 0;
  const addMapping = (item) => {
    const target = targetOf(item);
    if (!target) return;
    // 默认不覆盖已有手工配置，也不把本地跳过的字段重新打开。
    if (!overwrite && (existingTargets.has(target) || skippedSet.has(target))) {
      skippedCount += 1;
      return;
    }
    const source = String(item.sourceField || item.source_field || "");
    const mappingType = String(item.mappingType || item.mapping_type || "direct");
    const targetDef = targetMap.value[target];
    const sourceDef = sourceMap.value[source];
    if (mappingType === "direct" && targetDef && sourceDef && targetDef.type && sourceDef.type
      && targetDef.type !== sourceDef.type && targetDef.type !== "string") {
      skippedCount += 1;
      return;
    }
    mappings.push(item);
    existingTargets.add(target);
  };
  proposalMappings.forEach(addMapping);
  decisions.forEach((decision) => {
    if (decision.validation && decision.validation.level === "blocked") {
      blockedCount += 1;
      return;
    }
    const mapping = decisionToMapping(decision);
    if (mapping) addMapping(mapping);
  });

  if (mappings.length) {
    applyMappingsProposal(mappings);
    mappings.forEach((item) => {
      const target = targetOf(item);
      if (target) {
        mappingStatus.value = "all";
        if (!expandedRows.value.includes(target)) expandedRows.value = expandedRows.value.concat(target);
      }
    });
  }
  const skipped = applicableDecisions.filter((item) => (item.decisionType || item.decision_type) === "skip");
  skipped.forEach((decision) => {
    const target = targetOf(decision);
    if (target && !requiredFieldSet.value.has(target) && !skippedTargets.value.includes(target)) {
      skippedTargets.value = skippedTargets.value.concat(target);
    }
  });
  if (skipped.length) saveSkipped();
  if (!standardFields.length && !mappings.length && !skipped.length && !skippedCount && !blockedCount) return;
  notice.value = "已应用助手建议："
    + mappings.length + " 条映射"
    + (skipped.length ? "、" + skipped.length + " 个跳过字段" : "")
    + (standardFields.length ? "、" + standardFields.length + " 个标准字段" : "")
    + (newDictionaries.length ? "、" + newDictionaries.length + " 个码值字典" : "")
    + (skippedCount ? "；跳过 " + skippedCount + " 条已有配置或类型不兼容的建议" : "")
    + (blockedCount ? "；阻断 " + blockedCount + " 条未采纳" : "")
    + "，尚未保存。";
  const appliedTargets = mappings.map(targetOf).filter(Boolean);
  appliedTargets.forEach((target) => {
    const item = assistantIssueItemsAll.value.find((entry) => entry.targetField === target && entry.action === "fix");
    if (item) markIssueAccepted(item);
  });
  const appliedPayload = {
    proposalId: (proposal.meta && proposal.meta.proposalId) || proposal.proposalId || "",
    appliedTargets,
    standardFields: standardFields.map((field) => field.name).filter(Boolean),
    dictionaries: newDictionaries.map((item) => item.dict_code || item.code).filter(Boolean),
    mappings: mappings.length,
    skipped: skipped.length,
    skippedCount,
    blockedCount
  };
  emit("applied", appliedPayload);
  if (assistantPanelRef.value && assistantPanelRef.value.notifyApplied) {
    assistantPanelRef.value.notifyApplied(appliedPayload);
  }
  setRightMode("assistant");
}

function focusAssistantIssue(issue) {
  if (!issue) return;
  if (issue.type === "pending-group") {
    mappingStatus.value = "pending";
    mappingLimit.value = 20;
    setRightMode("assistant");
    scrollToMappingList();
    return;
  }
  if (issue.type === "scope") {
    showScopeResolve.value = true;
    return;
  }
  if (issue.type === "new") {
    const row = mappingRowsAll.value.find((item) => item.field.name === issue.target);
    if (row) emit("create-source", strategyPrefill(row, row.plan && row.plan.code));
    return;
  }
  if (issue.link) {
    editLink(issue.link);
    return;
  }
  const row = mappingRowsAll.value.find((item) => item.field.name === issue.target);
  if (!row) return;
  activeTarget.value = issue.target;
  mappingStatus.value = "all";
  mappingStage.value = "all";
  revealMappingRow(issue.target);
  if (!expandedRows.value.includes(issue.target)) expandedRows.value = expandedRows.value.concat(issue.target);
  if (row.suggestion && suggestionCompatible(row, row.suggestion.field)) {
    newSources.value = Object.assign({}, newSources.value, { [issue.target]: row.suggestion.field.name });
  }
  bindingTarget.value = issue.target;
  setRightMode("library");
  highlight.value = "t_" + issue.target;
  scrollToTarget(issue.target);
  window.setTimeout(() => { if (highlight.value === "t_" + issue.target) highlight.value = ""; }, 2600);
}

function showIssueBasis(issue) {
  if (!issue) {
    issueBasis.value = null;
    return;
  }
  const raw = issue.raw || issue;
  issueBasis.value = Object.assign({}, raw, {
    unified: issue,
    code: raw.code || issue.targetField || raw.target || "",
    title: raw.title || issue.targetLabel || "",
    target: raw.target || issue.targetField || "",
    severity: raw.severity === "error" ? "block" : raw.severity === "warning" ? "review" : raw.severity === "info" ? "hint" : raw.severity || (issue.severity === "error" ? "block" : issue.severity === "warning" ? "review" : "hint"),
    evidence: Array.isArray(issue.evidence) ? issue.evidence : []
  });
}

function setIssueDecision(issue, status) {
  if (!issue) return;
  const id = issue.id || issue.key || issueKey(issue);
  if (!id) return;
  const fingerprint = issue.fingerprint || issueFingerprint(issue);
  issueDecisions.value = Object.assign({}, issueDecisions.value, {
    [id]: { status, fingerprint, updatedAt: Date.now() }
  });
  saveIssueDecisions();
}

function resolveAssistantIssue(issue) {
  if (readOnly.value) return;
  const unified = (issue && issue.unified) || issue;
  if (!unified) return;
  if (unified.severity === "error") {
    notice.value = "阻断问题不能确认保留，请修复后重新检查。";
    return;
  }
  setIssueDecision(unified, "acknowledged");
  notice.value = "已确认保留 " + (unified.targetField || unified.code || "该检查项") + "，问题仍会保留在列表中。";
}

function markIssueAccepted(issue) {
  const unified = (issue && issue.unified) || issue;
  if (!unified) return;
  setIssueDecision(unified, "accepted");
}

function reopenAssistantIssue(issue) {
  const unified = (issue && issue.unified) || issue;
  const id = unified && (unified.id || unified.key || issueKey(unified));
  if (!id || !issueDecisions.value[id]) return;
  const next = Object.assign({}, issueDecisions.value);
  delete next[id];
  issueDecisions.value = next;
  saveIssueDecisions();
  notice.value = "已重新打开该检查项。";
}

function restoreResolvedIssues() {
  const acknowledged = Object.keys(issueDecisions.value).filter((id) => issueDecisions.value[id].status === "acknowledged");
  if (!acknowledged.length) return;
  const next = Object.assign({}, issueDecisions.value);
  acknowledged.forEach((id) => { delete next[id]; });
  issueDecisions.value = next;
  saveIssueDecisions();
  notice.value = "已恢复全部被确认保留的检查项。";
}

function recheckIssues() {
  issueDecisions.value = pruneIssueDecisions(issueDecisions.value, assistantIssueItemsAll.value);
  saveIssueDecisions();
  analysisAt.value = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  notice.value = "已按当前映射重新检查：阻断 " + assistantUnifiedCounts.value.block
    + " · 待复核 " + assistantUnifiedCounts.value.review
    + " · 提示 " + assistantUnifiedCounts.value.hint + "。";
}

async function fixAllSuggestions() {
  if (!guardEdit()) return;
  const candidates = assistantIssues.value.filter((issue) => (
    issue.type === "suggest" && issue.compatible && issue.suggestion
  ));
  if (!candidates.length) {
    notice.value = "当前没有可直接采纳的字段建议，请逐条人工处理。";
    return;
  }
  const yes = await askConfirm("按智能建议修复当前范围内 " + candidates.length + " 项配置？", {
    title: "一键采纳建议并修复",
    confirmText: "采纳并修复"
  });
  if (!yes) return;
  let done = 0;
  candidates.forEach((issue) => {
    const row = mappingRowsAll.value.find((item) => item.field.name === issue.target);
    if (!row || row.link || !row.suggestion) return;
    const field = row.suggestion.field;
    links.value.push({
      id: newLinkId(),
      source: field.name,
      sources: [field.name],
      target: row.field.name,
      mappingType: (field.inputMode || "manual") === "default" ? "constant" : "direct",
      defaultValue: (field.inputMode || "manual") === "default" ? String(field.defaultValue || "") : "",
      steps: [],
      enabled: true,
      original: null
    });
    clearLocalStrategy(row.field.name);
    const item = assistantIssueItemsAll.value.find((entry) => entry.targetField === row.field.name && entry.action === "fix");
    if (item) markIssueAccepted(item);
    done += 1;
  });
  notice.value = "已采纳 " + done + " 条建议，尚未保存；其余检查项需要人工确认。";
}

function reanalyze() {
  analysisAt.value = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  notice.value = "已按当前映射重新分析：阻断 " + assistantUnifiedCounts.value.block
    + " · 待复核 " + assistantUnifiedCounts.value.review
    + " · 提示 " + assistantUnifiedCounts.value.hint + "。";
}

function focusConflictIssues() {
  mappingStatus.value = "conflict";
  mappingLimit.value = 20;
  setRightMode("assistant");
  scrollToMappingList();
}

function mapNewFieldToTarget(targetName, fieldName) {
  if (!targetName || !fieldName) return;
  const source = sourceMap.value[fieldName];
  if (!source || !guardEdit()) return;
  const isDefault = (source.inputMode || "manual") === "default";
  const link = targetLinks(targetName)[0] || null;
  if (link) {
    link.sources = [fieldName];
    link.source = fieldName;
    link.mappingType = isDefault ? "constant" : "direct";
    link.defaultValue = isDefault ? String(source.defaultValue || "") : "";
    link.enabled = true;
  } else {
    links.value.push({
      id: newLinkId(),
      source: fieldName,
      sources: [fieldName],
      target: targetName,
      mappingType: isDefault ? "constant" : "direct",
      defaultValue: isDefault ? String(source.defaultValue || "") : "",
      steps: [],
      enabled: true,
      original: null
    });
  }
  clearLocalStrategy(targetName);
  mappingStatus.value = "all";
  expandedRows.value = expandedRows.value.includes(targetName)
    ? expandedRows.value
    : expandedRows.value.concat(targetName);
  notice.value = "已把新建字段 " + fieldName + " 绑定到 " + targetName + "，尚未保存。";
  nextTick(() => scrollToTarget(targetName));
}

watch(assistantCount, (value) => emit("update:assistant-count", value), { immediate: true });

watch(dirty, (value) => {
  if (value) conflictNotice.value = "";
});

async function loadDocs() {
  loading.value = true;
  error.value = "";
  try {
    const classMeta = props.docs.find((item) => item.kind === "exposure_classification");
    const weightMeta = props.docs.find((item) => item.kind === "risk_weight");
    const [classResult, weightResult] = await Promise.all([
      classMeta ? fetchRuleDocument(classMeta.id) : Promise.resolve(null),
      weightMeta ? fetchRuleDocument(weightMeta.id) : Promise.resolve(null)
    ]);
    classDoc.value = classResult ? classResult.body : null;
    weightDoc.value = weightResult ? weightResult.body : null;
  } catch (err) {
    error.value = err.message || "加载目标字段失败";
  } finally {
    loading.value = false;
  }
}

function fit() {
  const box = canvas.value;
  if (!box) return;
  const available = Math.max(320, box.clientWidth - 24);
  zoom.value = Math.max(0.35, Math.min(1, available / WORLD_W));
  pan.value = { x: 12, y: 56 };
}

function zoomBy(factor) {
  zoom.value = Math.max(0.2, Math.min(2.2, zoom.value * factor));
}

function fitVisible() {
  const box = canvas.value;
  const nodes = sourceNodes.value.concat(targetNodes.value);
  if (!box || !nodes.length) {
    fit();
    return;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  nodes.forEach((node) => {
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + node.w);
    maxY = Math.max(maxY, node.y + node.h);
  });
  const width = Math.max(120, maxX - minX);
  const height = Math.max(120, maxY - minY);
  const availableW = Math.max(260, box.clientWidth - 48);
  const availableH = Math.max(200, box.clientHeight - 48);
  const next = Math.min(1.25, Math.max(0.3, Math.min(availableW / width, availableH / height)));
  zoom.value = next;
  pan.value = {
    x: (box.clientWidth - width * next) / 2 - minX * next,
    y: (box.clientHeight - height * next) / 2 - minY * next
  };
}

const layoutKey = computed(() => "rwa-fm-layout:" + ((props.meta && props.meta.name) || (props.document && props.document.mapping_name) || "default"));

function loadOffsets() {
  try {
    offsets.value = JSON.parse(localStorage.getItem(layoutKey.value) || "{}") || {};
  } catch (err) {
    offsets.value = {};
  }
}
function saveOffsets() {
  try { localStorage.setItem(layoutKey.value, JSON.stringify(offsets.value)); } catch (err) { /* ignore */ }
}
function autoLayout() {
  offsets.value = {};
  saveOffsets();
  nextTick(fitVisible);
}
function resetLayout() {
  offsets.value = {};
  saveOffsets();
  nextTick(fit);
}

let sourceAnchor = -1;
let targetAnchor = -1;

function startBind(targetName) {
  if (!guardEdit()) return;
  bindingTarget.value = targetName;
  setRightMode("library");
  expandGroups("source", true);
  error.value = "";
}

function cancelBind() {
  bindingTarget.value = "";
}

function onSourceRowClick(field, index, event) {
  if (bindingTarget.value) {
    bindSourceToTarget(field.name);
    return;
  }
  pickSourceRow(field, index, event);
}

/** 绑定模式下点右侧标准字段：直接建立/替换为目标字段的映射，不再打开抽屉。 */
function bindSourceToTarget(sourceName) {
  const targetName = bindingTarget.value;
  if (!targetName) return;
  bindSourceNameToTarget(sourceName, targetName);
}

function bindSourceNameToTarget(sourceName, targetName) {
  if (!targetName || !sourceName || !guardEdit()) return;
  clearLocalStrategy(targetName);
  const source = sourceMap.value[sourceName] || {};
  const isDefault = (source.inputMode || "manual") === "default";
  const link = targetLinks(targetName)[0] || null;
  if (link) {
    link.sources = [sourceName];
    link.source = sourceName;
    if (link.mappingType === "constant" && !isDefault) link.mappingType = "direct";
    if (link.mappingType === "constant") link.defaultValue = String(source.defaultValue || "");
    link.enabled = true;
  } else {
    links.value.push({
      id: newLinkId(),
      source: sourceName,
      sources: [sourceName],
      target: targetName,
      mappingType: isDefault ? "constant" : "direct",
      defaultValue: isDefault ? String(source.defaultValue || "") : "",
      steps: [],
      enabled: true,
      original: null
    });
  }
  bindingTarget.value = "";
  dragTarget.value = "";
  notice.value = "已将 " + targetName + " 绑定至 " + sourceName + "，尚未保存";
}

function onSourceDragStart(field, event) {
  if (readOnly.value || !field) return;
  event.dataTransfer.setData("text/plain", field.name);
  event.dataTransfer.effectAllowed = "copy";
}

function onTargetDragOver(row, event) {
  if (!row || row.system || readOnly.value) return;
  dragTarget.value = row.field.name;
  event.preventDefault();
  event.dataTransfer.dropEffect = "copy";
}

function onTargetDragLeave(row) {
  if (row && dragTarget.value === row.field.name) dragTarget.value = "";
}

function onTargetDrop(row, event) {
  if (!row || row.system) return;
  event.preventDefault();
  const sourceName = event.dataTransfer.getData("text/plain");
  dragTarget.value = "";
  if (!sourceName) return;
  bindSourceNameToTarget(sourceName, row.field.name);
}

function pickSourceRow(field, index, event) {
  if (event && event.shiftKey && sourceAnchor >= 0) {
    const list = filteredSources.value;
    const start = Math.min(sourceAnchor, index);
    const end = Math.max(sourceAnchor, index);
    const names = list.slice(start, end + 1).map((item) => item.name);
    selectedSources.value = Array.from(new Set(selectedSources.value.concat(names)));
  } else {
    toggleSource(field.name);
  }
  sourceAnchor = index;
}

function pickTargetRow(field, index, event) {
  if (field && (field.systemCalc || field.externalInput)) {
    notice.value = field.externalInput ? "外部输入字段由外部系统提供，不需要建立产品字段映射。" : "系统计算字段由计算引擎生成，不需要人工映射。";
    return;
  }
  selectTargetField(field && field.name);
  if (event && event.shiftKey && targetAnchor >= 0) {
    const list = filteredTargets.value;
    const start = Math.min(targetAnchor, index);
    const end = Math.max(targetAnchor, index);
    const names = list.slice(start, end + 1).map((item) => item.name);
    selectedTargets.value = Array.from(new Set(selectedTargets.value.concat(names)));
  } else {
    toggleTarget(field.name);
  }
  targetAnchor = index;
}

function toggleSource(name) {
  selectedSources.value = selectedSources.value.includes(name)
    ? selectedSources.value.filter((item) => item !== name)
    : selectedSources.value.concat(name);
}
function toggleTarget(name) {
  const field = allTargetFields.value.find((item) => item.name === name);
  if (field && (field.systemCalc || field.externalInput)) {
    notice.value = field.externalInput ? "外部输入字段由外部系统提供，不需要建立产品字段映射。" : "系统计算字段由计算引擎生成，不需要人工映射。";
    return;
  }
  selectedTargets.value = selectedTargets.value.includes(name)
    ? selectedTargets.value.filter((item) => item !== name)
    : selectedTargets.value.concat(name);
}
function selectAllSources() { selectedSources.value = filteredSources.value.map((field) => field.name); }
function clearSources() { selectedSources.value = []; }

function targetSelectable(field) {
  return !!field && !field.systemCalc && !field.externalInput;
}
function targetInCurrentGroup(field) {
  return !groupTarget.value || (field.group || "UNGROUPED") === groupTarget.value;
}
function targetSelectList(mode) {
  if (mode === "filtered") return filteredTargets.value.filter(targetSelectable).filter((field) => inActiveScope(field));
  if (mode === "group" && !groupTarget.value) return [];
  let list = baseTargetFields.value.filter(targetSelectable).filter((field) => inActiveScope(field));
  if (mode === "group") list = list.filter(targetInCurrentGroup);
  return list;
}
const targetSelectOptions = computed(() => ([
  { key: "filtered", label: "全选当前筛选", count: targetSelectList("filtered").length, disabled: !targetSelectList("filtered").length },
  { key: "group", label: "全选本组", count: targetSelectList("group").length, disabled: !groupTarget.value || !targetSelectList("group").length },
  { key: "all", label: "全选全部", count: targetSelectList("all").length, disabled: !targetSelectList("all").length }
]));
const selectedTargetGroupCount = computed(() => new Set(
  selectedTargets.value.map((name) => (targetMap.value[name] && targetMap.value[name].group) || "UNGROUPED")
).size);
function selectTargetsByMode(mode) {
  const list = targetSelectList(mode);
  if (!list.length) return;
  selectedTargets.value = Array.from(new Set(list.map((field) => field.name)));
  targetSelectOpen.value = false;
  mappingLimit.value = Math.max(20, selectedTargets.value.length);
  resetMappingPage();
  notice.value = "已选择 " + selectedTargets.value.length + " 个监管目标字段";
}
function selectAllTargets() { selectTargetsByMode("filtered"); }
function clearTargets() { selectedTargets.value = []; targetSelectOpen.value = false; }
function closeTargetSelectOnOutside(event) {
  if (!targetSelectOpen.value) return;
  if (event.target && event.target.closest && event.target.closest(".fm-target-select")) return;
  targetSelectOpen.value = false;
}

function clearSourceFilters() {
  searchSource.value = "";
  groupSource.value = "";
  statusSource.value = "all";
  standardSource.value = "all";
  selectedSources.value = [];
}
function clearTargetFilters() {
  searchTarget.value = "";
  groupTarget.value = "";
  statusTarget.value = "all";
  selectedTargets.value = [];
  targetSelectOpen.value = false;
}

function startNodeDrag(node, event) {
  if (!guardEdit()) return;
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  const offset = offsetFor(node.kind, node.name);
  nodeDrag = {
    kind: node.kind,
    name: node.name,
    sx: event.clientX,
    sy: event.clientY,
    dx: offset.dx,
    dy: offset.dy,
    moved: false
  };
  window.addEventListener("pointermove", moveNodeDrag);
  window.addEventListener("pointerup", endNodeDrag);
}
function moveNodeDrag(event) {
  if (!nodeDrag) return;
  const mx = event.clientX - nodeDrag.sx;
  const my = event.clientY - nodeDrag.sy;
  if (Math.hypot(mx, my) > 3) nodeDrag.moved = true;
  offsets.value = {
    ...offsets.value,
    [nodeDrag.kind + ":" + nodeDrag.name]: { dx: nodeDrag.dx + mx / zoom.value, dy: nodeDrag.dy + my / zoom.value }
  };
}
function endNodeDrag() {
  window.removeEventListener("pointermove", moveNodeDrag);
  window.removeEventListener("pointerup", endNodeDrag);
  if (!nodeDrag) return;
  const dragged = nodeDrag;
  nodeDrag = null;
  if (dragged.moved) {
    saveOffsets();
    return;
  }
  if (dragged.kind === "source") toggleSource(dragged.name);
  else toggleTarget(dragged.name);
}

function onNodeDoubleClick(node) {
  if (node.kind === "target") {
    const link = targetLinks(node.name)[0];
    if (link) editLink(link);
    return;
  }
  const link = links.value.find((item) => lineSources(item).includes(node.name));
  if (link) editLink(link);
}

function onCanvasDown(event) {
  if (event.target.closest(".fm-node") || event.target.closest(".fm-line")) return;
  panState = { x: event.clientX, y: event.clientY, ox: pan.value.x, oy: pan.value.y };
  canvas.value.setPointerCapture(event.pointerId);
}
function onCanvasMove(event) {
  if (!panState) return;
  pan.value = { x: panState.ox + event.clientX - panState.x, y: panState.oy + event.clientY - panState.y };
}
function onCanvasUp() { panState = null; }

function onWheel(event) {
  if (event.shiftKey) {
    pan.value = { x: pan.value.x - event.deltaX, y: pan.value.y - event.deltaY };
    return;
  }
  zoomBy(event.deltaY < 0 ? 1.08 : 1 / 1.08);
}

function worldPoint(clientX, clientY) {
  const rect = canvas.value.getBoundingClientRect();
  return {
    x: (clientX - rect.left - pan.value.x) / zoom.value,
    y: (clientY - rect.top - pan.value.y) / zoom.value
  };
}

function startConnect(field, event) {
  if (!guardEdit()) return;
  if (event.button !== 0) return;
  event.preventDefault();
  event.stopPropagation();
  connecting.value = { source: field.name, x: 0, y: 0 };
  const point = worldPoint(event.clientX, event.clientY);
  connecting.value.x = point.x;
  connecting.value.y = point.y;
  window.addEventListener("pointermove", moveConnect);
  window.addEventListener("pointerup", endConnect);
}
function moveConnect(event) {
  if (!connecting.value) return;
  const point = worldPoint(event.clientX, event.clientY);
  connecting.value.x = point.x;
  connecting.value.y = point.y;
}
async function endConnect(event) {
  window.removeEventListener("pointermove", moveConnect);
  window.removeEventListener("pointerup", endConnect);
  if (!connecting.value) return;
  const sourceName = connecting.value.source;
  connecting.value = null;
  const element = document.elementFromPoint(event.clientX, event.clientY);
  const node = element && element.closest ? element.closest(".fm-node.target") : null;
  if (!node) return;
  const targetName = node.getAttribute("data-name");
  if (!targetName) return;
  if (!guardEdit()) return;
  const existing = links.value.find((link) => link.target === targetName);
  if (existing) {
    if (!lineSources(existing).includes(sourceName)) {
      const yes = await askConfirm("目标字段 " + targetName + " 已有映射，要把 " + sourceName + " 加入这条映射变成组合映射吗？", {
        title: "目标字段已有映射",
        confirmText: "加入组合映射",
        cancelText: "打开原映射"
      });
      if (yes) {
        existing.sources = lineSources(existing).concat(sourceName);
        existing.mappingType = "composite";
      }
    }
    selectedId.value = existing.id;
    configOpen.value = true;
    return;
  }
  const source = sourceMap.value[sourceName];
  if (!source) return;
  const isDefault = (source.inputMode || "manual") === "default";
  const link = {
    id: newLinkId(),
    source: sourceName,
    sources: [sourceName],
    target: targetName,
    mappingType: isDefault ? "constant" : "direct",
    defaultValue: isDefault ? String(source.defaultValue || "") : "",
    steps: [],
    enabled: true,
    original: null
  };
  links.value.push(link);
  selectedId.value = link.id;
  editLink(link);
}

function focusNode(node) {
  if (!node) return;
  highlight.value = node.id;
  pan.value = { x: pan.value.x, y: 80 - node.y * zoom.value };
}

function openSource(field) {
  focusNode(sourceNodes.value.find((node) => node.name === field.name));
}

function openTarget(field) {
  if (field && (field.systemCalc || field.externalInput)) {
    notice.value = field.externalInput ? "外部输入字段由外部系统提供，不需要建立产品字段映射。" : "系统计算字段由计算引擎生成，不需要人工映射。";
    return;
  }
  focusNode(targetNodes.value.find((node) => node.name === field.name));
  const link = targetLinks(field.name)[0];
  if (link) {
    selectedId.value = link.id;
    configOpen.value = true;
  }
}

function selectLine(line) {
  selectedId.value = line.linkId;
}

function editLine(linkId) {
  const link = links.value.find((item) => item.id === linkId);
  if (link) editLink(link);
}

function editLink(link) {
  // 先把当前状态记入历史，取消编辑时可以连同抽屉里的中间步骤一起回滚。
  pushHistory();
  editHistoryIndex = historyIndex.value;
  editSnapshot = clone(link);
  editSnapshotId = link.id;
  selectedId.value = link.id;
  configOpen.value = true;
  editingStepId.value = "";
  testResult.value = null;
  testValues.value = {};
  if (link.mappingType === "constant" && !String(link.defaultValue || "").trim()) {
    const field = sourceMap.value[link.sources[0]] || {};
    link.defaultValue = field.defaultValue || "";
  }
  lineSources(link).forEach((name) => {
    if (testValues.value[name] === undefined) {
      const field = sourceMap.value[name];
      testValues.value[name] = field && field.type === "number" ? 100 : field && field.type === "boolean" ? true : "示例";
    }
  });
}

function clearEditSnapshot() {
  editSnapshot = null;
  editSnapshotId = "";
  editHistoryIndex = -1;
}

function closeConfig() {
  if (editSnapshot && editSnapshotId) {
    const snapshot = editSnapshot;
    const id = editSnapshotId;
    const restoreIndex = editHistoryIndex;
    historyApplying.value = true;
    links.value = links.value.map((link) => (link.id === id ? clone(snapshot) : link));
    if (restoreIndex >= 0 && restoreIndex < history.value.length) {
      history.value = history.value.slice(0, restoreIndex + 1);
      historyIndex.value = restoreIndex;
    }
    nextTick(() => { historyApplying.value = false; });
  }
  if (editCreatedLinkId) {
    links.value = links.value.filter((link) => link.id !== editCreatedLinkId);
    editCreatedLinkId = "";
  }
  clearEditSnapshot();
  configOpen.value = false;
  editingStepId.value = "";
  testResult.value = null;
  testValues.value = {};
  error.value = "";
}

function targetNodeTitle(field) {
  const link = targetLinks(field.name)[0];
  if (!link) return "未映射";
  const status = { configured: "已配置", pending: "待配置", invalid: "配置有误", disabled: "已禁用" }[lineStatus(link)] || "";
  return mappingTypeLabel(link.mappingType) + " · " + (link.steps || []).length + " 个处理步骤 · " + status;
}

function addSourceToLink(link, name) {
  if (!link.sources.includes(name)) link.sources = link.sources.concat(name);
}

function removeSourceFromLink(link, name) {
  if (link.sources.length <= 1) return;
  link.sources = link.sources.filter((item) => item !== name);
}

function toggleCompositeSource(link, name, checked) {
  if (!guardEdit()) return;
  if (checked) addSourceToLink(link, name);
  else removeSourceFromLink(link, name);
}

function addStep(link) {
  if (!guardEdit()) return;
  if (!stepPicker.value) return;
  const step = newStep(stepPicker.value);
  link.steps = (link.steps || []).concat(step);
  if (link.mappingType === "direct") link.mappingType = "transform";
  editingStepId.value = step.id;
  stepPicker.value = "";
}

function editStepLink(link, step) {
  editingStepId.value = step.id;
  const type = stepType(step.type);
  if (type && !step.name) step.name = type.label;
}

function setMappingType(link, value) {
  if (!guardEdit()) return;
  link.mappingType = value;
  if (value === "constant" && !String(link.defaultValue || "").trim()) {
    const source = sourceMap.value[link.sources[0]] || {};
    link.defaultValue = source.defaultValue || "";
  }
  if (value !== "composite" && link.sources.length > 1) link.sources = [link.sources[0]];
}

function removeStep(link, index) {
  if (!guardEdit()) return;
  link.steps.splice(index, 1);
  editingStepId.value = "";
}

function moveStep(link, index, delta) {
  if (!guardEdit()) return;
  const target = index + delta;
  if (target < 0 || target >= link.steps.length) return;
  const list = link.steps.slice();
  const item = list.splice(index, 1)[0];
  list.splice(target, 0, item);
  link.steps = list;
}

function addCase(step) {
  if (!step.params.cases) step.params.cases = [];
  step.params.cases.push({ when: { field: "$value", op: "eq", match: "" }, value: "" });
}
function removeCase(step) {
  step.params.cases.pop();
}
function addPair(step, key) {
  if (!step.params[key]) step.params[key] = [];
  step.params[key].push({ from: "", to: "" });
}
function removePair(step, key) {
  step.params[key].pop();
}
function toggleStepField(step, key, name, checked) {
  if (!step.params[key]) step.params[key] = [];
  if (checked) {
    if (!step.params[key].includes(name)) step.params[key] = step.params[key].concat(name);
  } else {
    step.params[key] = step.params[key].filter((item) => item !== name);
  }
}

function deleteLink() {
  if (!guardEdit()) return;
  if (!selectedLink.value) return;
  links.value = links.value.filter((link) => link.id !== selectedLink.value.id);
  if (editCreatedLinkId === selectedLink.value.id) editCreatedLinkId = "";
  selectedId.value = "";
  clearEditSnapshot();
  configOpen.value = false;
}

function fillSample() {
  const link = selectedLink.value;
  if (!link) return;
  const values = {};
  lineSources(link).forEach((name, index) => {
    const field = sourceMap.value[name];
    if (!field) return;
    if (field.type === "number") values[name] = 100 + index;
    else if (field.type === "boolean") values[name] = true;
    else if (field.type === "date") values[name] = "2026-01-01";
    else values[name] = "示例" + (index + 1);
  });
  testValues.value = values;
}

function runTest() {
  if (!selectedLink.value) return;
  if (selectedLink.value.mappingType === "constant") {
    const value = selectedLink.value.defaultValue;
    testResult.value = {
      ok: String(value || "").trim() !== "",
      output: value,
      records: [{ index: 0, id: "constant", name: "默认值", before: "—", after: value, ok: String(value || "").trim() !== "", error: "" }],
      failedIndex: 0,
      error: String(value || "").trim() ? "" : "默认值为空"
    };
    return;
  }
  const sample = {};
  Object.keys(testValues.value).forEach((key) => {
    sample[key] = testValues.value[key];
  });
  testResult.value = runLink(selectedLink.value, sample);
}

function openCheck() {
  checkOpen.value = true;
}

function currentBody() {
  const mappings = links.value
    .filter((link) => lineSources(link)[0] || link.mappingType === "constant")
    .map((link) => {
    const original = link.original || {};
    const sourceName = link.sources[0] || "";
    const source = sourceMap.value[sourceName] || {};
    const target = targetMap.value[link.target] || {};
    const sourceStandard = standardMap.value.get(source.standardCode || original.source_standard || "") || null;
    const targetStandard = standardMap.value.get(target.standardCode || original.target_standard || "") || null;
    const transform = Object.assign({}, original.transform || {});
    transform.type = engineTransformType(link.mappingType, link.steps);
    transform.parameters = Object.assign({}, (original.transform || {}).parameters || {}, {
      mappingType: link.mappingType,
      sources: link.sources,
      steps: link.steps,
      enabled: link.enabled !== false
    });
    if (link.mappingType === "constant") {
      transform.type = "constant";
      transform.parameters.value = link.defaultValue;
      transform.parameters.steps = [];
    }
    return Object.assign({}, original, {
      source_field: sourceName,
      target_field: link.target,
      source_type: link.mappingType === "constant" ? "constant" : mappingSourceType(source.type || (sourceStandard && sourceStandard.value_type) || original.source_type || "string"),
      target_type: target.type || (targetStandard && targetStandard.value_type) || original.target_type || "string",
      source_standard: source.standardCode || original.source_standard || undefined,
      target_standard: target.standardCode || original.target_standard || undefined,
      transform: transform,
      required: original.required !== undefined ? original.required : true,
      missing_policy: original.missing_policy || target.missingPolicy || "manual_review",
      target_group: original.target_group || target.group || "PRODUCT_TRANSACTION",
      role: original.role || (target.systemCalc ? "COMPUTED" : "RULE_INPUT"),
      description: original.description || source.label || "",
      regulatory_reference: original.regulatory_reference || ""
    });
  });
  const body = clone(props.document);
  body.mappings = mappings;
  return body;
}

function exportReviewCsv() {
  const header = ["目标字段", "目标字段名", "必填", "源字段", "映射方式", "处理步骤", "状态", "说明"];
  const rows = mappingBaseTargets.value.map((field) => {
    const link = targetLinks(field.name)[0] || null;
    const sources = link ? lineSources(link).map((name) => (sourceMap.value[name] || { name: name })) : [];
    return [
      field.name,
      field.label,
      field.required ? "是" : "",
      sources.map((source) => source.name).join(" + "),
      link ? mappingTypeLabel(link.mappingType) : "",
      link ? (link.steps || []).map((step) => step.name).join(" → ") : "",
      link ? ((LINK_STATUS_LABELS[lineStatus(link)] || lineStatus(link))) : "待映射",
      link && link.original ? (link.original.description || "") : ""
    ];
  });
  const escape = (value) => '"' + String(value == null ? "" : value).replace(/"/g, '""') + '"';
  const csv = "﻿" + [header].concat(rows).map((line) => line.map(escape).join(",")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = ((props.meta && props.meta.name) || (props.document && props.document.mapping_name) || "data-mapping") + "-审阅表.csv";
  a.click();
  URL.revokeObjectURL(a.href);
}

async function openImport() {
  if (readOnly.value) return;
  showImport.value = true;
  importLoading.value = true;
  importDoc.value = null;
  importDocId.value = "";
  try {
    const params = props.jurisdiction ? { jurisdiction: props.jurisdiction, kind: "data_mapping" } : { kind: "data_mapping" };
    const rows = await fetchRuleDocuments(params);
    importOptions.value = rows.filter((item) => item.kind === "data_mapping" && (!props.meta || item.id !== props.meta.id));
  } catch (err) {
    error.value = err.message || "读取可导入的映射文档失败";
  } finally {
    importLoading.value = false;
  }
}

async function loadImportDoc(id) {
  importDocId.value = id;
  importDoc.value = null;
  if (!id) return;
  importLoading.value = true;
  try {
    importDoc.value = await fetchRuleDocument(id);
  } catch (err) {
    error.value = err.message || "读取映射文档失败";
  } finally {
    importLoading.value = false;
  }
}

const importPreview = computed(() => {
  if (!importDoc.value || !importDoc.value.body) return [];
  const known = new Set(targetFields.value.map((field) => field.name));
  return (importDoc.value.body.mappings || [])
    .filter((mapping) => !scopeActive.value || scopeFieldSet.value.has(mapping.target_field))
    .map((mapping) => {
      const target = mapping.target_field;
      const link = targetLinks(target)[0] || null;
      return {
        mapping: mapping,
        target: target,
        source: mapping.source_field,
        known: known.has(target),
        existing: !!link,
        inScope: !scopeActive.value || scopeFieldSet.value.has(target)
      };
    });
});

const importStats = computed(() => {
  const rows = importPreview.value.filter((row) => row.known && row.inScope);
  return {
    total: rows.length,
    fresh: rows.filter((row) => !row.existing).length,
    overwrite: rows.filter((row) => row.existing).length
  };
});

async function applyImport() {
  if (!guardEdit()) return;
  if (!importDoc.value) return;
  const candidates = importPreview.value.filter((row) => (
    row.known
    && row.inScope
    && (importMode.value === "overwrite" || !row.existing)
  ));
  if (!candidates.length) {
    error.value = "没有可导入的映射";
    return;
  }
  const yes = await askConfirm("导入 " + candidates.length + " 条映射？导入后仍需点击「保存映射」才会写入文档。", {
    title: "导入字段映射",
    detail: importMode.value === "overwrite" ? "同目标字段的现有映射会被覆盖。" : "只补充还没有映射的目标字段。",
    confirmText: "导入"
  });
  if (!yes) return;
  const targets = new Set(candidates.map((row) => row.target));
  if (importMode.value === "overwrite") {
    links.value = links.value.filter((link) => !targets.has(link.target));
  }
  candidates.forEach((row) => {
    links.value.push(linkFromMapping(row.mapping, newLinkId()));
  });
  notice.value = "已导入 " + candidates.length + " 条映射，尚未保存";
  showImport.value = false;
}

function copyTransform(link) {
  if (!link) return;
  storedTransform.value = {
    mappingType: link.mappingType,
    defaultValue: link.defaultValue || "",
    steps: clone(link.steps || [])
  };
  notice.value = "已复制转换配置，可粘贴到其它映射";
}

function pasteTransform(link) {
  if (!guardEdit()) return;
  if (!link || !storedTransform.value) return;
  link.mappingType = storedTransform.value.mappingType;
  link.defaultValue = storedTransform.value.defaultValue || "";
  link.steps = clone(storedTransform.value.steps);
  notice.value = "已粘贴转换配置，尚未保存";
}

function openTemplateApply(link) {
  if (!link || !storedTransform.value) return;
  templateSourceId.value = link.id;
  templateTargets.value = links.value.filter((item) => item.id !== link.id).map((item) => item.id);
  showTemplates.value = true;
}

function toggleTemplateTarget(id) {
  templateTargets.value = templateTargets.value.includes(id)
    ? templateTargets.value.filter((item) => item !== id)
    : templateTargets.value.concat(id);
}

function applyStoredTransform() {
  if (!guardEdit()) return;
  if (!storedTransform.value || !templateTargets.value.length) return;
  const ids = new Set(templateTargets.value);
  links.value.forEach((link) => {
    if (!ids.has(link.id)) return;
    link.mappingType = storedTransform.value.mappingType;
    link.defaultValue = storedTransform.value.defaultValue || "";
    link.steps = clone(storedTransform.value.steps);
  });
  notice.value = "已把转换配置应用到 " + ids.size + " 条映射，尚未保存";
  showTemplates.value = false;
}

function applyRouteSource() {
  const name = String(route.query.source || "");
  if (!name) return;
  selectedSources.value = [name];
  selectedTargets.value = [];
  selectedMappings.value = [];
  statusSource.value = "all";
  notice.value = "已筛选引用「" + name + "」的映射";
  scrollToMappingList();
}

// 工作台已挂载时再点标准字段里的「映射 N」，路由参数变化走这里。
watch(() => route.query.source, () => applyRouteSource());

function applyRouteTarget() {
  const name = String(route.query.target || "");
  if (!name) return;
  mappingStatus.value = "all";
  mappingStage.value = "all";
  mappingLimit.value = 20;
  revealMappingRow(name);
  if (!rowExpanded(name)) expandedRows.value = expandedRows.value.concat(name);
  const link = targetLinks(name)[0];
  if (link) editLink(link);
  else {
    const suggestion = suggestSource(name);
    if (suggestion) newSources.value = Object.assign({}, newSources.value, { [name]: suggestion.name });
  }
  scrollToTarget(name);
}

function validateForSave() {
  const blockers = [];
  const warnings = [];
  const seenBlocker = new Set();
  const pushBlocker = (item) => {
    const key = item.type + ":" + item.target + ":" + item.message;
    if (seenBlocker.has(key)) return;
    seenBlocker.add(key);
    blockers.push(item);
  };
  baseTargetFields.value.filter(inActiveScope).forEach((field) => {
    const link = targetLinks(field.name)[0] || null;
    if (field.required && !link) {
      pushBlocker({
        type: "required",
        target: field.name,
        message: "必填监管目标字段 " + field.name + " 还没有映射"
      });
    }
    if (!link) {
      if (!field.required && !skippedTargets.value.includes(field.name)) {
        warnings.push({ type: "pending", target: field.name, message: "非必填字段 " + field.name + " 尚未配置" });
      }
      return;
    }
    (issueMap.value[link.id] || []).forEach((message) => {
      pushBlocker({ type: "invalid", target: field.name, message: message });
    });
    if (link.enabled === false) {
      warnings.push({ type: "disabled", target: field.name, message: "字段 " + field.name + " 的映射已停用" });
    }
    if (link.mappingType !== "direct" && link.mappingType !== "constant" && !(link.steps || []).length) {
      warnings.push({ type: "steps", target: field.name, message: "字段 " + field.name + " 还没有配置处理步骤" });
    }
  });
  invalidTargetLinks.value.forEach((link) => {
    pushBlocker({
      type: "invalid-target",
      target: link.target,
      message: "映射目标 " + link.target + "：" + invalidTargetReason(link)
    });
  });
  unregisteredSourceItems.value.forEach((item) => {
    warnings.push({
      type: "unregistered-source",
      target: item.name,
      message: "源字段 " + item.name + " 出现在映射中，但不在产品标准字段列表里"
    });
  });
  return { blockers, warnings, blockerCount: blockers.length, warningCount: warnings.length };
}

function save() {
  if (!guardEdit()) return;
  emit("save", currentBody());
}

function exportMappings() {
  const name = (props.meta && props.meta.name) || (props.document && props.document.mapping_name) || "data-mapping";
  const blob = new Blob([JSON.stringify(currentBody(), null, 2)], { type: "application/json;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name + ".json";
  a.click();
  URL.revokeObjectURL(a.href);
  notice.value = "已导出 " + name + ".json";
}

function resetLocalState() {
  newPlans.value = {};
  skippedTargets.value = [];
  resolvedIssues.value = [];
  issueDecisions.value = {};
  reviewedGroups.value = [];
  try {
    const prefixes = [
      "rwa-fm-issue-state:" + storageScope.value + ":",
      "rwa-map-chat-cache:" + storageScope.value + ":",
      "rwa-map-chat-session:" + storageScope.value + ":"
    ];
    Object.keys(localStorage).forEach((key) => {
      if (prefixes.some((prefix) => key.startsWith(prefix))) localStorage.removeItem(key);
    });
  } catch (err) { /* 本地缓存清不掉不影响服务端重置 */ }
  savePlans();
  saveSkipped();
  saveResolved();
  saveIssueDecisions();
  saveReviewed();
  expandedRows.value = [];
  selectedSources.value = [];
  selectedTargets.value = [];
  selectedMappings.value = [];
  activeTarget.value = "";
  analysisAt.value = "";
  modelFindings.value = [];
  issueBasis.value = null;
  newSources.value = {};
  bindingTarget.value = "";
  configOpen.value = false;
  editingStepId.value = "";
  mappingStatus.value = "all";
  mappingLimit.value = 20;
  notice.value = "已清空本地补全进度和检查记录。";
}

async function resetMappings() {
  if (!guardEdit()) return;
  const yes = await askConfirm("恢复为打开页面时的映射关系？当前未保存的修改会丢失。", {
    title: "放弃未保存修改",
    confirmText: "放弃",
    danger: true
  });
  if (!yes) return;
  links.value = clone(initialLinks.value);
  selectedSources.value = [];
  selectedTargets.value = [];
  selectedMappings.value = [];
  selectedId.value = "";
  editCreatedLinkId = "";
  configOpen.value = false;
  clearEditSnapshot();
  notice.value = "已恢复到打开页面时的映射";
}

function clearSelections() {
  selectedSources.value = [];
  selectedTargets.value = [];
  selectedMappings.value = [];
}

watch(
  () => [props.document, props.docs],
  () => {
    loadLinks();
    nextTick(fit);
  },
  { deep: false }
);

watch([searchSource, groupSource, statusSource], () => {
  sourceAnchor = -1;
  if (searchSource.value.trim()) expandGroups("source", true);
});
watch([searchTarget, groupTarget, statusTarget], () => {
  targetAnchor = -1;
  if (searchTarget.value.trim()) expandGroups("target", true);
});
watch(
  [mappingSearch, mappingStatus, mappingStage, groupTarget, mappingTypeFilter, strategyFilter, ruleOnly, statusTarget],
  resetMappingPage
);
watch(mappingPageCount, (count) => {
  if (mappingPage.value > count) mappingPage.value = count;
});
watch(
  () => groupSummaries.value.map((group) => group.code).join("|"),
  () => {
    if (groupTarget.value && !groupSummaryMap.value[groupTarget.value]) groupTarget.value = "";
  }
);
watch(() => [selectedSources.value.join("\n"), selectedTargets.value.join("\n")], () => {
  mappingLimit.value = 20;
  resetMappingPage();
});

watch(
  () => [selectedSources.value.join("\n"), selectedTargets.value.join("\n")],
  () => {
    nextTick(() => {
      if (selectedSources.value.length || selectedTargets.value.length) fitVisible();
      else fit();
    });
  }
);

function beforeUnload(event) {
  if (!dirty.value) return;
  event.preventDefault();
  event.returnValue = "";
}

onMounted(async () => {
  window.addEventListener("keydown", onKey);
  window.addEventListener("beforeunload", beforeUnload);
  window.addEventListener("resize", onWindowResizeForSides);
  document.addEventListener("click", closeTargetSelectOnOutside);
  loadOffsets();
  await loadDocs();
  loadLinks();
  await nextTick();
  fit();
  applyRouteSource();
  applyRouteTarget();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKey);
  window.removeEventListener("beforeunload", beforeUnload);
  window.removeEventListener("resize", onWindowResizeForSides);
  document.removeEventListener("click", closeTargetSelectOnOutside);
  stopSideResize();
});

defineExpose({
  markSaved: markSaved,
  isDirty: function () { return dirty.value; },
  exportMappings: function () { exportMappings(); },
  exportReviewCsv: function () { exportReviewCsv(); },
  focusTarget: function (name) { applyRouteTargetByName(name); },
  applyMappingsProposal: function (list) { applyMappingsProposal(list); },
  applyMappingOperations: function (list) { return applyMappingOperations(list); },
  applyMappingFilter: function (filter) { applyMappingFilter(filter); },
  draftMappings: function () { return draftMappings(); },
  saveMappings: function () { save(); },
  isReady: function () { return ready.value; },
  currentBody: function () { return currentBody(); },
  openAssistantPane: function () { openAssistantPane(); },
  openLibraryPane: function () { openLibraryPane(); },
  mapNewFieldToTarget: function (target, field) { mapNewFieldToTarget(target, field); },
  validateForSave: function () { return validateForSave(); },
  reloadRuleDocs: function () { return loadDocs(); },
  resetLocalState: function () { resetLocalState(); }
});

function draftMappings() {
  return links.value
    .filter((link) => link.target)
    .map((link) => ({
      targetField: link.target,
      sourceField: (link.sources && link.sources[0]) || link.source || "",
      mappingType: link.mappingType || "direct",
      defaultValue: link.defaultValue || ""
    }));
}

function applyMappingFilter(filter) {
  const body = filter || {};
  if (body.status) mappingStatus.value = body.status;
  if (body.keyword !== undefined) mappingSearch.value = body.keyword;
  if (body.mappingType !== undefined) mappingTypeFilter.value = body.mappingType;
  mappingLimit.value = 20;
}

function applyMappingOperations(list) {
  if (!guardEdit()) return 0;
  const operations = Array.isArray(list) ? list : [];
  let changed = 0;
  operations.forEach((item) => {
    if (!item) return;
    if (item.op === "set_mapping" && item.mapping) {
      applyMappingsProposal([item.mapping]);
      changed += 1;
    } else if (item.op === "remove_mapping" && item.targetField) {
      const before = links.value.length;
      links.value = links.value.filter((link) => link.target !== item.targetField);
      if (links.value.length !== before) changed += 1;
    }
  });
  return changed;
}

function applyMappingsProposal(list) {
  if (!guardEdit()) return;
  const items = Array.isArray(list) ? list : [];
  items.forEach((item) => {
    if (!item) return;
    const target = String(item.targetField || item.target_field || "");
    if (!target) return;
    const source = String(item.sourceField || item.source_field || "");
    const mappingType = String(item.mappingType || item.mapping_type || "direct");
    const defaultValue = String(item.defaultValue ?? item.default_value ?? "");
    const existing = links.value.find((link) => link.target === target);
    if (existing) {
      existing.mappingType = mappingType;
      existing.defaultValue = defaultValue;
      if (source) {
        existing.source = source;
        existing.sources = [source];
      } else if (mappingType === "constant") {
        existing.source = "";
        existing.sources = [];
        existing.steps = [];
      }
      return;
    }
    links.value.push({
      id: newLinkId(),
      source: source,
      sources: source ? [source] : [],
      target: target,
      mappingType: mappingType,
      defaultValue: defaultValue,
      steps: [],
      enabled: true,
      original: null
    });
  });
  notice.value = "已应用 " + items.length + " 条映射建议，尚未保存";
}

function applyRouteTargetByName(name) {
  const value = String(name || "");
  if (!value) return;
  mappingStatus.value = "all";
  mappingLimit.value = 20;
  if (!rowExpanded(value)) expandedRows.value = expandedRows.value.concat(value);
  const link = targetLinks(value)[0];
  if (link) editLink(link);
  scrollToTarget(value);
}

function onKey(event) {
  const target = event.target;
  const tag = target && target.tagName ? String(target.tagName).toLowerCase() : "";
  const typing = tag === "input" || tag === "textarea" || tag === "select" || (target && target.isContentEditable);
  const modifier = event.ctrlKey || event.metaKey;
  if (modifier && !typing && event.key.toLowerCase() === "z") {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if (modifier && !typing && event.key.toLowerCase() === "y") {
    event.preventDefault();
    redo();
    return;
  }
  if (typing) return;
  if (event.key !== "Delete" && event.key !== "Backspace") return;
  if (selectedLink.value && !configOpen.value) deleteLink();
}
</script>

<template>
  <RuleConfigShell class="fm-shell">
    <div class="fm-topbar">
      <button type="button" class="fm-back" title="返回产品配置" @click="emit('back')">←</button>
      <span class="fm-workspace-title" :title="workspaceTitle">{{ workspaceTitle }}</span>
      <span class="fm-head-divider"></span>
      <MappingScopeTabs
        :classes="scopeClasses"
        :labels="scopeClassLabels"
        :active="activeScope"
        :states="scopeClassState"
        @update:active="activeScope = $event"
      />
      <span class="spacer"></span>
      <StatusChip v-if="readOnly" tone="muted" label="只读" />
      <button type="button" class="btn sm primary fm-save" :disabled="saving || readOnly" @click="emit('save-all')">
        {{ saving ? "保存中" : "校验并保存" }}
      </button>
    </div>

    <div class="fm-toolbar">
      <span class="fm-view-toggle">
        <button type="button" :class="{ active: viewMode === 'list' }" @click="setViewMode('list')">配置列表</button>
        <button type="button" :class="{ active: viewMode === 'canvas' }" @click="setViewMode('canvas')">关系画布</button>
      </span>
      <div class="fm-completion">
        <span class="fm-completion-label">覆盖</span>
        <span class="fm-progress"><i :style="{ width: completion.rate + '%' }"></i></span>
        <b>{{ completion.rate }}%</b>
        <span class="dim">({{ completion.mapped }}/{{ completion.total }})</span>
      </div>
      <button type="button" class="fm-metric warn" :title="warningSummaryText || '保存前检查警告'" @click="openCheck">
        待完善 <b>{{ validationWarnings.length }}</b>
      </button>
      <span class="spacer"></span>
      <span v-if="dirty" class="fm-dirty" title="查看未保存变更" @click="showDiff = true">
        未保存 {{ changeSummary.added.length + changeSummary.changed.length + changeSummary.removed.length }}
      </span>
      <span v-else-if="savedAt" class="fm-saved">已保存 {{ savedAt }}</span>
      <button type="button" class="btn sm fm-icon-btn" title="撤销 Ctrl+Z" :disabled="!canUndo || readOnly" @click="undo">↶</button>
      <button type="button" class="btn sm fm-icon-btn" title="重做 Ctrl+Shift+Z" :disabled="!canRedo || readOnly" @click="redo">↷</button>
      <button type="button" class="btn sm" @click="emit('edit-scope')">调整范围</button>
      <button
        type="button"
        class="btn sm danger fm-reset-product"
        :disabled="readOnly || saving"
        title="删除本产品标准字段并清空所有监管字段关联"
        @click="emit('reset-product')"
      >重置</button>
      <button type="button" class="btn sm fm-summary-chip" title="查看监管目标分组汇总" @click="groupSummaryOpen = true">
        汇总 {{ groupSummaries.length }} 组
      </button>
      <button type="button" class="btn sm fm-pane-btn" :class="{ active: rightMode === 'library' && !sourceCollapsed }" @click="openLibraryPane()">
        产品字段库 <b>{{ sourceFields.length }}</b>
      </button>
      <button type="button" class="btn sm fm-pane-btn fm-pane-assistant" :class="{ active: rightMode === 'assistant' && !sourceCollapsed }" @click="openAssistantPane()">
        ✦ 智能助手 <b>{{ assistantCount }}</b>
      </button>
      <button type="button" class="btn sm" @click="emit('export-fields')">导出字段</button>
      <details class="fm-more">
        <summary class="btn sm fm-icon-btn" title="更多操作">⋯</summary>
        <div class="fm-more-menu">
          <button type="button" class="btn sm" @click="openCheck">配置检查<span v-if="issueCounts.error" class="fm-badge">{{ issueCounts.error }}</span></button>
          <button type="button" class="btn sm" :disabled="readOnly" @click="emit('create-source')">新建标准字段</button>
          <button type="button" class="btn sm" @click="emit('open-assistant')">打开分组生成向导</button>
          <button type="button" class="btn sm" @click="emit('open-field-library')">标准字段库</button>
          <button type="button" class="btn sm" @click="emit('open-standards')">数据标准</button>
          <button type="button" class="btn sm" :disabled="readOnly" @click="openImport">导入映射</button>
          <button type="button" class="btn sm" @click="exportReviewCsv">导出审阅表</button>
          <button type="button" class="btn sm" @click="exportMappings">导出 JSON</button>
          <button type="button" class="btn sm" :disabled="readOnly" @click="resetMappings">放弃未保存修改</button>
        </div>
      </details>
    </div>

    <p v-if="activeScopeState === 'loading'" class="fm-scope-loading"><span class="spin"></span>正在读取该暴露范围的字段集合，读取完成前左栏暂不显示字段…</p>
    <p v-else-if="activeScopeState === 'error'" class="notice warn fm-scope-error">
      该暴露范围的字段集合读取失败，左栏暂不显示字段，避免把其它暴露类型的字段误当成本类型范围。
      <button type="button" class="btn sm" @click="emit('reload-scope')">重试</button>
    </p>

    <p v-if="readOnly" class="notice warn">当前监管版本已发布，字段映射只读。要修改请先到监管规则维护工作台撤回发布。</p>
    <p v-if="conflictNotice" class="notice danger">{{ conflictNotice }}</p>

    <p v-if="error" class="notice danger">{{ error }}</p>
    <p v-if="notice" class="notice ok">{{ notice }}</p>
    <div v-if="loading" class="loading"><span class="spin"></span>正在读取目标字段</div>

    <template v-else>
      <div
        class="fm-layout"
        :class="{ 'left-collapsed': targetCollapsed, 'right-collapsed': sourceCollapsed }"
        :style="{ '--fm-left-width': leftWidth + 'px', '--fm-right-width': rightWidth + 'px' }"
      >
        <aside class="fm-side target" :class="{ collapsed: targetCollapsed }">
          <div class="fm-side-head">
            <strong title="按监管目标字段分组展示；分组状态根据必填、冲突和处理进度计算">监管目标清单</strong>
            <span class="dim">{{ groupSummaries.length }} 组</span>
            <button type="button" class="fm-side-icon" title="展开全部字段分组" @click="expandGroups('target', true)">▾</button>
            <button type="button" class="fm-side-icon" title="收起全部字段分组" @click="expandGroups('target', false)">▸</button>
            <button type="button" class="fm-side-toggle" :title="targetCollapsed ? '展开监管目标清单' : '收起监管目标清单'" :aria-expanded="!targetCollapsed" @click="toggleSide('target')">{{ targetCollapsed ? "»" : "«" }}</button>
          </div>
          <input v-model="searchTarget" class="fm-search" type="search" placeholder="搜索监管分组或目标字段" />
          <button type="button" class="fm-all-targets" :class="{ active: !groupTarget }" @click="clearTargetGroup">
            <span>▦ 全部监管目标字段</span>
            <b>{{ scopedRowCount }}</b>
          </button>
          <div class="fm-side-tools">
            <button type="button" class="btn xs" @click="targetFilterOpen = !targetFilterOpen">筛选<span v-if="targetFilterCount"> · {{ targetFilterCount }}</span></button>
            <span class="spacer"></span>
            <span class="fm-side-count">已选 <b>{{ selectedTargets.length }}</b><template v-if="selectedTargetGroupCount"> · {{ selectedTargetGroupCount }} 组</template></span>
            <div class="fm-target-select">
              <button type="button" class="btn xs" :aria-expanded="targetSelectOpen" @click.stop="targetSelectOpen = !targetSelectOpen">全选 ▾</button>
              <div v-if="targetSelectOpen" class="fm-select-menu" @click.stop>
                <button
                  v-for="option in targetSelectOptions"
                  :key="option.key"
                  type="button"
                  class="fm-select-item"
                  :disabled="option.disabled"
                  @click="selectTargetsByMode(option.key)"
                >
                  <span>{{ option.label }}</span>
                  <b>{{ option.count }}</b>
                </button>
              </div>
            </div>
            <button type="button" class="btn xs" @click="clearTargets">清空</button>
          </div>
          <div v-show="targetFilterOpen" class="fm-filters">
            <select v-model="groupTarget">
              <option value="">全部字段大类</option>
              <option v-for="group in targetGroupOptions" :key="group.code" :value="group.code">{{ group.label }}</option>
            </select>
            <select v-model="statusTarget">
              <option value="all">全部状态</option>
              <option value="mapped">已映射</option>
              <option value="unmapped">未映射</option>
              <option value="required">必填</option>
              <option value="required-unmapped">必填未映射</option>
            </select>
            <button type="button" class="btn xs" @click="clearTargetFilters">清空筛选</button>
          </div>
          <div class="fm-side-list">
            <div v-for="group in leftGroups" :key="group.key" class="fm-group">
              <div
                class="fm-group-head"
                :class="{ active: groupTarget === group.code }"
                role="button"
                tabindex="0"
                @click="toggleTargetGroupPanel(group)"
                @keydown.enter.prevent="toggleTargetGroupPanel(group)"
                @keydown.space.prevent="toggleTargetGroupPanel(group)"
              >
                <span class="fm-group-arrow" :class="{ open: groupOpen('target', group.key) }" aria-hidden="true"></span>
                <span v-if="groupSummaryMap[group.code]" class="fm-group-idx">{{ groupIndexLabel(groupSummaryMap[group.code].index) }}</span>
                <span class="fm-group-name" :title="group.label">{{ group.label }}</span>
                <span class="fm-group-spacer"></span>
              </div>
              <div v-show="groupOpen('target', group.key)">
                <div
                  v-for="field in group.fields"
                  :key="field.name"
                  class="fm-field-row"
                  :class="{ active: selectedTargets.includes(field.name) || highlight === 't_' + field.name, calc: field.systemCalc, external: field.externalInput }"
                  role="button"
                  tabindex="0"
                  :title="field.name + ' · ' + field.label + ' · ' + field.type + (field.ruleOutput ? ' · 规则输出' : field.systemCalc ? ' · 系统计算' : field.externalInput ? ' · 外部输入' : '')"
                  @click="pickTargetRow(field, indexOfTarget(field.name), $event)"
                  @dblclick="openTarget(field)"
                >
                  <input
                    v-if="!field.systemCalc && !field.externalInput"
                    type="checkbox"
                    class="fm-check"
                    :checked="selectedTargets.includes(field.name)"
                    @click.stop
                    @change="toggleTarget(field.name)"
                  />
                  <span v-else class="fm-check-calc" aria-hidden="true"></span>
                  <span class="fm-field-main">
                    <span class="fm-field-name">{{ field.label }}</span>
                    <span class="fm-field-meta">
                      <span class="fm-field-code">{{ fieldEnglishName(field) }}</span>
                      <span v-if="field.required" class="fm-field-required-inline">· 必填</span>
                    </span>
                    <span
                      v-if="field.standardCode"
                      class="fm-standard-line"
                      :title="'数据标准：' + field.standardCode"
                      @click.stop="showStandard(field.standardCode)"
                    >{{ field.standardCode }} · {{ standardValueType(field) }}</span>
                    <span v-else class="fm-standard-line unbound">未绑定数据标准</span>
                  </span>
                  <span
                    class="fm-field-state"
                    :class="targetFieldState(field).tone"
                    :title="targetFieldState(field).title"
                  >{{ targetFieldState(field).label }}</span>
                </div>
              </div>
            </div>
            <p v-if="!leftGroups.length" class="dim" style="padding: 8px">
              {{ activeScopeState === "loading"
                ? "正在读取该暴露类型的字段集合…"
                : activeScopeState === "error"
                  ? "该暴露类型字段集合读取失败，请点上方「重试」。"
                  : statusTarget === "unmapped" && visibleScopeTargets.length
                    ? "目标字段都已有映射，切换「全部状态」查看。"
                    : "没有符合条件的目标字段。" }}
            </p>
          </div>
          <div class="fm-left-foot">
            <button type="button" class="btn sm primary" :disabled="readOnly" @click="smartComplete">✦ 智能补全待处理字段建议</button>
          </div>
          <div
            v-if="!targetCollapsed"
            class="fm-side-resize left"
            title="拖动调整左栏宽度，双击恢复默认"
            @pointerdown="startSideResize('target', $event)"
            @dblclick="resetSideWidth('target')"
          ></div>
        </aside>

        <section
          v-if="viewMode === 'canvas'"
          ref="canvas"
          class="fm-canvas"
          @pointerdown="onCanvasDown"
          @pointermove="onCanvasMove"
          @pointerup="onCanvasUp"
          @pointercancel="onCanvasUp"
          @wheel.prevent="onWheel"
        >
          <div class="fm-canvas-tools">
            <input v-model="canvasSearch" type="search" placeholder="搜索画布字段" />
            <span class="fm-legend"><i class="direct"></i>直接 <i class="conditional"></i>条件 <i class="composite"></i>组合 <i class="calculation"></i>计算 <i class="invalid"></i>有误</span>
            <span class="spacer"></span>
            <button type="button" class="btn sm" @click="fit">适配</button>
            <button type="button" class="btn sm" @click="fitVisible">居中选中</button>
            <button type="button" class="btn sm" @click="autoLayout">自动布局</button>
            <button type="button" class="btn sm" @click="resetLayout">重置布局</button>
            <button type="button" class="btn sm" @click="zoomBy(1 / 1.12)">−</button>
            <button type="button" class="btn sm" @click="zoomBy(1.12)">+</button>
          </div>
          <div class="fm-world" :style="worldStyle">
            <div class="fm-lane" style="left: 16px; top: 2px">源字段</div>
            <div class="fm-lane" style="left: 490px; top: 2px">目标字段</div>
            <svg class="fm-svg" :width="worldSize.w" :height="worldSize.h">
              <path
                v-for="line in lines"
                :key="line.id"
                :d="line.d"
                class="fm-line"
                :class="[line.type, line.status, { selected: line.selected, faded: hoverName && line.sourceName !== hoverName && line.targetName !== hoverName }]"
                @click.stop="selectLine(line)"
                @dblclick.stop="editLine(line.linkId)"
              >
                <title>{{ line.title }}</title>
              </path>
              <text
                v-for="line in lines.filter((item) => item.selected)"
                :key="'lbl_' + line.id"
                :x="line.lx"
                :y="line.ly"
                class="fm-line-label"
              >{{ line.label }}</text>
              <path v-if="tempLine" :d="tempLine.d" class="fm-line temp" />
            </svg>

            <div
              v-for="node in sourceNodes"
              :key="node.id"
              class="fm-node source"
              :class="{ mapped: mappedSourceCount.has(node.name), active: node.selected || highlight === node.id, selected: node.selected, match: canvasMatchNames && canvasMatchNames.has(node.name), faded: canvasMatchNames && !canvasMatchNames.has(node.name) }"
              :data-name="node.name"
              :title="node.name + ' · ' + node.label + ' · ' + node.type"
              :style="{ left: node.x + 'px', top: node.y + 'px', width: node.w + 'px', height: node.h + 'px' }"
              @mouseenter="hoverNodeId = node.id"
              @mouseleave="hoverNodeId = ''"
              @pointerdown.stop="startNodeDrag(node, $event)"
              @dblclick.stop="onNodeDoubleClick(node)"
            >
              <span class="fm-node-code mono">{{ node.name }}</span>
              <span class="fm-node-label">{{ node.label }}</span>
              <span class="fm-node-type">{{ node.type }}</span>
              <span class="fm-node-handle" title="拖动这里建立映射" @pointerdown.stop="startConnect(node, $event)"></span>
            </div>

            <div
              v-for="node in targetNodes"
              :key="node.id"
              class="fm-node target"
              :class="{ mapped: node.mapped, active: node.selected || highlight === node.id, selected: node.selected, required: node.required, match: canvasMatchNames && canvasMatchNames.has(node.name), faded: canvasMatchNames && !canvasMatchNames.has(node.name) }"
              :data-name="node.name"
              :title="node.name + ' · ' + node.label + ' · ' + node.type"
              :style="{ left: node.x + 'px', top: node.y + 'px', width: node.w + 'px', height: node.h + 'px' }"
              @mouseenter="hoverNodeId = node.id"
              @mouseleave="hoverNodeId = ''"
              @pointerdown.stop="startNodeDrag(node, $event)"
              @dblclick.stop="onNodeDoubleClick(node)"
            >
              <span class="fm-node-code mono">{{ node.name }}</span>
              <span class="fm-node-label">{{ node.label }}</span>
              <span v-if="node.required" class="fm-required">必填</span>
              <span v-if="node.mapped" class="fm-mapped" :title="targetNodeTitle(node)">{{ targetNodeTitle(node) }}</span>
              <span class="fm-node-handle"></span>
            </div>
          </div>
        </section>

        <section v-else ref="listPanel" class="fm-map-panel">
          <div v-if="activeGroupSummary" class="fm-group-context">
            <div class="fm-group-context-main">
              <span class="fm-group-context-index">{{ activeGroupSummary.index }}</span>
              <div>
                <div class="fm-group-context-title">
                  <b>{{ activeGroupSummary.label }}</b>
                  <span class="mono">{{ activeGroupSummary.code }}</span>
                  <button type="button" class="fm-group-clear" title="清除分组筛选，查看全部监管目标" @click="clearTargetGroup">×</button>
                </div>
                <div v-if="activeGroupSummary.description" class="fm-group-context-desc" :title="activeGroupSummary.description">{{ activeGroupSummary.description }}</div>
                <div class="fm-group-context-meta">
                  共 {{ activeGroupSummary.total }} 项 · 范围内 {{ activeGroupSummary.inScopeTotal }}
                  · 已配置 {{ activeGroupSummary.mapped }}
                  · 待处理 {{ activeGroupSummary.pending }}
                  <template v-if="activeGroupSummary.newCount"> · 待新建 {{ activeGroupSummary.newCount }}</template>
                  <template v-if="activeGroupSummary.requiredUnmapped"> · 必填未配 {{ activeGroupSummary.requiredUnmapped }}</template>
                  <template v-if="activeGroupSummary.invalid"> · 冲突 {{ activeGroupSummary.invalid }}</template>
                  <template v-if="activeGroupSummary.system"> · 系统计算 {{ activeGroupSummary.system }}</template>
                </div>
              </div>
            </div>
            <div class="fm-group-context-acts">
              <button type="button" class="btn sm" @click="goGroup(-1)">← 上一组</button>
              <span class="dim">{{ activeGroupSummary.index }} / {{ groupSummaries.length }}</span>
              <button type="button" class="btn sm" @click="goGroup(1)">下一组 →</button>
            </div>
          </div>
          <div class="fm-map-toolbar">
            <div class="fm-stage-row">
              <span class="fm-scope-summary">
                本范围 <b>{{ stageCountRows.length }}</b> 项
                <template v-if="mappingStage !== 'all'"> · 当前页签 <b>{{ linkedMappingRows.length }}</b> 项</template>
              </span>
              <div class="fm-seg">
                <button
                  v-for="tab in MAPPING_STAGE_TABS"
                  :key="tab.key"
                  type="button"
                  :class="{ active: mappingStage === tab.key }"
                  @click="setMappingStage(tab.key)"
                >
                  {{ tab.label }}<span class="cnt" :class="{ alert: (tab.key === 'repair' || tab.key === 'strategy') && stageCounts[tab.key] > 0 }">{{ stageCounts[tab.key] || 0 }}</span>
                </button>
              </div>
            </div>
            <div class="fm-filter-row">
              <input v-model="mappingSearch" class="fm-search" type="search" placeholder="搜索目标、标准字段或规则" />
              <select v-model="mappingTypeFilter">
                <option value="">全部映射方式</option>
                <option v-for="type in MAPPING_TYPES" :key="type.key" :value="type.key">{{ type.label }}</option>
              </select>
              <select v-model="strategyFilter">
                <option value="">全部处理策略</option>
                <option value="reuse">复用标准字段</option>
                <option value="new">新建标准字段</option>
                <option value="constant">默认值 / 常量</option>
                <option value="system">系统计算</option>
                <option value="skip">跳过（本产品不处理）</option>
              </select>
              <span v-if="strategyFilter || ruleOnly || mappingStatus !== 'all' || mappingStage !== 'all'" class="fm-focus-chip">
                {{ [mappingStage !== 'all' ? mappingStageLabel : '', strategyFilterLabel, ruleOnly ? '只看规则字段' : '', mappingStatus !== 'all' ? mappingStatusLabel : ''].filter(Boolean).join(" · ") }}
                <button type="button" @click="setMappingStage('all'); setMappingStatus('all'); strategyFilter = ''; ruleOnly = false">×</button>
              </span>
            </div>
          </div>

          <div v-if="selectionActive || selectedMappings.length" class="fm-batchbar fixed">
            <span class="fm-batch-summary">已选 <b>{{ selectedSources.length }}</b> / <b>{{ selectedTargets.length }}</b> / <b>{{ selectedMappings.length }}</b></span>
            <span v-if="selectionActive && !selectedSources.length && !selectedTargets.length && !selectedMappings.length" class="fm-linkhint">左右选中字段联动</span>
            <span class="spacer"></span>
            <template v-if="selectionActive || selectedMappings.length">
              <button type="button" class="btn sm" :disabled="readOnly || !selectedSources.length || selectedSources.length !== selectedTargets.length" @click="batchDirectMap">批量建立</button>
              <select v-model="batchType" class="fm-batch-type">
                <option v-for="type in MAPPING_TYPES" :key="type.key" :value="type.key">{{ type.label }}</option>
              </select>
              <button type="button" class="btn sm" :disabled="readOnly || !selectedMappings.length" @click="batchSetType">批量改方式</button>
              <button type="button" class="btn sm danger" :disabled="readOnly || !selectedMappings.length" @click="removeSelectedMappings">批量取消</button>
              <button type="button" class="btn sm" @click="clearSelections">清除选择</button>
            </template>
            <span v-else class="dim">在左右字段栏或表格勾选后可批量操作</span>
          </div>

          <div class="fm-table-scroll">
            <div class="fm-row head">
              <input
                type="checkbox"
                class="fm-check"
                :checked="allVisibleRowsSelected"
                title="全选本页"
                aria-label="全选本页"
                @change="toggleAllVisibleRows"
              />
              <span>监管目标字段 <em class="fm-head-note">共 {{ linkedMappingRows.length }} 项</em><em v-if="mappingStage !== 'all' || mappingStatus !== 'all'" class="fm-head-filter">· {{ [mappingStage !== 'all' ? mappingStageLabel : '', mappingStatus !== 'all' ? mappingStatusLabel : ''].filter(Boolean).join(" · ") }}</em></span>
              <span>处理策略</span>
              <span>对应产品标准字段 / 智能建议</span>
              <span>状态</span>
              <span>操作</span>
            </div>
            <template v-for="row in visibleMappingRows" :key="row.field.name">
              <div
                class="fm-row"
                :data-target="row.field.name"
                :class="[
                  row.link ? row.status : row.system ? 'system' : row.skipped ? 'skipped' : row.plan ? 'planned' : 'pending',
                  { opened: rowExpanded(row.field.name), binding: bindingTarget === row.field.name, drop: dragTarget === row.field.name }
                ]"
                @click="selectRow(row)"
                @dblclick.stop="handleRowSourceClick(row)"
                @dragover.prevent.stop="onTargetDragOver(row, $event)"
                @dragleave="onTargetDragLeave(row)"
                @drop.prevent.stop="onTargetDrop(row, $event)"
              >
                <span v-if="row.system" class="fm-check-calc" title="系统计算字段，不需要产品字段映射">ƒ</span>
                <input
                  v-else
                  type="checkbox"
                  class="fm-check"
                  :checked="row.link ? selectedMappings.includes(row.link.id) : selectedTargets.includes(row.field.name)"
                  @click.stop
                  @change="row.link ? toggleMappingSelection(row.link.id) : toggleTarget(row.field.name)"
                />
                <div class="tcell">
                  <span class="n">{{ row.field.name }}</span>
                  <span class="l">
                    <span class="lt">{{ row.field.label }}</span>
                    <span v-if="row.field.required" class="fm-inline-req">必填</span>
                    <span v-if="row.isRuleField" class="fm-inline-rule">规则</span>
                  </span>
                  <span class="fm-row-type">{{ row.field.type }}<template v-if="row.field.doc"> · {{ row.field.doc }}</template></span>
                  <span
                    v-if="row.field.standardCode"
                    class="fm-standard-line"
                    :title="'数据标准：' + row.field.standardCode"
                    @click.stop="showStandard(row.field.standardCode)"
                  >{{ row.field.standardCode }} · {{ standardValueType(row.field) }}</span>
                  <span v-else class="fm-standard-line unbound">未绑定数据标准</span>
                  <div v-if="row.issueText" class="fm-row-error" :title="row.issueText">⚠ {{ row.issueText }}</div>
                </div>
                <div class="pcell">
                  <span v-if="row.system" class="fm-strategy-static">系统计算</span>
                  <template v-else>
                    <select
                      class="fm-strategy"
                      :value="rowStrategy(row)"
                      :disabled="readOnly"
                      @click.stop
                      @change="chooseStrategy(row, $event.target.value)"
                    >
                      <option value="">待选择策略</option>
                      <option value="reuse">复用标准字段</option>
                      <option value="new">新建标准字段</option>
                      <option value="constant">默认值 / 常量</option>
                      <option value="system" disabled>系统计算</option>
                      <option value="skip">跳过（本产品不处理）</option>
                    </select>
                    <span class="fm-strategy-sub" :title="rowStrategyHint(row)">{{ rowStrategyHint(row) }}</span>
                  </template>
                </div>
                <div class="scell-wrap">
                  <button
                    type="button"
                    class="scell fm-scell"
                    :class="{ binding: bindingTarget === row.field.name }"
                    :title="row.link ? '编辑映射' : row.plan ? '编辑待新建字段' : row.skipped ? '已跳过' : '点击后在右侧标准字段里选择源字段'"
                    @click.stop="bindingTarget === row.field.name ? cancelBind() : handleRowSourceClick(row)"
                  >
                    <template v-if="row.link && row.link.mappingType === 'constant'">
                      <span class="n">默认值：{{ row.link.defaultValue || "（未填）" }}</span>
                      <span class="l">固定常量值 <span class="fm-scell-edit">更换</span></span>
                    </template>
                    <template v-else-if="row.sources.length">
                      <span class="n">{{ row.sources.map((source) => source.name).join(" + ") }}<span v-if="row.link" class="fm-scell-edit">更换</span></span>
                      <span v-if="row.sourceLabelText" class="l">{{ row.sourceLabelText }}</span>
                      <span v-if="row.standardCompat.label" class="fm-standard-compat" :class="row.standardCompat.tone">{{ row.standardCompat.label }}</span>
                      <span v-if="row.legacyMapping" class="fm-scell-tag">历史映射 · 不参与计算</span>
                    </template>
                    <template v-else-if="row.plan && row.plan.strategy === 'new'">
                      <span class="n">{{ row.plan.code }}<span class="fm-scell-tag">待新建</span></span>
                      <span class="l">{{ row.field.label }} · 创建后自动绑定</span>
                    </template>
                    <template v-else-if="row.skipped">
                      <span class="n dim">不纳入本次映射</span>
                      <span class="l">本地跳过，可随时恢复</span>
                    </template>
                    <template v-else-if="row.suggestion">
                      <span class="n">{{ row.suggestion.field.name }}<span class="fm-scell-tag">建议复用</span></span>
                      <span class="l">{{ row.suggestion.field.label }} · 匹配度 {{ row.suggestion.score }}%</span>
                    </template>
                    <template v-else>—</template>
                  </button>
                  <div v-if="!row.link && row.suggestion && !row.skipped" class="fm-suggest-line">
                    <span>建议 {{ suggestionCompatible(row, row.suggestion.field) ? "直接建立" : "类型不同，需转换" }}</span>
                    <button
                      type="button"
                      class="btn xs"
                      :disabled="readOnly"
                      @click.stop="adoptSuggestion(row)"
                    >采纳</button>
                  </div>
                </div>
                <div class="stcell">
                  <i class="dot" :class="row.link ? row.status : row.system ? 'system' : row.skipped ? 'skipped' : row.plan ? 'planned' : 'pending'"></i>
                  {{ row.statusLabel }}
                  <span v-if="row.stepCount" class="dim">· {{ row.stepCount }} 步</span>
                  <span v-else-if="row.suggestion && !row.link" class="fm-stcell-note">匹配度 {{ row.suggestion.score }}%</span>
                </div>
                <button
                  type="button"
                  class="btn xs exp"
                  :title="row.link ? '编辑映射' : row.plan ? '编辑或新建标准字段' : row.skipped ? '恢复该字段' : '选择右侧字段建立映射'"
                  :disabled="row.system"
                  @click.stop="doRowAction(row)"
                >{{ rowActionLabel(row) }}</button>
              </div>
              <div v-if="rowExpanded(row.field.name)" class="fm-row-detail">
                <div class="fm-usage-block">
                  <div class="fm-usage-head">
                    <h6>监管规则用途</h6>
                    <span class="dim">该字段被哪些分类规则和权重规则引用</span>
                  </div>
                  <div v-if="!scopeActive" class="fm-usage-empty">尚未选择适用风险暴露类型；选择范围后会按类型展示规则用途。</div>
                  <template v-else>
                  <div v-for="section in usageSections(row.field)" :key="section.kind" class="fm-usage-group">
                    <div class="fm-usage-group-head">
                      <b>{{ section.label }}</b>
                      <span class="dim">{{ section.items.length }} 条</span>
                    </div>
                    <template v-if="section.items.length">
                      <div v-for="(usage, usageIndex) in section.head" :key="section.kind + '_h_' + usageIndex" class="fm-usage-rule">
                        <div class="fm-usage-rule-head">
                          <b>{{ usage.ruleLabel || usage.ruleId || "未命名规则" }}</b>
                          <span v-for="role in usage.roles" :key="role" class="fm-usage-role">{{ usageRoleLabel(role) }}</span>
                        </div>
                        <div v-if="usage.path" class="fm-usage-path">{{ usage.path }}</div>
                        <div v-if="usage.classes && usage.classes.length" class="fm-usage-path">适用暴露类型：{{ usage.classes.map(scopeClassLabel).join("、") }}</div>
                        <div v-if="usage.whenText" class="fm-usage-when">条件：{{ usage.whenText }}</div>
                        <div v-if="usage.article" class="fm-usage-article">依据：{{ usage.article }}</div>
                        <div v-if="usage.note" class="fm-usage-note">{{ usage.note }}</div>
                      </div>
                      <details v-if="section.rest.length" class="fm-usage-more">
                        <summary>查看全部 {{ section.items.length }} 条</summary>
                        <div v-for="(usage, usageIndex) in section.rest" :key="section.kind + '_r_' + usageIndex" class="fm-usage-rule">
                          <div class="fm-usage-rule-head">
                            <b>{{ usage.ruleLabel || usage.ruleId || "未命名规则" }}</b>
                            <span v-for="role in usage.roles" :key="role" class="fm-usage-role">{{ usageRoleLabel(role) }}</span>
                          </div>
                          <div v-if="usage.path" class="fm-usage-path">{{ usage.path }}</div>
                        <div v-if="usage.classes && usage.classes.length" class="fm-usage-path">适用暴露类型：{{ usage.classes.map(scopeClassLabel).join("、") }}</div>
                          <div v-if="usage.whenText" class="fm-usage-when">条件：{{ usage.whenText }}</div>
                          <div v-if="usage.article" class="fm-usage-article">依据：{{ usage.article }}</div>
                          <div v-if="usage.note" class="fm-usage-note">{{ usage.note }}</div>
                        </div>
                      </details>
                    </template>
                    <p v-else class="fm-usage-empty">
                      {{ section.kind === "classification" ? "当前分类规则未直接引用该字段。" : "当前权重规则未直接引用该字段。" }}
                    </p>
                  </div>
                  <p v-if="!(row.field.usedBy || []).length" class="fm-usage-empty">
                    该字段可能是系统计算字段的派生输入；展开对应的系统计算字段可以查看具体依赖。
                  </p>
                  </template>
                </div>

                <div class="fm-value-block">
                  <div class="fm-usage-head">
                    <h6>监管字段取值</h6>
                    <span class="dim">{{ row.field.doc && row.field.doc !== "未定义" ? row.field.doc + "规则字段" : "" }}</span>
                  </div>
                  <div class="fm-value-grid">
                    <div class="fm-fieldcard">
                      <span class="n">{{ row.field.type || "string" }}</span>
                      <div class="m">字段类型</div>
                    </div>
                    <div class="fm-fieldcard">
                      <span class="n">{{ row.field.required ? "必填" : "非必填" }}</span>
                      <div class="m">缺失策略：{{ missingPolicyLabel(row.field.missingPolicy) }}</div>
                    </div>
                    <div class="fm-fieldcard">
                      <span class="n">{{ row.field.groupLabel || row.field.group || "未分组" }}</span>
                      <div class="m">字段分组 · 单位 {{ row.field.unit || "—" }}</div>
                    </div>
                  </div>
                  <div v-if="(row.field.options || []).length" class="fm-value-line">
                    <b>可选值</b>
                    <span v-for="option in optionPreview(row.field)" :key="option.code" class="tag">{{ option.code }}={{ option.label }}</span>
                    <span v-if="row.field.options.length > optionPreview(row.field).length" class="dim">等 {{ row.field.options.length }} 项</span>
                  </div>
                  <div v-if="row.field.dictionaryCode" class="fm-value-line">
                    <b>码值字典</b>{{ dictionaryLabel(row.field.dictionaryCode) }}（{{ row.field.dictionaryCode }}）
                  </div>
                  <div v-if="row.field.meaning" class="fm-value-line">
                    <b>业务含义</b>{{ row.field.meaning }}
                  </div>
                  <div v-if="row.field.note" class="fm-value-line">
                    <b>备注</b>{{ row.field.note }}
                  </div>
                  <div v-if="derivationText(row.field.derivation)" class="fm-value-line">
                    <b>计算方式</b>{{ derivationText(row.field.derivation) }}
                  </div>
                  <p v-if="row.field.doc === '未定义'" class="fm-value-line dim">
                    <b>来源</b>该字段来自映射文档，当前规则集未直接定义它。
                  </p>
                </div>

                <div class="fm-standard-card">
                  <div class="fm-standard-col">
                    <h6>目标数据标准</h6>
                    <template v-if="standardOf(row.field)">
                      <span class="mono">{{ row.field.standardCode }}</span>
                      <div class="dim">{{ standardOf(row.field).label }} · {{ standardOf(row.field).value_type }} · {{ standardDomainText(standardOf(row.field)) }}</div>
                    </template>
                    <span v-else class="dim">未绑定数据标准</span>
                  </div>
                  <div v-if="row.sources.length" class="fm-standard-col">
                    <h6>源数据标准</h6>
                    <template v-if="standardOf(row.sources[0])">
                      <span class="mono">{{ row.sources[0].standardCode }}</span>
                      <div class="dim">{{ standardOf(row.sources[0]).label }} · {{ standardOf(row.sources[0]).value_type }} · {{ standardDomainText(standardOf(row.sources[0])) }}</div>
                    </template>
                    <span v-else class="dim">未绑定数据标准</span>
                  </div>
                  <div class="fm-standard-col">
                    <h6>标准兼容性</h6>
                    <span class="fm-standard-compat" :class="row.standardCompat.tone">{{ row.standardCompat.label || "—" }}</span>
                  </div>
                </div>

                <template v-if="!row.system">
                <template v-if="row.link">
                  <div class="fm-detail-grid">
                    <div>
                      <h6>源字段 / 默认值</h6>
                      <div v-if="row.link.mappingType === 'constant'" class="fm-fieldcard">
                        <span class="n">{{ row.link.defaultValue || "（未填默认值）" }}</span>
                        <div class="m">{{ row.sources.map((source) => source.name).join(" + ") }} · 常量赋值</div>
                      </div>
                      <template v-else>
                        <div v-for="source in row.sources" :key="source.name" class="fm-fieldcard">
                          <span class="n">{{ source.name }}</span>
                          <div class="m">{{ source.label }} · {{ source.type }}</div>
                        </div>
                      </template>
                    </div>
                    <div>
                      <h6>目标标准字段</h6>
                      <div class="fm-fieldcard">
                        <span class="n">{{ row.field.name }}</span>
                        <div class="m">
                          {{ row.field.label }} · {{ row.field.type }}
                          <span v-if="row.field.required"> · 必填</span>
                          <span v-if="row.isRuleField"> · 规则字段</span>
                        </div>
                      </div>
                    </div>
                    <div>
                      <h6>映射方式</h6>
                      <div class="fm-fieldcard">
                        <span class="n">{{ row.typeLabel }}</span>
                        <div class="m">{{ row.statusLabel }} · {{ row.stepCount }} 个处理步骤</div>
                      </div>
                      <div class="fm-detail-acts">
                        <button type="button" class="btn sm primary" @click.stop="editLink(row.link)">编辑映射</button>
                        <button type="button" class="btn sm danger" @click.stop="removeRowMapping(row)">取消映射</button>
                      </div>
                    </div>
                  </div>
                  <div v-if="(row.link.steps || []).length" class="fm-stepchips">
                    <span v-for="(step, index) in row.link.steps" :key="step.id" class="fm-stepchip">
                      <b>步骤 {{ index + 1 }} · {{ stepCategoryLabel(step.type) }}</b>
                      {{ step.name }} · {{ stepSummary(step) }}
                    </span>
                  </div>
                </template>
                <template v-else>
                  <div class="fm-pending-row">
                    <span>目标字段 {{ row.field.name }}<template v-if="row.field.label && row.field.label !== row.field.name">（{{ row.field.label }}）</template> 还没有映射。</span>
                    <template v-if="suggestions[row.field.name]">
                      <span class="fm-suggest">建议</span>
                      <button type="button" class="btn sm" @click.stop="applySuggestion(row.field.name)">
                        {{ suggestions[row.field.name].name }} · {{ suggestions[row.field.name].label }}
                      </button>
                    </template>
                    <FieldPicker
                      v-model="newSources[row.field.name]"
                      :fields="pickerSources"
                      :disabled="readOnly"
                      placeholder="搜索并选择源字段"
                    />
                    <button type="button" class="btn sm primary" :disabled="readOnly" @click.stop="createLinkFromList(row.field.name)">建立映射</button>
                  </div>
                </template>
                </template>
                <p v-else class="dim fm-system-note">系统计算字段由规则内部生成，不需要产品标准字段映射。</p>
              </div>
            </template>
            <p v-if="!linkedMappingRows.length" class="dim" style="padding: 16px">
              {{ selectionActive
                ? selectionEmptyText
                : (mappingStage !== "all" || mappingStatus !== "all")
                  ? "当前筛选「" + [mappingStage !== "all" ? mappingStageLabel : "", mappingStatus !== "all" ? mappingStatusLabel : ""].filter(Boolean).join(" · ") + "」下没有字段，切换到「全部」查看。"
                  : "没有符合条件的字段。" }}
            </p>
            <div v-if="mappingTotal" class="pr-pager">
              <span>共 {{ mappingTotal }} 项 · 第 {{ mappingPageSafe }} / {{ mappingPageCount }} 页</span>
              <span class="spacer"></span>
              <select :value="mappingPageSize" aria-label="每页条数" @change="setMappingPageSize($event.target.value)">
                <option v-for="size in MAPPING_PAGE_SIZES" :key="size" :value="size">{{ size }} 条/页</option>
              </select>
              <button type="button" class="btn sm" :disabled="mappingPageSafe <= 1" @click="setMappingPage(1)">首页</button>
              <button type="button" class="btn sm" :disabled="mappingPageSafe <= 1" @click="setMappingPage(mappingPageSafe - 1)">上一页</button>
              <button type="button" class="btn sm" :disabled="mappingPageSafe >= mappingPageCount" @click="setMappingPage(mappingPageSafe + 1)">下一页</button>
              <button type="button" class="btn sm" :disabled="mappingPageSafe >= mappingPageCount" @click="setMappingPage(mappingPageCount)">末页</button>
            </div>
          </div>
        </section>

        <aside class="fm-side source fm-companion" :class="{ collapsed: sourceCollapsed, 'binding-active': !!bindingTarget }">
          <div class="fm-side-head fm-companion-head">
            <div v-if="!sourceCollapsed" class="fm-companion-tabs">
              <button type="button" class="fm-tab-assistant" :class="{ active: rightMode === 'assistant' }" @click="setRightMode('assistant')">
                ✦ 智能助手 <b>{{ assistantCount }}</b>
              </button>
              <button type="button" class="fm-tab-library" :class="{ active: rightMode === 'library' }" @click="setRightMode('library')">
                ▤ 产品字段库 <b>{{ sourceFields.length }}</b>
              </button>
            </div>
            <strong v-else class="fm-companion-collapsed">{{ rightMode === "assistant" ? "智能助手" : "产品字段库" }}</strong>
            <button type="button" class="fm-side-toggle" :title="sourceCollapsed ? '展开右侧面板' : '收起右侧面板'" :aria-expanded="!sourceCollapsed" @click="toggleSide('source')">{{ sourceCollapsed ? "«" : "×" }}</button>
          </div>

          <template v-if="!sourceCollapsed && rightMode === 'library'">
            <div v-if="bindingTarget" class="fm-bind-banner">
              <span class="truncate">点击字段绑定至 <b class="mono">{{ bindingTarget }}</b></span>
              <span class="spacer"></span>
              <button type="button" @click="cancelBind">取消</button>
            </div>
            <input v-model="searchSource" class="fm-search" type="search" placeholder="搜索已有或新建的产品标准字段..." />
            <div class="fm-library-tabs">
              <button type="button" :class="{ active: statusSource === 'all' }" @click="statusSource = 'all'">全部 <b>{{ sourceStatusCounts.all }}</b></button>
              <button type="button" :class="{ active: statusSource === 'referenced' }" @click="statusSource = 'referenced'">已引用 <b>{{ sourceStatusCounts.referenced }}</b></button>
              <button type="button" :class="{ active: statusSource === 'unreferenced' }" @click="statusSource = 'unreferenced'">未引用 <b>{{ sourceStatusCounts.unreferenced }}</b></button>
              <span class="dim fm-library-hint">拖拽至左侧映射</span>
              <button type="button" class="fm-lib-tools-toggle" title="筛选与批量选择" @click="libraryToolsOpen = !libraryToolsOpen">⚙</button>
            </div>
            <div v-if="selectedSources.length" class="fm-lib-batchbar">
              <span>已选 <b>{{ selectedSources.length }}</b> 个字段</span>
              <button type="button" class="btn xs" @click="selectAllSources">全选当前筛选</button>
              <button type="button" class="btn xs" @click="clearSources">清空</button>
              <span class="spacer"></span>
              <button type="button" class="btn xs" :disabled="readOnly || saving" @click="openBatchEdit">批量编辑</button>
              <button type="button" class="btn xs danger" :disabled="readOnly || saving" @click="batchRemoveSources">批量删除</button>
            </div>
            <div v-show="libraryToolsOpen" class="fm-side-tools">
              <button type="button" class="btn xs" title="新增标准字段" @click="emit('create-source')">＋</button>
              <button type="button" class="btn xs" title="打开标准字段库管理" @click="emit('open-field-library')">库</button>
              <button type="button" class="btn xs" title="展开全部字段分组" @click="expandGroups('source', true)">▾</button>
              <button type="button" class="btn xs" title="收起全部字段分组" @click="expandGroups('source', false)">▸</button>
              <button type="button" class="btn xs" @click="sourceFilterOpen = !sourceFilterOpen">筛选<span v-if="sourceFilterCount"> · {{ sourceFilterCount }}</span></button>
              <span class="spacer"></span>
              <span class="fm-side-count">已选 <b>{{ selectedSources.length }}</b></span>
              <button type="button" class="btn xs" @click="selectAllSources">全选</button>
              <button type="button" class="btn xs" @click="clearSources">清空</button>
            </div>
            <div v-show="sourceFilterOpen" class="fm-filters">
              <select v-model="groupSource">
                <option value="">全部字段大类</option>
                <option v-for="group in sourceGroupOptions" :key="group.code" :value="group.code">{{ group.label }}</option>
              </select>
              <select v-model="standardSource">
                <option value="all">全部数据标准</option>
                <option value="same">同目标标准</option>
                <option value="compatible">可兼容</option>
                <option value="unbound">未绑定标准</option>
              </select>
              <button type="button" class="btn xs" @click="clearSourceFilters">清空筛选</button>
            </div>
            <div class="fm-side-list">
              <div v-if="activeTarget" class="fm-lib-hint">
                点击行尾图标可快速关联至 <b class="mono">{{ activeTarget }}</b>
              </div>
              <div v-for="group in sourceGroups" :key="group.key" class="fm-group fm-lib-group">
                <button type="button" class="fm-group-head fm-lib-group-head" @click="toggleGroup('source', group.key)">
                  <span class="fm-group-arrow" :class="{ open: groupOpen('source', group.key) }"></span>
                  <span class="fm-lib-group-name">{{ group.label }}</span>
                  <span class="spacer"></span>
                  <span v-if="group.selected" class="fm-group-sel">已选 {{ group.selected }}</span>
                  <span class="fm-lib-group-count">{{ group.fields.length }}</span>
                </button>
                <div v-show="groupOpen('source', group.key)">
                  <div
                    v-for="field in group.fields"
                    :key="field.name"
                    class="fm-field-row fm-lib-field"
                    :class="{ active: selectedSources.includes(field.name) || highlight === 's_' + field.name }"
                    role="button"
                    tabindex="0"
                    draggable="true"
                    @dragstart="onSourceDragStart(field, $event)"
                    @click="onSourceRowClick(field, indexOfSource(field.name), $event)"
                    @dblclick="openSource(field)"
                  >
                    <span class="fm-lib-drag" title="拖拽至左侧映射">⠿</span>
                    <input
                      type="checkbox"
                      class="fm-check"
                      :checked="selectedSources.includes(field.name)"
                      @click.stop
                      @change="toggleSource(field.name)"
                    />
                    <span class="fm-lib-main">
                      <span class="fm-lib-name" :title="field.label">{{ field.label }}</span>
                      <span class="fm-lib-meta">
                        <span class="fm-lib-code" :title="field.name">{{ field.name }}</span>
                        <span class="fm-lib-dot">·</span>
                        <span class="fm-lib-type">{{ field.type }}</span>
                      </span>
                      <span
                        v-if="field.standardCode"
                        class="fm-lib-standard"
                        :title="'数据标准：' + field.standardCode"
                        @click.stop="showStandard(field.standardCode)"
                      >{{ field.standardCode }}</span>
                      <span v-else class="fm-lib-standard unbound">未绑定标准</span>
                    </span>
                    <span class="fm-lib-usage">×{{ sourceLinkCount(field.name) }}</span>
                    <span class="fm-lib-actions">
                      <button v-if="activeTarget && !bindingTarget" type="button" class="fm-field-edit fm-field-apply" title="应用到当前字段" @click.stop="applyFieldToActive(field)">→</button>
                      <button type="button" class="fm-field-edit" title="字段详情" @click.stop="showFieldDetail(field)">ⓘ</button>
                      <button type="button" class="fm-field-edit" title="编辑标准字段" @click.stop="emit('edit-source', field)">✎</button>
                      <button type="button" class="fm-field-edit danger" :disabled="readOnly || saving" title="删除标准字段" @click.stop="removeOneSource(field)">✕</button>
                    </span>
                  </div>
                </div>
              </div>
              <p v-if="!sourceGroups.length" class="dim" style="padding: 8px">
                {{ statusSource === 'unreferenced' && sourceFields.length ? '当前所有产品字段都已被引用，切换「全部」查看。' : '没有符合条件的源字段。' }}
              </p>
            </div>
          </template>

          <div v-else-if="!sourceCollapsed" class="fm-assistant">
            <div v-if="activeTargetRow" class="fm-current-field">
              <div class="fm-current-head">
                <span>当前字段</span>
                <button type="button" @click="clearActiveTarget">清除</button>
              </div>
              <div class="fm-current-main">
                <b class="mono">{{ activeTargetRow.field.name }}</b>
                <span>{{ activeTargetRow.field.label }}</span>
              </div>
              <div class="fm-current-meta">
                <span class="fm-current-tag">{{ activeTargetRow.field.type }}</span>
                <span v-if="activeTargetRow.field.required" class="fm-current-req">必填</span>
                <i class="dot" :class="activeTargetRow.link ? activeTargetRow.status : activeTargetRow.system ? 'system' : activeTargetRow.skipped ? 'skipped' : activeTargetRow.plan ? 'planned' : 'pending'"></i>
                <span>{{ activeTargetRow.statusLabel }}</span>
                <span v-if="activeTargetRow.link && activeTargetRow.sources.length" class="dim">· {{ activeTargetRow.sources.map((item) => item.name).join(" + ") }}</span>
              </div>
              <p v-if="activeTargetRow.issueText" class="fm-current-issue">{{ activeTargetRow.issueText }}</p>
              <div class="fm-current-acts">
                <button type="button" @click="doRowAction(activeTargetRow)">{{ rowActionLabel(activeTargetRow) }}</button>
                <button v-if="activeTargetRow.sources.length" type="button" @click="showFieldDetail(activeTargetRow.sources[0])">查看标准字段</button>
                <button v-if="activeTargetRow.link" type="button" @click="editLink(activeTargetRow.link)">编辑映射</button>
              </div>
            </div>
            <MappingAssistantPanel
              ref="assistantPanelRef"
              :version="version"
              :family="family"
              :entry-index="entryIndex"
              :exposure-classes="scopeClasses"
              :scope-key="storageScope"
              :scope-label="assistantScopeLabel"
              :group-id="chatGroupId"
              :group-label="activeGroupSummary ? activeGroupSummary.label : ''"
              :field-count="activeGroupSummary ? activeGroupSummary.total : scopedRowCount"
              :focus-fields="chatFocusFields"
              :standard-fields="standardFields"
              :draft-mappings="chatDraftMappings"
              :data-standards="dataStandards"
              :read-only="readOnly"
              :rows="assistantResultRows"
              :issues="assistantIssueItems"
              :all-clear="assistantIssueItemsAll.length === 0"
              :issues-empty-text="activeTarget ? '当前字段没有待处理问题。' : '当前范围没有待处理问题。'"
              :counts="assistantTaskCounts"
              :quality="assistantTaskSummary.quality"
              :progress-summary="assistantTaskSummary.progress"
              :next-actions="assistantTaskSummary.nextActions"
              :decision-total="assistantDecisionTotal"
              :selected-count="assistantSelectedCount"
              :generated-at="analysisAt"
              :quick-actions="assistantQuickActions"
              :base-status-text="assistantBaseStatus.text"
              :base-status-tone="assistantBaseStatus.tone"
              :applied="assistantIssueItemsAll.length === 0"
              :saved="!dirty"
              @apply-proposal="applyChatProposal"
              @review="onAssistantReview"
              @action="handleAssistantAction"
            />
          </div>
          <div
            v-if="!sourceCollapsed"
            class="fm-side-resize right"
            title="拖动调整右栏宽度，双击恢复默认"
            @pointerdown="startSideResize('source', $event)"
            @dblclick="resetSideWidth('source')"
          ></div>
        </aside>
      </div>
    </template>

    <Drawer :open="groupSummaryOpen" title="映射分组汇总" wide @close="groupSummaryOpen = false">
      <div class="fm-check-stats">
        <span>监管目标分组 <b>{{ groupSummaries.length }}</b></span>
        <span>已人工检查 <b>{{ reviewedGroups.length }}</b></span>
        <span>目标字段 <b>{{ scopedRowCount }}</b></span>
        <span>产品标准字段 <b>{{ overview.sourceUsed }}</b> / {{ overview.sourceTotal }}</span>
        <span>规则字段覆盖 <b>{{ overview.ruleMapped }}</b> / {{ overview.ruleTotal }}</span>
        <span>待新建 <b>{{ planNewCount }}</b></span>
        <span class="tag danger">冲突 {{ conflictCount }}</span>
      </div>
      <div class="fm-summary-list">
        <button
          v-for="group in groupSummaries"
          :key="group.code"
          type="button"
          class="fm-summary-row"
          @click="setGroupTarget(group.code); groupSummaryOpen = false"
        >
          <span class="fm-group-context-index">{{ group.index }}</span>
          <span class="fm-summary-main">
            <b>{{ group.label }}</b>
            <span class="mono">{{ group.code }}</span>
          </span>
          <span class="fm-summary-meta">
            共 {{ group.total }} · 范围内 {{ group.inScopeTotal }} · 已配置 {{ group.mapped }}
            · 待处理 {{ group.pending }}
            <template v-if="group.newCount"> · 待新建 {{ group.newCount }}</template>
            <template v-if="group.requiredUnmapped"> · 必填未配 {{ group.requiredUnmapped }}</template>
            <template v-if="group.invalid"> · 冲突 {{ group.invalid }}</template>
            <template v-if="group.system"> · 系统 {{ group.system }}</template>
          </span>
          <span class="fm-summary-go">查看 →</span>
        </button>
      </div>
    </Drawer>

    <Drawer :open="!!fieldDetail" :title="fieldDetail ? '标准字段详情 · ' + fieldDetail.name : '标准字段详情'" @close="fieldDetail = null">
      <template v-if="fieldDetail">
        <div class="fm-field-detail-head">
          <div>
            <b class="mono">{{ fieldDetail.name }}</b>
            <span class="fm-field-detail-label">{{ fieldDetail.label }}</span>
            <span v-if="fieldDetail.labelEn" class="dim">{{ fieldDetail.labelEn }}</span>
          </div>
          <span class="spacer"></span>
          <span class="tag">{{ fieldDetail.type }}</span>
          <span class="tag" :class="fieldDetail.inputMode === 'default' ? 'blue' : 'green'">{{ fieldDetail.inputMode === "default" ? "默认值" : "人工输入" }}</span>
          <span class="tag" :class="fieldDetail.status === 'DISABLED' ? '' : 'green'">{{ fieldDetail.status === "DISABLED" ? "停用" : "启用" }}</span>
        </div>
        <p class="fm-field-detail-desc">{{ fieldDetail.description || "暂无业务含义说明" }}</p>
        <div class="fm-detail-grid">
          <div>
            <h6>分组</h6>
            <div class="fm-fieldcard"><span class="n">{{ fieldDetail.groupLabel || fieldDetail.group || "未分组" }}</span></div>
          </div>
          <div>
            <h6>字典</h6>
            <div class="fm-fieldcard"><span class="n">{{ fieldDetail.dictionary ? dictionaryLabel(fieldDetail.dictionary) : "无" }}</span><div class="m">{{ fieldDetail.dictionary || "不使用码值字典" }}</div></div>
          </div>
          <div>
            <h6>类型与精度</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ fieldDetail.type }}</span>
              <div class="m">
                <template v-if="fieldDetail.precision != null">精度 {{ fieldDetail.precision }}<template v-if="fieldDetail.scale != null"> · 小数位 {{ fieldDetail.scale }}</template></template>
                <template v-else>未设置精度</template>
                <template v-if="fieldDetail.format"> · {{ fieldDetail.format }}</template>
              </div>
            </div>
          </div>
          <div>
            <h6>默认值与使用情况</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ fieldDetail.inputMode === "default" ? (fieldDetail.defaultValue || "（未填）") : "逐笔数据输入" }}</span>
              <div class="m">当前映射使用 {{ sourceLinkCount(fieldDetail.name) }} 次<template v-if="fieldDetail.required"> · 必填字段</template></div>
            </div>
          </div>
        </div>
        <div v-if="fieldDetail.aliases && fieldDetail.aliases.length" class="fm-field-detail-alias">
          <h6>别名</h6>
          <div><span v-for="alias in fieldDetail.aliases" :key="alias" class="tag">{{ alias }}</span></div>
        </div>
      </template>
      <template #footer>
        <button type="button" class="btn" @click="fieldDetail = null">关闭</button>
        <button v-if="fieldDetail" type="button" class="btn" @click="emit('edit-source', fieldDetail); fieldDetail = null">编辑字段</button>
        <button v-if="fieldDetail && activeTarget" type="button" class="btn primary" @click="applyFieldToActive(fieldDetail)">应用到 {{ activeTarget }}</button>
      </template>
    </Drawer>

    <Drawer :open="!!standardDetail" :title="standardDetail ? '数据标准 · ' + standardDetail.standard_code : '数据标准'" @close="standardDetail = null">
      <template v-if="standardDetail">
        <div class="fm-field-detail-head">
          <div>
            <b class="mono">{{ standardDetail.standard_code }}</b>
            <span class="fm-field-detail-label">{{ standardDetail.label }}</span>
          </div>
          <span class="spacer"></span>
          <span class="tag">{{ standardDetail.value_type }}</span>
          <span class="tag" :class="standardDetail.status === 'DISABLED' ? '' : 'green'">{{ standardDetail.status === "DISABLED" ? "停用" : "启用" }}</span>
        </div>
        <p class="fm-field-detail-desc">{{ standardDetail.description || "暂无业务含义说明" }}</p>
        <div class="fm-detail-grid">
          <div>
            <h6>值类型</h6>
            <div class="fm-fieldcard"><span class="n">{{ standardDetail.value_type }}</span></div>
          </div>
          <div>
            <h6>字典 / 枚举</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ standardDomainText(standardDetail) }}</span>
              <div class="m">{{ (standardDetail.domain && standardDetail.domain.options || []).length }} 个枚举值</div>
            </div>
          </div>
          <div>
            <h6>单位 / 精度</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ standardDetail.unit || "—" }}</span>
              <div class="m">
                精度 {{ standardDetail.precision == null ? "—" : standardDetail.precision }}
                · 小数位 {{ standardDetail.scale == null ? "—" : standardDetail.scale }}
                · {{ standardDetail.format || "无格式" }}
              </div>
            </div>
          </div>
          <div>
            <h6>引用情况</h6>
            <div class="fm-fieldcard">
              <span class="n">标准字段 {{ standardReferenceCount(standardDetail.standard_code).fields }} 个</span>
              <div class="m">
                规则字段 {{ standardReferenceCount(standardDetail.standard_code).targets }} 个
                · 映射 {{ standardReferenceCount(standardDetail.standard_code).mappings }} 条
              </div>
            </div>
          </div>
        </div>
        <div v-if="(standardDetail.domain && standardDetail.domain.options || []).length" class="fm-field-detail-alias">
          <h6>枚举值</h6>
          <div>
            <span
              v-for="option in standardDetail.domain.options.slice(0, 30)"
              :key="option.code"
              class="tag"
            >{{ option.code }}={{ option.label }}</span>
          </div>
        </div>
        <div v-if="standardDetail.aliases && standardDetail.aliases.length" class="fm-field-detail-alias">
          <h6>别名</h6>
          <div><span v-for="alias in standardDetail.aliases" :key="alias" class="tag">{{ alias }}</span></div>
        </div>
      </template>
      <template #footer>
        <button type="button" class="btn" @click="standardDetail = null">关闭</button>
      </template>
    </Drawer>

    <Drawer :open="!!issueBasis" title="检查依据" @close="issueBasis = null">
      <template v-if="issueBasis">
        <div class="fm-basis-head">
          <span class="fm-ai-sev" :class="issueBasis.severity">{{ issueBasis.severity === "block" ? "阻断" : issueBasis.severity === "review" ? "待复核" : "提示" }}</span>
          <b class="mono">{{ issueBasis.code }}</b>
          <span>{{ issueBasis.title }}</span>
          <span v-if="issueBasis.unified" class="tag">{{ issueBasis.unified.source === "model" ? "模型提示" : issueBasis.unified.source === "review" ? "配置检查" : "规则检查" }}</span>
          <span v-if="issueBasis.unified" class="tag" :class="issueBasis.unified.status === 'acknowledged' ? 'gray' : issueBasis.unified.status === 'reopened' ? 'danger' : ''">{{ issueBasis.unified.status }}</span>
        </div>
        <p class="fm-basis-message">{{ issueBasis.message }}</p>
        <div v-if="issueBasis.evidence && issueBasis.evidence.length" class="fm-basis-grid">
          <div v-for="item in issueBasis.evidence" :key="item.label + ':' + item.value">
            <h6>{{ item.label }}</h6>
            <div class="fm-fieldcard"><span class="n">{{ item.value }}</span></div>
          </div>
        </div>
        <div class="fm-basis-grid">
          <div v-if="issueBasis.target">
            <h6>监管目标字段</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ issueBasis.code }}</span>
              <div class="m">
                {{ issueBasis.title }}
                <template v-if="targetMap[issueBasis.target]"> · {{ targetMap[issueBasis.target].type }}</template>
                <template v-if="targetMap[issueBasis.target] && targetMap[issueBasis.target].required"> · 必填</template>
              </div>
            </div>
          </div>
          <div v-if="issueBasis.suggestion">
            <h6>建议复用的产品标准字段</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ issueBasis.suggestion.field.name }}</span>
              <div class="m">
                {{ issueBasis.suggestion.field.label }} · {{ issueBasis.suggestion.field.type }}
                · 字段匹配度 {{ issueBasis.suggestion.score }}%
              </div>
            </div>
          </div>
          <div v-else-if="issueBasis.target && issueBasis.link">
            <h6>当前映射</h6>
            <div class="fm-fieldcard">
              <span class="n">{{ issueBasis.link.mappingType === "constant" ? "默认值 " + (issueBasis.link.defaultValue || "（空）") : lineSources(issueBasis.link).join(" + ") }}</span>
              <div class="m">{{ mappingTypeLabel(issueBasis.link.mappingType) }} · {{ (issueBasis.link.steps || []).length }} 个处理步骤</div>
            </div>
          </div>
          <div v-else-if="issueBasis.target">
            <h6>当前状态</h6>
            <div class="fm-fieldcard"><span class="n">尚未建立映射</span><div class="m">可在产品字段库选择源字段，或新建标准字段。</div></div>
          </div>
        </div>
        <p class="dim">判定依据：监管目标字段定义、产品标准字段类型、映射处理步骤和当前适用风险暴露范围。这里是本地规则检查结果，不会自动修改映射。</p>
      </template>
      <template #footer>
        <button type="button" class="btn" @click="issueBasis = null">关闭</button>
        <button v-if="issueBasis && issueBasis.unified && issueBasis.unified.status === 'acknowledged'" type="button" class="btn" @click="reopenAssistantIssue(issueBasis); issueBasis = null">重新打开</button>
        <button v-else-if="issueBasis && issueBasis.severity !== 'block'" type="button" class="btn" @click="resolveAssistantIssue(issueBasis); issueBasis = null">确认保留</button>
        <button v-if="issueBasis" type="button" class="btn primary" @click="focusAssistantIssue(issueBasis); issueBasis = null">定位并处理</button>
      </template>
    </Drawer>

    <Drawer :open="configOpen" :title="configTitle" @close="closeConfig">
      <template v-if="selectedLink">
        <div class="fm-config-head">
          <label class="field">映射方式
            <select :value="selectedLink.mappingType" :disabled="readOnly" @change="setMappingType(selectedLink, $event.target.value)">
              <option v-for="type in MAPPING_TYPES" :key="type.key" :value="type.key">{{ type.label }}</option>
            </select>
          </label>
          <label class="fm-switch"><input v-model="selectedLink.enabled" type="checkbox" :disabled="readOnly" /> 启用</label>
          <span class="spacer"></span>
          <button type="button" class="btn sm" @click="copyTransform(selectedLink)">复制转换</button>
          <button v-if="storedTransform" type="button" class="btn sm" :disabled="readOnly" @click="pasteTransform(selectedLink)">粘贴转换</button>
          <button v-if="storedTransform" type="button" class="btn sm" :disabled="readOnly" @click="openTemplateApply(selectedLink)">应用到其它字段</button>
          <button type="button" class="btn sm danger" :disabled="readOnly" @click="deleteLink">删除映射</button>
        </div>

        <div v-if="selectedTargetField" class="fm-block fm-target-info">
          <h4>监管字段说明</h4>
          <div class="fm-target-info-grid">
            <div class="fm-fieldcard">
              <span class="n">{{ selectedTargetField.name }} · {{ selectedTargetField.label }}</span>
              <div class="m">
                {{ selectedTargetField.type }}
                <template v-if="selectedTargetField.required"> · 必填</template>
                <template v-if="selectedTargetField.ruleOutput"> · 规则输出</template>
                <template v-else-if="selectedTargetField.systemCalc"> · 系统计算</template>
                · {{ selectedTargetField.groupLabel || selectedTargetField.group }}
              </div>
            </div>
            <div class="fm-fieldcard">
              <span class="n">字段取值</span>
              <div class="m">缺失策略：{{ missingPolicyLabel(selectedTargetField.missingPolicy) }}</div>
              <div v-if="(selectedTargetField.options || []).length" class="fm-target-options">
                <span v-for="option in optionPreview(selectedTargetField)" :key="option.code" class="tag">{{ option.code }}={{ option.label }}</span>
              </div>
              <div v-if="selectedTargetField.dictionaryCode" class="m">字典：{{ dictionaryLabel(selectedTargetField.dictionaryCode) }}（{{ selectedTargetField.dictionaryCode }}）</div>
              <div v-if="selectedTargetField.meaning" class="m">{{ selectedTargetField.meaning }}</div>
              <div v-if="selectedTargetField.note" class="m">{{ selectedTargetField.note }}</div>
              <div v-if="derivationText(selectedTargetField.derivation)" class="m">计算：{{ derivationText(selectedTargetField.derivation) }}</div>
            </div>
            <div class="fm-fieldcard">
              <span class="n">数据标准</span>
              <template v-if="selectedTargetStandard">
                <div class="m mono">{{ selectedTargetStandard.standard_code }} · {{ selectedTargetStandard.label }}</div>
                <div class="m">值类型 {{ selectedTargetStandard.value_type }} · {{ standardDomainText(selectedTargetStandard) }}</div>
              </template>
              <div v-else class="m">目标字段未绑定数据标准</div>
              <template v-if="selectedSourceStandard">
                <div class="m mono">源 {{ selectedSourceStandard.standard_code }} · {{ selectedSourceStandard.label }}</div>
                <div class="m">值类型 {{ selectedSourceStandard.value_type }} · {{ standardDomainText(selectedSourceStandard) }}</div>
              </template>
              <div v-else-if="selectedLink.mappingType !== 'constant'" class="m">源字段未绑定数据标准</div>
              <div class="m">
                兼容性：
                <span class="fm-standard-compat" :class="selectedLink.mappingType === 'constant' ? 'blue' : selectedStandardCompat.tone">{{ selectedLink.mappingType === "constant" ? "固定默认值" : selectedStandardCompat.label }}</span>
              </div>
            </div>
          </div>
          <div v-if="(selectedTargetField.usedBy || []).length" class="fm-target-usage">
            <h5>规则用途</h5>
            <div
              v-for="(usage, usageIndex) in selectedTargetField.usedBy.slice(0, 4)"
              :key="'cfg_' + usageIndex"
              class="fm-usage-rule"
            >
              <div class="fm-usage-rule-head">
                <b>{{ usage.ruleLabel || usage.ruleId }}</b>
                <span class="fm-usage-role">{{ usage.kind === "classification" ? "分类规则" : "权重规则" }}</span>
                <span v-for="role in usage.roles" :key="role" class="fm-usage-role">{{ usageRoleLabel(role) }}</span>
              </div>
              <div v-if="usage.whenText" class="fm-usage-when">条件：{{ usage.whenText }}</div>
              <div v-if="usage.article" class="fm-usage-article">依据：{{ usage.article }}</div>
            </div>
          </div>
        </div>

        <div v-if="selectedLink.mappingType !== 'composite'" class="fm-block">
          <h4>源字段</h4>
          <label class="field">源字段
            <FieldPicker
              :model-value="lineSources(selectedLink)[0] || ''"
              :fields="pickerSources"
              :disabled="readOnly"
              allow-empty
              placeholder="搜索并选择源字段"
              @update:model-value="setPrimarySource(selectedLink, $event)"
            />
          </label>
          <p class="dim">
            源类型 {{ (sourceMap[lineSources(selectedLink)[0]] || {}).type || "—" }} ·
            目标字段 {{ selectedLink.target }} · {{ (targetMap[selectedLink.target] || {}).type || "—" }}
          </p>
        </div>

        <div v-if="selectedLink.mappingType === 'composite'" class="fm-block">
          <h4>组合源字段（{{ selectedLink.sources.length }}）</h4>
          <div class="fm-source-checks">
            <label v-for="field in sourceFields" :key="field.name">
              <input
                type="checkbox"
                :checked="selectedLink.sources.includes(field.name)"
                @change="toggleCompositeSource(selectedLink, field.name, $event.target.checked)"
              />
              <span class="mono">{{ field.name }}</span>
            </label>
          </div>
        </div>

        <div v-if="selectedLink.mappingType === 'constant'" class="fm-block">
          <h4>默认值</h4>
          <label class="field">默认值
            <input v-model="selectedLink.defaultValue" :disabled="readOnly" placeholder="如 LOAN / HKD / 100" />
          </label>
          <p class="dim">默认值字段属于产品级常量，不依赖逐笔数据列；保存后映射以 constant 转换写入。</p>
        </div>

        <div v-if="selectedLink.mappingType !== 'constant'" class="fm-block">
          <h4>处理步骤（{{ (selectedLink.steps || []).length }}）</h4>
          <div class="fm-step-list">
            <div v-for="(step, index) in selectedLink.steps || []" :key="step.id" class="fm-step" :class="{ editing: editingStepId === step.id }">
              <button type="button" class="fm-step-name" @click="editStepLink(selectedLink, step)">
                <span class="fm-step-n">{{ index + 1 }}</span>
                <span>
                  <strong>{{ step.name }}</strong>
                  <span class="dim">{{ stepCategoryLabel(step.type) }} · {{ stepSummary(step) }}</span>
                </span>
              </button>
              <span class="spacer"></span>
              <label class="fm-switch"><input v-model="step.enabled" type="checkbox" :disabled="readOnly" /> 启用</label>
              <button type="button" class="btn sm" :disabled="readOnly" @click="moveStep(selectedLink, index, -1)">↑</button>
              <button type="button" class="btn sm" :disabled="readOnly" @click="moveStep(selectedLink, index, 1)">↓</button>
              <button type="button" class="btn sm danger" :disabled="readOnly" @click="removeStep(selectedLink, index)">删除</button>
            </div>
            <p v-if="!(selectedLink.steps || []).length" class="dim">
              {{ selectedLink.mappingType === "direct"
                ? "还没有处理步骤。直接映射可以不配置步骤。"
                : "还没有处理步骤。当前为" + mappingTypeLabel(selectedLink.mappingType) + "，请配置处理步骤。" }}
            </p>
          </div>
          <div class="fm-step-add">
            <select v-model="stepPicker">
              <option value="">选择处理类型</option>
              <optgroup v-for="category in stepOptions" :key="category.key" :label="category.label">
                <option v-for="type in category.types" :key="type.key" :value="type.key">{{ type.label }}</option>
              </optgroup>
            </select>
            <button type="button" class="btn sm primary" :disabled="readOnly || !stepPicker" @click="addStep(selectedLink)">添加处理步骤</button>
          </div>
        </div>

        <div v-if="editingStep" class="fm-block fm-step-editor">
          <h4>{{ editingStep.name }} 参数</h4>
          <label class="field">步骤名称
            <input v-model="editingStep.name" type="text" />
          </label>
          <template v-for="field in editingStepDef ? editingStepDef.fields : []" :key="field.key">
            <template v-if="!field.showWhen || (editingStep.params[Object.keys(field.showWhen)[0]] === field.showWhen[Object.keys(field.showWhen)[0]])">
              <label v-if="field.type === 'text' || field.type === 'number'" class="field">
                {{ field.label }}
                <input v-model="editingStep.params[field.key]" :type="field.type === 'number' ? 'number' : 'text'" />
              </label>
              <label v-else-if="field.type === 'select'" class="field">
                {{ field.label }}
                <select v-model="editingStep.params[field.key]">
                  <option v-for="option in field.options" :key="option.value" :value="option.value">{{ option.label }}</option>
                </select>
              </label>
              <label v-else-if="field.type === 'field'" class="field">
                {{ field.label }}
                <select v-model="editingStep.params[field.key]">
                  <option value="">不引用字段</option>
                  <option v-for="item in sourceFields" :key="item.name" :value="item.name">{{ item.name }} · {{ item.label }}</option>
                </select>
              </label>
              <div v-else-if="field.type === 'condition'" class="field full">
                <span>{{ field.label }}</span>
                <WhenEditor
                  v-if="editingStep.params[field.key]"
                  :condition="editingStep.params[field.key]"
                  :fields="stepFields"
                  @update:condition="editingStep.params[field.key] = $event"
                />
                <button v-else type="button" class="btn sm" @click="editingStep.params[field.key] = { field: '$value', op: 'eq', match: '' }">添加条件</button>
              </div>
              <div v-else-if="field.type === 'cases'" class="field full">
                <span>{{ field.label }}</span>
                <div v-for="(item, caseIndex) in editingStep.params.cases || []" :key="caseIndex" class="fm-case">
                  <WhenEditor :condition="item.when" :fields="stepFields" @update:condition="item.when = $event" />
                  <input v-model="item.value" type="text" placeholder="取值" />
                  <button type="button" class="btn sm danger" @click="editingStep.params.cases.splice(caseIndex, 1)">删除</button>
                </div>
                <button type="button" class="btn sm" @click="addCase(editingStep)">添加分支</button>
                <button v-if="(editingStep.params.cases || []).length" type="button" class="btn sm" @click="removeCase(editingStep)">删除最后一支</button>
              </div>
              <div v-else-if="field.type === 'pairs'" class="field full">
                <span>{{ field.label }}</span>
                <div v-for="(item, pairIndex) in editingStep.params[field.key] || []" :key="pairIndex" class="fm-pair">
                  <input v-model="item.from" type="text" placeholder="源值" />
                  <span>→</span>
                  <input v-model="item.to" type="text" placeholder="目标值" />
                  <button type="button" class="btn sm danger" @click="editingStep.params[field.key].splice(pairIndex, 1)">删除</button>
                </div>
                <button type="button" class="btn sm" @click="addPair(editingStep, field.key)">添加一行</button>
                <button v-if="(editingStep.params[field.key] || []).length" type="button" class="btn sm" @click="removePair(editingStep, field.key)">删除最后一行</button>
              </div>
              <div v-else-if="field.type === 'fields'" class="field full">
                <span>{{ field.label }}</span>
                <div class="fm-source-checks">
                  <label v-for="item in sourceFields" :key="item.name">
                    <input
                      type="checkbox"
                      :checked="(editingStep.params[field.key] || []).includes(item.name)"
                      @change="toggleStepField(editingStep, field.key, item.name, $event.target.checked)"
                    />
                    <span class="mono">{{ item.name }}</span>
                  </label>
                </div>
              </div>
            </template>
          </template>
          <button type="button" class="btn sm primary" @click="editingStepId = ''">完成步骤配置</button>
        </div>

        <div class="fm-block">
          <div class="fm-test-head">
            <h4>映射测试</h4>
            <button type="button" class="btn sm" @click="fillSample">填充样例数据</button>
            <button type="button" class="btn sm primary" @click="runTest">运行测试</button>
          </div>
          <div class="fm-test-inputs">
            <label v-for="name in selectedLink.sources" :key="name" class="field">
              {{ name }}
              <input v-model="testValues[name]" type="text" />
            </label>
          </div>
          <p v-if="testResult" class="notice" :class="testResult.ok ? 'ok' : 'danger'">
            最终输出：{{ testResult.output == null ? "（空）" : testResult.output }}
            <span v-if="!testResult.ok">，失败步骤：第 {{ testResult.failedIndex + 1 }} 步，{{ testResult.error }}</span>
          </p>
          <table v-if="testResult && testResult.records.length" class="tbl compact">
            <thead><tr><th>#</th><th>步骤</th><th>输入</th><th>输出</th><th>结果</th></tr></thead>
            <tbody>
              <tr v-for="record in testResult.records" :key="record.id">
                <td>{{ record.index + 1 }}</td>
                <td>{{ record.name }}</td>
                <td class="mono">{{ record.before == null ? "—" : record.before }}</td>
                <td class="mono">{{ record.after == null ? "—" : record.after }}</td>
                <td><span class="tag" :class="record.ok ? 'ok' : 'danger'">{{ record.ok ? "成功" : record.error }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
        <div class="fm-drawer-foot">
          <button type="button" class="btn" @click="closeConfig" title="放弃本次在抽屉里的修改">取消编辑</button>
          <button type="button" class="btn primary" :disabled="readOnly" @click="saveAndClose">保存映射并关闭</button>
        </div>
    </Drawer>

    <Drawer :open="checkOpen" :title="'配置检查 · 覆盖率 ' + completion.rate + '%'" @close="checkOpen = false">
      <div class="fm-check-stats">
        <span>目标字段 {{ completion.mapped }} / {{ completion.total }}</span>
        <span>必填字段 {{ completion.requiredMapped }} / {{ completion.required }}</span>
        <span class="tag danger">错误 {{ issueCounts.error }}</span>
        <span class="tag amber">警告 {{ issueCounts.warning }}</span>
        <span class="tag">提示 {{ issueCounts.info }}</span>
        <button v-if="invalidTargetLinks.length" type="button" class="btn sm danger" @click="checkOpen = false; invalidTargetOpen = true">非法映射目标 {{ invalidTargetLinks.length }}</button>
        <button v-if="unregisteredSourceItems.length" type="button" class="btn sm" @click="checkOpen = false; unregisteredOpen = true">未登记映射源 {{ unregisteredSourceItems.length }}</button>
        <button v-if="outOfScopeLinkCount" type="button" class="btn sm" @click="checkOpen = false; showScopeResolve = true">历史遗留映射 {{ outOfScopeLinkCount }}</button>
      </div>
      <p v-if="validationWarnings.length" class="hint" style="margin-bottom: 8px">
        保存前警告 {{ validationWarnings.length }} 项：{{ warningSummaryText }}
      </p>
      <div v-for="group in groupedIssues" :key="group.key" class="fm-issue-group">
        <button type="button" class="fm-issue-group-head" @click="toggleIssueGroup(group)">
          <span class="tag" :class="group.severity === 'error' ? 'danger' : group.severity === 'warning' ? 'amber' : 'blue'">{{ group.severity === 'error' ? "错误" : group.severity === 'warning' ? "警告" : "提示" }}</span>
          <b>{{ group.label }}</b>
          <span class="dim">{{ group.items.length }} 项</span>
          <span class="spacer"></span>
          <span class="fm-group-arrow">{{ issueGroupIsOpen(group) ? "▾" : "▸" }}</span>
        </button>
        <div v-show="issueGroupIsOpen(group)">
          <div v-for="(item, index) in group.items" :key="group.key + '_' + index" class="fm-issue">
            <span>{{ item.message }}</span>
            <button type="button" class="btn sm" @click="openIssue(item)">
              {{ item.action === 'map' ? "去建立映射" : item.action === 'scope' ? "处理范围" : "打开映射" }}
            </button>
          </div>
        </div>
      </div>
      <p v-if="!issues.length" class="notice ok">没有发现问题。</p>
    </Drawer>

    <Drawer :open="showDiff" title="未保存的变更" wide @close="showDiff = false">
      <div class="fm-check-stats">
        <span>新增 <b>{{ changeSummary.added.length }}</b></span>
        <span>修改 <b>{{ changeSummary.changed.length }}</b></span>
        <span>删除 <b>{{ changeSummary.removed.length }}</b></span>
      </div>
      <div v-if="changeSummary.added.length" class="fm-diff-block">
        <h4>新增映射</h4>
        <div v-for="link in changeSummary.added" :key="'add_' + link.id" class="fm-diff-row">
          <span class="tag green">新增</span>
          <span class="mono">{{ lineSources(link).join(" + ") }} → {{ link.target }}</span>
        </div>
      </div>
      <div v-if="changeSummary.changed.length" class="fm-diff-block">
        <h4>修改映射</h4>
        <div v-for="item in changeSummary.changed" :key="'chg_' + item.after.id" class="fm-diff-row">
          <span class="tag amber">修改</span>
          <span class="mono">{{ lineSources(item.after).join(" + ") }} → {{ item.after.target }}</span>
          <span class="dim">{{ mappingTypeLabel(item.before.mappingType) }} → {{ mappingTypeLabel(item.after.mappingType) }} · {{ (item.after.steps || []).length }} 步</span>
        </div>
      </div>
      <div v-if="changeSummary.removed.length" class="fm-diff-block">
        <h4>删除映射</h4>
        <div v-for="link in changeSummary.removed" :key="'del_' + link.id" class="fm-diff-row">
          <span class="tag danger">删除</span>
          <span class="mono">{{ lineSources(link).join(" + ") }} → {{ link.target }}</span>
        </div>
      </div>
      <p v-if="!dirty" class="notice ok">当前没有未保存的修改。</p>
      <template #footer>
        <button type="button" class="btn" @click="showDiff = false">关闭</button>
        <button type="button" class="btn primary" :disabled="readOnly || !dirty" @click="showDiff = false; save()">保存映射</button>
      </template>
    </Drawer>

    <Drawer :open="invalidTargetOpen" title="非法映射目标" wide @close="invalidTargetOpen = false">
      <p class="dim">这些映射的目标字段是派生字段、规则输出、外部输入，或不在当前分类/权重规则文档中。它们不参与计算，保存前应清理。</p>
      <div v-for="link in invalidTargetLinks" :key="'bad_target_' + link.id" class="fm-diff-row">
        <span class="mono">{{ lineSources(link).join(" + ") }} → {{ link.target }}</span>
        <span class="dim">{{ invalidTargetReason(link) }}</span>
        <span class="spacer"></span>
        <button type="button" class="btn sm danger" :disabled="readOnly || saving" @click="removeInvalidTargetLink(link)">删除</button>
      </div>
      <p v-if="!invalidTargetLinks.length" class="notice ok">没有非法映射目标。</p>
      <template #footer>
        <button type="button" class="btn" @click="invalidTargetOpen = false">关闭</button>
        <button type="button" class="btn danger" :disabled="readOnly || saving || !invalidTargetLinks.length" @click="removeAllInvalidTargets">全部删除</button>
      </template>
    </Drawer>

    <Drawer :open="unregisteredOpen" title="未登记映射源" wide @close="unregisteredOpen = false">
      <p class="dim">这些源字段出现在映射里，但不在产品标准字段列表中。可以创建为字段，或删除相关映射。</p>
      <div v-for="item in unregisteredSourceItems" :key="'unreg_' + item.name" class="fm-diff-row">
        <span class="mono">{{ item.name }}</span>
        <span class="dim">{{ item.type }} · {{ item.links.length }} 条映射</span>
        <span class="spacer"></span>
        <button type="button" class="btn sm" :disabled="readOnly || saving" @click="createUnregisteredSource(item)">创建为字段</button>
        <button type="button" class="btn sm danger" :disabled="readOnly || saving" @click="removeUnregisteredSource(item)">删除映射</button>
      </div>
      <p v-if="!unregisteredSourceItems.length" class="notice ok">没有未登记映射源。</p>
      <template #footer>
        <button type="button" class="btn" @click="unregisteredOpen = false">关闭</button>
      </template>
    </Drawer>

    <Drawer :open="showScopeResolve" title="历史遗留映射（不在当前暴露范围）" wide @close="showScopeResolve = false">
      <p class="dim">这些映射指向当前产品已选暴露类型不会读取的字段。它们不影响本次计算，可以保留，也可以清理。</p>
      <div v-for="link in outOfScopeLinks" :key="'scope_' + link.id">
        <div class="fm-diff-row">
          <span class="tag amber">历史遗留</span>
          <span class="mono">{{ lineSources(link).join(" + ") }} → {{ link.target }}</span>
          <span class="spacer"></span>
          <button type="button" class="btn sm danger" :disabled="readOnly" @click="removeOutOfScopeLink(link)">删除</button>
        </div>
      </div>
      <p v-if="!outOfScopeLinks.length" class="notice ok">没有历史遗留映射。</p>
      <template #footer>
        <button type="button" class="btn" @click="showScopeResolve = false">关闭</button>
        <button type="button" class="btn danger" :disabled="readOnly || !outOfScopeLinks.length" @click="removeAllOutOfScope">全部删除</button>
      </template>
    </Drawer>

    <Drawer :open="showImport" title="导入字段映射" wide @close="showImport = false">
      <div class="fm-import">
        <label class="field">来源映射文档
          <select v-model="importDocId" :disabled="importLoading" @change="loadImportDoc(importDocId)">
            <option value="">选择映射文档</option>
            <option v-for="item in importOptions" :key="item.id" :value="item.id">{{ item.name }} · {{ item.ruleVersion || item.rule_version || "" }} · {{ item.docVersion || item.doc_version || "" }}</option>
          </select>
        </label>
        <label class="field">导入方式
          <select v-model="importMode">
            <option value="fill">只补充未映射的目标字段</option>
            <option value="overwrite">覆盖同目标字段的现有映射</option>
          </select>
        </label>
        <div v-if="importLoading" class="loading"><span class="spin"></span>正在读取映射文档</div>
        <template v-else-if="importDoc">
          <div class="fm-check-stats">
            <span>可导入 <b>{{ importStats.total }}</b></span>
            <span>新增 <b>{{ importStats.fresh }}</b></span>
            <span>已有 <b>{{ importStats.overwrite }}</b></span>
          </div>
          <table class="tbl compact">
            <thead><tr><th>目标字段</th><th>源字段</th><th>状态</th></tr></thead>
            <tbody>
              <tr v-for="row in importPreview.slice(0, 30)" :key="'imp_' + row.target">
                <td class="mono">{{ row.target }}</td>
                <td class="mono">{{ row.source }}</td>
                <td>
                  <span v-if="!row.known" class="tag">目标字段不在当前产品</span>
                  <span v-else-if="row.existing" class="tag amber">已有映射</span>
                  <span v-else class="tag green">可导入</span>
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="importPreview.length > 30" class="dim">仅显示前 30 条，共 {{ importPreview.length }} 条。</p>
        </template>
      </div>
      <template #footer>
        <button type="button" class="btn" @click="showImport = false">取消</button>
        <button type="button" class="btn primary" :disabled="readOnly || !importDoc" @click="applyImport">导入</button>
      </template>
    </Drawer>

    <Drawer :open="batchEditOpen" title="批量编辑标准字段" @close="batchEditOpen = false">
      <p class="dim">将修改已选的 {{ selectedSources.length }} 个标准字段；选择「不修改」的属性不会改变。保存后写入产品注册。</p>
      <div class="inline-fields">
        <label class="field">字段分组
          <select v-model="batchEditForm.group">
            <option value="">不修改</option>
            <option v-for="group in standardFieldGroups" :key="group.id || group.code" :value="group.id || group.code">{{ group.label || group.name || group.id || group.code }}</option>
          </select>
        </label>
        <label class="field">数据标准
          <select v-model="batchEditForm.standardCode">
            <option value="">不修改</option>
            <option v-for="standard in activeStandards" :key="standard.standard_code" :value="standard.standard_code">{{ standard.label || standard.standard_code }}（{{ standard.standard_code }}）</option>
          </select>
        </label>
      </div>
      <div class="inline-fields">
        <label class="field">输入方式
          <select v-model="batchEditForm.inputMode">
            <option value="keep">不修改</option>
            <option value="manual">人工输入</option>
            <option value="default">默认值</option>
          </select>
        </label>
        <label v-if="batchEditForm.inputMode === 'default'" class="field">默认值
          <input v-model="batchEditForm.defaultValue" type="text" placeholder="批量设置同一个默认值" />
        </label>
        <label class="field">必填
          <select v-model="batchEditForm.required">
            <option value="keep">不修改</option>
            <option value="yes">必填</option>
            <option value="no">非必填</option>
          </select>
        </label>
      </div>
      <p class="hint">更改数据标准会同时带出值类型、字典、单位和精度；保存前请检查已有映射的类型兼容性。</p>
      <template #footer>
        <button type="button" class="btn" @click="batchEditOpen = false">取消</button>
        <button type="button" class="btn primary" :disabled="readOnly || saving || !selectedSources.length" @click="applyBatchEdit">应用到 {{ selectedSources.length }} 个字段</button>
      </template>
    </Drawer>

    <Drawer :open="showTemplates" title="应用转换配置" wide @close="showTemplates = false">
      <p class="dim">把 {{ storedTransform ? mappingTypeLabel(storedTransform.mappingType) : "" }} · {{ storedTransform ? storedTransform.steps.length : 0 }} 个步骤应用到这个产品组下的其它映射。</p>
      <div class="fm-template-list">
        <label v-for="link in links.filter((item) => item.id !== templateSourceId)" :key="'tpl_' + link.id" class="fm-template-item">
          <input type="checkbox" :checked="templateTargets.includes(link.id)" @change="toggleTemplateTarget(link.id)" />
          <span class="mono">{{ lineSources(link).join(" + ") }} → {{ link.target }}</span>
        </label>
      </div>
      <template #footer>
        <button type="button" class="btn" @click="showTemplates = false">取消</button>
        <button type="button" class="btn primary" :disabled="readOnly || !templateTargets.length" @click="applyStoredTransform">应用</button>
      </template>
    </Drawer>
  </RuleConfigShell>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { onBeforeRouteLeave, useRoute, useRouter } from "vue-router";
import {
  fetchParameterTables, fetchReferenceLists, fetchRuleDocument, fetchRuleDocuments, saveRuleDocument
} from "@/api/config";
import { fetchProductGroupMappings, assistProductGroup, resetProductConfig } from "@/api/product";
import { useContext } from "@/composables/useContext";
import ExposureOverview from "@/components/ExposureOverview.vue";
import FieldMappingWorkbench from "@/components/FieldMappingWorkbench.vue";
import Drawer from "@/components/Drawer.vue";
import StandardFieldDrawer from "@/components/StandardFieldDrawer.vue";
import StandardFieldLibraryDrawer from "@/components/StandardFieldLibraryDrawer.vue";
import ProductGroupWizard from "@/components/ProductGroupWizard.vue";
import FieldGroupDrawer from "@/components/FieldGroupDrawer.vue";
import DictionaryManagerDrawer from "@/components/DictionaryManagerDrawer.vue";
import PagePath from "@/components/PagePath.vue";
import RuleConfigShell from "@/components/rule-config/RuleConfigShell.vue";
import StatusChip from "@/components/rule-config/StatusChip.vue";
import MetricStrip from "@/components/rule-config/MetricStrip.vue";
import { mappingSourceType } from "@/utils/mappingSteps";
import { buildExposureModel } from "@/utils/exposureModel";
import {
  familyMeta, mappingTargetSet, matchedRules, productStatus, STATUS_META
} from "@/utils/productCatalog";
import { askConfirm } from "@/utils/confirm";

const route = useRoute();
const router = useRouter();
const { session, scopeVersion, currentVersion, loadBootstrap } = useContext();

const MODULES = [
  { key: "info", label: "产品组信息" },
  { key: "fields", label: "标准字段与映射" },
  { key: "rules", label: "规则预览" }
];

const docs = ref([]);
const registry = ref(null);
const entryIndex = ref(-1);
const mappingMeta = ref(null);
const mappingDoc = ref(null);
const classDoc = ref(null);
const weightDoc = ref(null);
const dataStandardDoc = ref(null);
const standardsOpen = ref(false);
const tables = ref([]);
const lists = ref([]);
const groupMappings = ref({});
const loading = ref(true);
const error = ref("");
const notice = ref({ text: "", kind: "" });
const saving = ref(false);
// 成功保存一次自增；分组生成向导用它区分“已应用”和“已保存”。
const saveSeq = ref(0);
const mappingVisited = ref(true);
const fieldPane = ref("mapping");
const fieldLibraryOpen = ref(false);
const exposureOpen = ref(false);
const mappingRef = ref(null);
const mappingDirty = ref(false);
let pendingFieldTarget = null;
const groupWizardOpen = ref(false);
const conflict = ref("");
let bypassLeaveGuard = false;
const readOnly = computed(() => !!(currentVersion.value && currentVersion.value.status === "published"));
const overlayAutoAdded = ref(false);
const infoForm = ref({ codesText: "", mappingVersion: "", targetProfileRef: "", note: "" });
const selectedClasses = ref([]);
// 字段范围以分组生成向导使用的同一份服务端计划为准，避免两个页面各算一套。
const serverScopeFields = ref([]);
const serverScopeReady = ref(false);
const serverScopeRequiredFields = ref([]);
const scopeByClass = ref({});
const scopeRequiredByClass = ref({});
const scopeFieldDefsByClass = ref({});
const scopeClassState = ref({});
const scopeClassCache = new Map();
let scopeClassRun = 0;
let scopeTimer = null;
const classSearch = ref("");
const showSelectedOnly = ref(false);
const fieldSearch = ref("");
const ALL_FIELD_GROUP = "__all__";
const activeFieldGroup = ref(ALL_FIELD_GROUP);
const fieldNavOpen = ref(true);
const fields = ref([]);
const originalFields = ref([]);
const fieldEditorOpen = ref(false);
const fieldDraft = ref(null);
const editingFieldName = ref("");
const groupEditorOpen = ref(false);
const dictionaryOpen = ref(false);
const groupEdits = ref([]);
const dictionaries = ref([]);
const knownDictionaryCodes = computed(() => (dictionaries.value || [])
  .map((item) => item && (item.dict_code || item.code))
  .filter(Boolean));
const fieldImportOpen = ref(false);
const fieldImportText = ref("");
const fieldImportPreview = ref([]);
const active = ref("info");

const family = computed(() => String(route.params.family || ""));
const jurisdiction = computed(() => session.jurisdiction || "");
const version = computed(() => scopeVersion.value);
const moduleKey = computed(() => {
  const key = String(route.params.module || "info");
  // exposure 是旧地址：进入字段映射页并自动打开范围抽屉，避免旧书签失效。
  if (key === "mapping" || key === "exposure") return "fields";
  return MODULES.some((item) => item.key === key) ? key : "info";
});
const productInfoPath = computed(() => router.resolve({
  name: "product-workbench",
  params: { family: family.value, module: "info" },
  query: {
    entry: String(entryIndex.value),
    jurisdiction: jurisdiction.value,
    version: version.value
  }
}).href);

const entry = computed(() => {
  if (!registry.value || entryIndex.value < 0) return null;
  return (registry.value.body.product_mappings || [])[entryIndex.value] || null;
});
const meta = computed(() => familyMeta(entry.value ? entry.value.product_family : family.value));
const mappingBody = computed(() => (mappingDoc.value ? mappingDoc.value.body : {}));
const dataStandards = computed(() => (
  (dataStandardDoc.value && dataStandardDoc.value.body && dataStandardDoc.value.body.standards) || []
));
const statusKey = computed(() => productStatus(mappingBody.value));
const status = computed(() => STATUS_META[statusKey.value] || STATUS_META.draft);
const statusTone = computed(() => (
  statusKey.value === "error" ? "danger"
    : statusKey.value === "registered" ? "ok"
      : statusKey.value === "configuring" ? "info" : "muted"
));
const headerMetrics = computed(() => [
  {
    key: "coverage",
    label: "Mapping 覆盖",
    value: scopedMappingCoverage.value.pct + "%",
    sub: scopedMappingCoverage.value.mapped + " / " + scopedMappingCoverage.value.required,
    tone: scopedMappingCoverage.value.pct === 100 ? "ok" : "warn"
  },
  {
    key: "fields",
    label: "标准字段",
    value: activeFields.value.length,
    sub: "产品字段库"
  },
  {
    key: "rules",
    label: "规则节点",
    value: scopedNodeCounts.value.cls + " / " + scopedNodeCounts.value.rw,
    sub: "分类 / 权重"
  },
  {
    key: "checks",
    label: "配置检查",
    value: failedChecks.value ? failedChecks.value + " 项" : "通过",
    sub: failedChecks.value ? "需要处理" : "全部通过",
    tone: failedChecks.value ? "danger" : "ok"
  }
]);
const targets = computed(() => mappingTargetSet(mappingBody.value));
const classRules = computed(() => matchedRules(classDoc.value, targets.value));
const weightRules = computed(() => matchedRules(weightDoc.value, targets.value));
const ruleSets = computed(() => (registry.value && registry.value.body && registry.value.body.default_rule_sets) || {});
const businessGroups = computed(() => {
  const profiles = (entry.value && entry.value.product_profiles) || {};
  return Object.entries(profiles).map(([code, profile]) => {
    const mapping = groupMappings.value[code] || {};
    return {
      code,
      candidateExposureClasses: (profile && profile.candidate_exposure_classes) || [],
      members: String((profile && profile.note) || "").split(",").map((item) => item.trim()).filter(Boolean),
      mappingRef: mapping.mappingRef || "",
      coveragePct: mapping.coveragePct,
      coveredTargets: mapping.coveredTargets,
      requiredTargets: mapping.requiredTargets,
      missingTargets: mapping.missingTargets || []
    };
  });
});

const exposureModel = computed(() => buildExposureModel(classDoc.value, weightDoc.value, tables.value, lists.value));
const candidateSet = computed(() => new Set(selectedClasses.value));

// 全局覆盖层：分类节点里产出 OUT_OF_SCOPE / CAPITAL_DEDUCTION 的类型，
// 以及不带暴露类型条件的通用权重规则。前者必须作为适用风险暴露类型勾选，
// 否则这些覆盖规则引用的字段不会进入映射范围。
const overlayClassCodes = computed(() => {
  const codes = new Set();
  (exposureModel.value.overlays || []).forEach((id) => {
    const node = exposureModel.value.nodes[id];
    if (node && node.kind === "cls" && node.cls) codes.add(node.cls);
  });
  return Array.from(codes);
});
const overlayClassSet = computed(() => new Set(overlayClassCodes.value));
const overlayClassLabels = computed(() => {
  const map = {};
  candidateRows.value.forEach((row) => {
    if (overlayClassSet.value.has(row.code)) map[row.code] = row.label;
  });
  return map;
});
const overlayClassText = computed(() => overlayClassCodes.value.map((code) => overlayClassLabels.value[code] || code).join("、"));
// 收集条件对象里引用的字段
function conditionFieldNames(condition, set) {
  if (!condition || typeof condition !== "object") return;
  if (typeof condition.field === "string" && condition.field) set.add(condition.field);
  (condition.all || []).forEach((item) => conditionFieldNames(item, set));
  (condition.any || []).forEach((item) => conditionFieldNames(item, set));
  if (condition.not) conditionFieldNames(condition.not, set);
}

// 收集 derivation 里任意层级的 field 引用
function deepFieldNames(value, set) {
  if (value == null) return;
  if (Array.isArray(value)) {
    value.forEach((item) => deepFieldNames(item, set));
    return;
  }
  if (typeof value !== "object") return;
  Object.keys(value).forEach((key) => {
    if (key === "field" && typeof value[key] === "string" && value[key]) set.add(value[key]);
    else deepFieldNames(value[key], set);
  });
}

// 计算字段不能直接映射，继续展开到它的派生输入字段（递归）。
function expandInputFields(name, defs, out, seen) {
  if (!name || seen.has(name)) return;
  seen.add(name);
  const def = defs[name];
  if (!def) {
    out.add(name);
    return;
  }
  if ((def.source || "column") !== "calc") {
    out.add(name);
    return;
  }
  const refs = new Set();
  conditionFieldNames(def.derivation && def.derivation.when, refs);
  ((def.derivation && def.derivation.cases) || []).forEach((item) => conditionFieldNames(item.when, refs));
  deepFieldNames(def.derivation, refs);
  refs.forEach((field) => expandInputFields(field, defs, out, seen));
}

const overlayFieldNames = computed(() => {
  const defs = targetFieldDefs.value;
  const out = new Set();
  const seen = new Set();
  const nodes = exposureModel.value.nodes;
  const visit = (id) => {
    const node = nodes[id];
    if (!node) return;
    (node.fields || []).forEach((name) => expandInputFields(name, defs, out, seen));
    (node.children || []).forEach(visit);
  };
  (exposureModel.value.overlays || []).forEach(visit);
  out.delete("exposure_class");
  return [...out].filter((name) => {
    const def = defs[name];
    return def && (def.source || "column") !== "calc";
  });
});
const overlayFieldSet = computed(() => new Set(overlayFieldNames.value));

const selectedMatrix = computed(() => exposureModel.value.matrix.filter((row) => candidateSet.value.has(row.code)));
const scopedNodeCounts = computed(() => {
  const clsIds = new Set();
  const weightIds = new Set();
  selectedMatrix.value.forEach((row) => {
    row.clsIds.forEach((id) => clsIds.add(id));
    row.weightIds.forEach((id) => weightIds.add(id));
  });
  return { cls: clsIds.size, rw: weightIds.size };
});
const targetFieldDefs = computed(() => {
  const map = {};
  [classDoc.value, weightDoc.value].forEach((doc) => {
    ((doc && doc.fields) || []).forEach((field) => {
      if (field && field.name && !map[field.name]) map[field.name] = field;
    });
  });
  return map;
});
function nodeFieldNames(row) {
  const set = new Set();
  [...row.clsIds, ...row.weightIds].forEach((id) => {
    const node = exposureModel.value.nodes[id];
    (node && node.fields || []).forEach((name) => { if (name) set.add(name); });
  });
  set.delete("exposure_class");
  return [...set].filter((name) => {
    const def = targetFieldDefs.value[name];
    return !def || def.source !== "calc";
  });
}
const candidateRows = computed(() => exposureModel.value.matrix.map((row) => {
  const names = nodeFieldNames(row);
  const required = names.filter((name) => {
    const def = targetFieldDefs.value[name];
    return def && def.required === true && (def.source || "column") === "column";
  });
  return {
    code: row.code,
    label: row.label,
    lane: row.lane,
    clsCount: row.clsIds.length,
    rwCount: row.weightIds.length,
    fieldCount: names.length,
    requiredCount: required.length,
    selected: candidateSet.value.has(row.code),
    locked: overlayClassSet.value.has(row.code)
  };
}));
const filteredCandidates = computed(() => {
  const text = classSearch.value.trim().toLowerCase();
  return candidateRows.value.filter((item) => {
    if (showSelectedOnly.value && !item.selected) return false;
    if (!text) return true;
    return (item.code + " " + item.label + " " + item.lane).toLowerCase().includes(text);
  });
});
const scopeClassLabels = computed(() => Object.fromEntries(candidateRows.value.map((item) => [item.code, item.label])));
const scopedFieldNames = computed(() => {
  if (serverScopeReady.value) return serverScopeFields.value.map((field) => field.name);
  const set = new Set(overlayFieldNames.value);
  selectedMatrix.value.forEach((row) => nodeFieldNames(row).forEach((name) => set.add(name)));
  Object.values(targetFieldDefs.value).forEach((def) => {
    if (def && def.name && def.required === true && (def.source || "column") === "column" && def.name !== "exposure_class") {
      set.add(def.name);
    }
  });
  return [...set];
});
const savedExposureClasses = computed(() => {
  const own = entry.value && Array.isArray(entry.value.candidate_exposure_classes)
    ? entry.value.candidate_exposure_classes
    : [];
  const fallback = (mappingBody.value && mappingBody.value.candidate_exposure_classes) || [];
  return (own.length ? own : fallback).slice().sort();
});
const exposureDirty = computed(() => (
  !readOnly.value
  && JSON.stringify(selectedClasses.value.slice().sort()) !== JSON.stringify(savedExposureClasses.value)
));
const exposureChecks = computed(() => {
  const selected = candidateRows.value.filter((item) => item.selected);
  return [
    { label: "已选择至少一个适用风险暴露类型", ok: selected.length > 0 },
    { label: "全局覆盖层涉及的暴露类型已全部选择", ok: overlayClassCodes.value.every((code) => selectedClasses.value.includes(code)) },
    { label: "每个暴露类型存在分类规则", ok: selected.length > 0 && selected.every((item) => item.clsCount > 0) },
    { label: "每个暴露类型关联权重规则", ok: selected.length > 0 && selected.every((item) => item.rwCount > 0) }
  ];
});
const failedExposureChecks = computed(() => exposureChecks.value.filter((item) => !item.ok).length);
const scopedRequiredFieldNames = computed(() => {
  const serverRequired = new Set(serverScopeRequiredFields.value);
  return scopedFieldNames.value.filter((name) => {
    const def = targetFieldDefs.value[name];
    return ((def && def.required === true && (def.source || "column") === "column")
      || overlayFieldSet.value.has(name)
      || serverRequired.has(name))
      && !(def && def.source === "external");
  });
});
const scopedMappableFieldNames = computed(() => {
  const scopeMap = new Map(serverScopeFields.value.map((field) => [field.name, field]));
  return scopedFieldNames.value.filter((name) => {
    const scopeDef = scopeMap.get(name);
    if (scopeDef) return !scopeDef.systemCalc && !scopeDef.externalInput;
    const def = targetFieldDefs.value[name];
    return !def || ((def.source || "column") !== "calc" && (def.source || "column") !== "external");
  });
});
const scopedMappingCoverage = computed(() => {
  if (!selectedClasses.value.length || !scopedFieldNames.value.length) return mappingCoverage.value;
  const mapped = mappingTargetSet(mappingBody.value);
  const required = scopedRequiredFieldNames.value;
  const targets = required.length ? required : scopedMappableFieldNames.value;
  const hit = targets.filter((name) => mapped.has(name)).length;
  return {
    mapped: hit,
    required: targets.length,
    pct: targets.length ? Math.round(hit / targets.length * 100) : 0,
    targetFields: scopedMappableFieldNames.value.length,
    missing: targets.filter((name) => !mapped.has(name)),
    missingCount: targets.filter((name) => !mapped.has(name)).length
  };
});
const scopeStats = computed(() => ({
  types: selectedClasses.value.length,
  cls: scopedNodeCounts.value.cls,
  rw: scopedNodeCounts.value.rw,
  fields: scopedFieldNames.value.length,
  required: scopedRequiredFieldNames.value.length
}));
function toggleAllCandidates() {
  if (readOnly.value) return;
  selectedClasses.value = candidateRows.value.map((item) => item.code);
}
function clearCandidates() {
  if (readOnly.value) return;
  const locked = overlayClassCodes.value.filter((code) => candidateRows.value.some((item) => item.code === code));
  selectedClasses.value = locked.slice();
  if (locked.length) say("全局覆盖层涉及的暴露类型为必选，已保留。", "info");
}

function ensureOverlayClasses() {
  if (!overlayClassCodes.value.length) return;
  const available = new Set(candidateRows.value.map((item) => item.code));
  const missing = overlayClassCodes.value.filter((code) => available.has(code) && !selectedClasses.value.includes(code));
  if (missing.length) {
    selectedClasses.value = selectedClasses.value.concat(missing);
    overlayAutoAdded.value = true;
  }
}

watch(overlayClassCodes, ensureOverlayClasses, { immediate: true });

const mappingCoverage = computed(() => {
  const coverage = mappingBody.value.coverage || {};
  const mapped = Number(coverage.mapped_required || 0);
  const missing = (coverage.missing_required || []).length;
  const targetFields = Number(coverage.target_fields || 0);
  const required = mapped + missing || targetFields;
  return {
    mapped: mapped,
    required: required,
    targetFields: targetFields,
    pct: required ? Math.round(mapped / required * 100) : 0,
    missing: missing,
    missingCount: missing
  };
});

const activeFields = computed(() => fields.value.filter((field) => !field.deleted));
const fieldModeCounts = computed(() => {
  const counts = { manual: 0, default: 0 };
  activeFields.value.forEach((field) => {
    const mode = field.input_mode || (field.type === "constant" ? "default" : "manual");
    counts[mode] = (counts[mode] || 0) + 1;
  });
  return counts;
});
const missingEnglishCount = computed(() => activeFields.value.filter((field) => !(field.labelEn || field.label_en)).length);
const docGroupMeta = computed(() => {
  const map = {};
  [classDoc.value, weightDoc.value].forEach((doc) => {
    ((doc && doc.field_groups) || []).forEach((group, index) => {
      if (!group || !group.group_id || map[group.group_id]) return;
      map[group.group_id] = {
        label: group.label || group.group_id,
        labelEn: group.label_en || "",
        level: group.level || "",
        description: group.description || "",
        order: typeof group.order === "number" ? group.order : index
      };
    });
  });
  return map;
});
function asciiOnly(value) {
  return !!value && !/[^\x00-\x7F]/.test(String(value));
}
function readableGroup(code) {
  return String(code || "").split("_").map((word) => word ? word.charAt(0) + word.slice(1).toLowerCase() : "").join(" ").trim();
}
const standardGroups = computed(() => {
  const map = new Map();
  const source = groupEdits.value.length
    ? groupEdits.value.map((group) => ({ ...group, group_id: group.id }))
    : ((entry.value && entry.value.standard_field_groups) || []);
  source.forEach((group, index) => {
    const id = group.id || group.group_id;
    if (!id) return;
    const meta = docGroupMeta.value[id] || {};
    const rawLabel = group.label || "";
    const label = (!rawLabel || asciiOnly(rawLabel)) ? (meta.label || rawLabel || id) : rawLabel;
    map.set(id, {
      id,
      label,
      labelEn: group.labelEn || group.label_en || (asciiOnly(rawLabel) && rawLabel !== id ? rawLabel : "") || meta.labelEn || readableGroup(id),
      level: group.level || meta.level || "FACILITY",
      description: group.description || meta.description || "",
      order: typeof group.order === "number" ? group.order : (meta.order == null ? index : meta.order)
    });
  });
  fields.value.forEach((field) => {
    if (!field.group || map.has(field.group)) return;
    const meta = docGroupMeta.value[field.group] || {};
    map.set(field.group, {
      id: field.group,
      label: meta.label || field.group,
      labelEn: meta.labelEn || readableGroup(field.group),
      level: meta.level || "FACILITY",
      description: meta.description || "",
      order: meta.order == null ? 999 : meta.order
    });
  });
  return Array.from(map.values()).sort((left, right) => (left.order == null ? 999 : left.order) - (right.order == null ? 999 : right.order));
});
const fieldQuery = computed(() => fieldSearch.value.trim().toLowerCase());
function dictionaryName(code) {
  const dict = dictionaries.value.find((item) => item.dict_code === code);
  return dict ? dict.dict_name : "";
}
function groupLabelOf(code) {
  const group = standardGroups.value.find((item) => item.id === code);
  return group ? group.label : code;
}
function fieldMatches(field) {
  if (!fieldQuery.value) return true;
  return (field.name + " " + field.label + " " + (field.labelEn || field.label_en || "") + " " + (field.description || "") + " " + dictionaryName(field.dictionary)).toLowerCase().includes(fieldQuery.value);
}
const matchedFields = computed(() => activeFields.value.filter((field) => fieldMatches(field)));
const groupOrder = computed(() => new Map(standardGroups.value.map((group, index) => [group.id, index])));
const groupEditorGroups = computed(() => standardGroups.value.map((group) => ({
  ...group,
  total: activeFields.value.filter((field) => field.group === group.id).length
})));
const fieldGroupNav = computed(() => ([
  {
    id: ALL_FIELD_GROUP,
    label: "全部字段",
    code: "ALL",
    total: activeFields.value.length,
    matched: matchedFields.value.length
  },
  ...standardGroups.value.map((group) => ({
    id: group.id,
    label: group.label,
    code: group.id,
    total: activeFields.value.filter((field) => field.group === group.id).length,
    matched: matchedFields.value.filter((field) => field.group === group.id).length
  }))
]));
const activeFieldGroupId = computed(() => (
  fieldGroupNav.value.some((group) => group.id === activeFieldGroup.value) ? activeFieldGroup.value : ALL_FIELD_GROUP
));
const selectedFieldGroup = computed(() => fieldGroupNav.value.find((group) => group.id === activeFieldGroupId.value) || fieldGroupNav.value[0]);
const showFieldGroupColumn = computed(() => activeFieldGroupId.value === ALL_FIELD_GROUP);
const visibleFields = computed(() => {
  const list = activeFieldGroupId.value === ALL_FIELD_GROUP
    ? matchedFields.value
    : matchedFields.value.filter((field) => field.group === activeFieldGroupId.value);
  if (activeFieldGroupId.value !== ALL_FIELD_GROUP) return list;
  return list.slice().sort((left, right) => {
    const a = groupOrder.value.get(left.group);
    const b = groupOrder.value.get(right.group);
    return (a == null ? 999 : a) - (b == null ? 999 : b);
  });
});
function selectFieldGroup(id) {
  activeFieldGroup.value = id;
}
function resetFieldGroupSelection() {
  const first = standardGroups.value.find((group) => activeFields.value.some((field) => field.group === group.id));
  activeFieldGroup.value = first ? first.id : ALL_FIELD_GROUP;
}
function openFieldCreate(payload) {
  if (payload && typeof payload === "object" && payload.draft) {
    editingFieldName.value = "";
    fieldDraft.value = { ...payload.draft };
    pendingFieldTarget = null;
    fieldEditorOpen.value = true;
    return;
  }
  const fromTarget = !!(payload && typeof payload === "object" && payload.target && payload.target.name && typeof payload.code === "string");
  const target = fromTarget ? payload.target : null;
  const type = target && ["string", "number", "boolean", "date", "enum", "derived", "constant"].includes(target.type) ? target.type : "string";
  editingFieldName.value = "";
  fieldDraft.value = {
    name: fromTarget ? payload.code : "",
    label: target ? target.label : "",
    label_en: target ? (target.labelEn || target.name.replace(/_/g, " ").toUpperCase()) : "",
    type: type,
    group: target && target.group && target.group !== "UNGROUPED" ? target.group : (activeFieldGroupId.value === ALL_FIELD_GROUP ? "" : activeFieldGroupId.value),
    required: false,
    status: "ACTIVE",
    description: target ? "为监管目标字段 " + target.name + " 新建的产品标准字段" : "",
    dictionary: "",
    enum_values: [],
    input_mode: "manual",
    default_value: ""
  };
  pendingFieldTarget = target ? { target: target.name, code: fieldDraft.value.name } : null;
  fieldEditorOpen.value = true;
}
function closeFieldEditor() {
  fieldEditorOpen.value = false;
  pendingFieldTarget = null;
}
function openFieldEdit(field) {
  editingFieldName.value = field.name;
  fieldDraft.value = JSON.parse(JSON.stringify(field));
  fieldEditorOpen.value = true;
}
function copyField(field) {
  editingFieldName.value = "";
  const copy = JSON.parse(JSON.stringify(field));
  copy.name = field.name + "_COPY";
  copy.label = field.label + "（副本）";
  copy.label_en = field.labelEn || field.label_en || "";
  copy.required = false;
  fieldDraft.value = copy;
  fieldEditorOpen.value = true;
}
function handleFieldSave(field) {
  const existing = fields.value.find((item) => item.name === editingFieldName.value);
  const normalized = {
    ...field,
    labelEn: field.label_en,
    label_en: field.label_en,
    ...(existing && existing.shared_defaults && !String(field.default_value || "").trim() ? { shared_defaults: true } : {})
  };
  if (editingFieldName.value) {
    fields.value = fields.value.map((item) => item.name === editingFieldName.value ? { ...item, ...normalized, count: item.count || 0 } : item);
  } else {
    fields.value.push({ ...normalized, count: 0 });
  }
  fieldEditorOpen.value = false;
  fieldDraft.value = null;
  editingFieldName.value = "";
  activeFieldGroup.value = field.group;
  const target = pendingFieldTarget;
  pendingFieldTarget = null;
  if (target && target.target && mappingRef.value && typeof mappingRef.value.mapNewFieldToTarget === "function") {
    nextTick(() => {
      if (mappingRef.value) mappingRef.value.mapNewFieldToTarget(target.target, normalized.name);
    });
  }
  say("字段已修改，点「保存并同步映射」写入产品注册", "info");
}
function openGroupEditor() {
  groupEditorOpen.value = true;
}
function handleGroupSave(groups) {
  groupEdits.value = groups.map((group) => ({ ...group }));
  groupEditorOpen.value = false;
  if (!groups.some((group) => group.id === activeFieldGroup.value)) activeFieldGroup.value = ALL_FIELD_GROUP;
  say("字段分组已修改，点「保存并同步映射」写入产品注册", "info");
}
function openDictionaries() {
  dictionaryOpen.value = true;
}
function handleDictionariesSaved(doc) {
  registry.value = doc;
  dictionaries.value = (doc.body && doc.body.dictionaries) || [];
  say("码值字典已保存", "ok");
}
watch(fieldSearch, (value, previous) => {
  const now = String(value || "").trim();
  const before = String(previous || "").trim();
  if (now && !before) {
    activeFieldGroup.value = ALL_FIELD_GROUP;
  } else if (!now && before && activeFieldGroup.value === ALL_FIELD_GROUP) {
    resetFieldGroupSelection();
  }
});



const configChecks = computed(() => ([
  { label: "产品组信息完整", ok: !!(entry.value && entry.value.data_mapping_ref) && (entry.value.product_codes || []).length > 0 },
  { label: "产品标准字段有效", ok: activeFields.value.length > 0 },
  { label: "必需业务输入字段已全部映射", ok: scopedMappingCoverage.value.missingCount === 0 && scopedMappingCoverage.value.mapped > 0 },
  { label: "映射转换逻辑有效", ok: (mappingBody.value.mappings || []).every((item) => item.transform) }
]));
const failedChecks = computed(() => configChecks.value.filter((item) => !item.ok).length);
const ruleOverview = computed(() => ([
  { label: "产品", value: meta.value.name, sub: entry.value ? entry.value.product_family : "" },
  { label: "暴露类型", value: String(selectedClasses.value.length), sub: "已选择" },
  { label: "分类规则", value: String(scopedNodeCounts.value.cls), sub: "节点" },
  { label: "权重规则", value: String(scopedNodeCounts.value.rw), sub: "节点" },
  { label: "字段完整性", value: scopedMappingCoverage.value.mapped + " / " + scopedMappingCoverage.value.required, sub: scopedMappingCoverage.value.pct + "%" }
]));

function say(text, kind = "info") {
  notice.value = { text: text, kind: kind };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function definitionToField(definition, item) {
  const name = definition.name || (item && item.source_field) || "";
  const label = definition.label || (item && item.description) || name;
  return {
    name,
    label,
    labelEn: definition.label_en || definition.labelEn || "",
    label_en: definition.label_en || definition.labelEn || "",
    standard_code: definition.standard_code || "",
    type: definition.type || (item && item.source_type) || "string",
    group: definition.group || (item && item.target_group) || "OTHER",
    required: definition.required !== undefined ? !!definition.required : !!(item && item.required !== false),
    status: definition.status || "ACTIVE",
    unit: definition.unit || (item && item.unit) || "",
    precision: definition.precision == null ? null : definition.precision,
    scale: definition.scale == null ? null : definition.scale,
    format: definition.format || "",
    default_value: definition.default_value || "",
    input_mode: definition.input_mode || (definition.type === "constant" ? "default" : "manual"),
    shared_defaults: definition.shared_defaults === true,
    description: definition.description || (item && item.description) || label,
    description_en: definition.description_en || "",
    dictionary: definition.dictionary || "",
    enum_values: Array.isArray(definition.enum_values) ? definition.enum_values : [],
    source_hint: definition.source_hint || name,
    aliases: Array.isArray(definition.aliases) ? definition.aliases : [],
    count: 0
  };
}

function syncFieldsFromMapping() {
  const definitions = {};
  ((entry.value && entry.value.standard_fields) || []).forEach((field) => {
    if (field && field.name && !definitions[field.name]) definitions[field.name] = field;
  });
  const constants = {};
  (mappingBody.value.mappings || []).forEach((item) => {
    if (!item || !item.source_field || !item.transform) return;
    if (item.transform.type === "constant" && item.transform.parameters && item.transform.parameters.value != null) {
      if (!constants[item.source_field]) constants[item.source_field] = new Set();
      constants[item.source_field].add(String(item.transform.parameters.value));
    }
  });
  const mapping = {};
  (mappingBody.value.mappings || []).forEach((item) => {
    if (!item || !item.source_field) return;
    if (!mapping[item.source_field]) {
      mapping[item.source_field] = definitionToField(definitions[item.source_field] || {}, item);
    }
    mapping[item.source_field].count += 1;
  });
  Object.keys(definitions).forEach((name) => {
    if (!mapping[name]) mapping[name] = definitionToField(definitions[name], null);
    const values = constants[name];
    if (values && values.size === 1 && !String(mapping[name].default_value || "").trim()) {
      mapping[name].default_value = [...values][0];
      mapping[name].input_mode = "default";
    } else if (values && values.size > 1) {
      mapping[name].shared_defaults = true;
      mapping[name].default_value = "";
      mapping[name].input_mode = "default";
    }
  });
  fields.value = Object.values(mapping);
  originalFields.value = fields.value.map((field) => field.name);
}

function syncInfoFromEntry() {
  if (!entry.value) return;
  infoForm.value = {
    codesText: (entry.value.product_codes || []).join("\n"),
    mappingVersion: entry.value.data_mapping_version || "",
    targetProfileRef: entry.value.target_profile_ref || "",
    note: entry.value.note || ""
  };
  selectedClasses.value = (entry.value.candidate_exposure_classes || (mappingBody.value.candidate_exposure_classes || [])).slice();
  ensureOverlayClasses();
}

async function loadScope() {
  if (!version.value || !family.value || entryIndex.value < 0) return;
  try {
    const data = await assistProductGroup({
      action: "scope",
      version: version.value,
      family: family.value,
      entryIndex: entryIndex.value,
      exposureClasses: selectedClasses.value.slice(),
      includeByClass: true
    });
    serverScopeFields.value = Array.isArray(data.fields) ? data.fields : [];
    serverScopeRequiredFields.value = Array.isArray(data.requiredFields) ? data.requiredFields : [];
    serverScopeReady.value = true;
    const classes = (selectedClasses.value || []).map(String).filter(Boolean);
    const nextFields = {};
    const nextRequired = {};
    const nextDefs = {};
    const nextState = {};
    const byClass = data.byClass && typeof data.byClass === "object" ? data.byClass : null;
    if (byClass) {
      classes.forEach((code) => {
        const item = byClass[code];
        if (!item) {
          nextState[code] = "error";
          return;
        }
        const fields = Array.isArray(item.fields) ? item.fields : [];
        nextFields[code] = fields.map((field) => field.name).filter(Boolean);
        nextRequired[code] = Array.isArray(item.requiredFields) ? item.requiredFields : [];
        nextDefs[code] = fields;
        nextState[code] = "ready";
      });
      scopeByClass.value = nextFields;
      scopeRequiredByClass.value = nextRequired;
      scopeFieldDefsByClass.value = nextDefs;
      scopeClassState.value = nextState;
    } else {
      // 老服务端没有 byClass 时退回逐类型读取。
      await loadClassScopes();
    }
  } catch {
    serverScopeFields.value = [];
    serverScopeRequiredFields.value = [];
    serverScopeReady.value = false;
    scopeByClass.value = {};
    scopeRequiredByClass.value = {};
    scopeFieldDefsByClass.value = {};
    scopeClassState.value = Object.fromEntries(
      (selectedClasses.value || []).map((code) => [String(code), "error"])
    );
  }
}

/**
 * 按暴露类型读取字段集合，用于顶部范围页签。
 * 复用现有 scope 接口，按版本/产品/条目/类型缓存字段清单和字段画像。
 */
async function loadClassScopes() {
  if (!version.value || !family.value || entryIndex.value < 0) return;
  const classes = (selectedClasses.value || []).map(String).filter(Boolean);
  const run = ++scopeClassRun;
  const nextFields = {};
  const nextRequired = {};
  const nextDefs = {};
  const nextState = {};
  classes.forEach((code) => { nextState[code] = "loading"; });
  scopeClassState.value = nextState;
  await Promise.all(classes.map(async (code) => {
    const key = [version.value, family.value, entryIndex.value, code].join("|");
    const cached = scopeClassCache.get(key);
    if (cached) {
      nextFields[code] = cached.fields;
      nextRequired[code] = cached.requiredFields;
      nextDefs[code] = cached.defs || [];
      nextState[code] = "ready";
      return;
    }
    try {
      const data = await assistProductGroup({
        action: "scope",
        version: version.value,
        family: family.value,
        entryIndex: entryIndex.value,
        exposureClasses: [code]
      });
      const defs = Array.isArray(data.fields) ? data.fields : [];
      const item = {
        fields: defs.map((field) => field.name).filter(Boolean),
        requiredFields: Array.isArray(data.requiredFields) ? data.requiredFields : [],
        defs
      };
      scopeClassCache.set(key, item);
      nextFields[code] = item.fields;
      nextRequired[code] = item.requiredFields;
      nextDefs[code] = item.defs;
      nextState[code] = "ready";
    } catch (err) {
      nextState[code] = "error";
    }
  }));
  if (run !== scopeClassRun) return;
  scopeByClass.value = nextFields;
  scopeRequiredByClass.value = nextRequired;
  scopeFieldDefsByClass.value = nextDefs;
  scopeClassState.value = nextState;
}

async function reloadClassScopes() {
  scopeClassCache.clear();
  await loadScope();
}

watch(selectedClasses, () => {
  if (loading.value) return;
  clearTimeout(scopeTimer);
  scopeTimer = setTimeout(() => { loadScope(); }, 250);
}, { deep: true });

async function load() {
  loading.value = true;
  error.value = "";
  serverScopeReady.value = false;
  serverScopeFields.value = [];
  serverScopeRequiredFields.value = [];
  scopeByClass.value = {};
  scopeRequiredByClass.value = {};
  scopeFieldDefsByClass.value = {};
  scopeClassState.value = {};
  try {
    if (!session.ready) await loadBootstrap();
    const queryJurisdiction = String(route.query.jurisdiction || "");
    const queryVersion = String(route.query.version || "");
    if (queryJurisdiction && queryVersion) {
      const target = (session.versions || []).find((item) => item.jurisdiction === queryJurisdiction && item.version === queryVersion);
      if (target) {
        session.jurisdiction = queryJurisdiction;
        session.versionId = target.id;
      }
    }
    const rows = await fetchRuleDocuments({ jurisdiction: jurisdiction.value, version: version.value });
    docs.value = rows;
    const registryMeta = rows.find((item) => item.kind === "product_registry");
    if (!registryMeta) throw new Error("这一版还没有产品规则注册");
    registry.value = await fetchRuleDocument(registryMeta.id);
    dictionaries.value = (registry.value.body.dictionaries || []).slice();
    groupEdits.value = [];
    const entries = (registry.value.body.product_mappings || []).map((item, index) => ({ item: item, index: index }));
    const candidates = entries.filter((item) => item.item.product_family === family.value);
    if (!candidates.length) throw new Error("没有找到产品 " + family.value);
    const requested = Number(route.query.entry);
    const picked = candidates.find((item) => item.index === requested) || candidates[0];
    entryIndex.value = picked.index;
    syncInfoFromEntry();

    const mappingMetaRow = rows.find((item) => item.kind === "data_mapping" && item.name === picked.item.data_mapping_ref);
    mappingMeta.value = mappingMetaRow || null;
    mappingDoc.value = mappingMetaRow ? await fetchRuleDocument(mappingMetaRow.id) : null;
    syncInfoFromEntry();
    syncFieldsFromMapping();
    resetFieldGroupSelection();

    const classMeta = rows.find((item) => item.kind === "exposure_classification");
    const weightMeta = rows.find((item) => item.kind === "risk_weight");
    const standardMeta = rows.find((item) => item.kind === "data_standard");
    const [classResult, weightResult, standardResult, tableRows, listRows, groupMapResult] = await Promise.all([
      classMeta ? fetchRuleDocument(classMeta.id) : Promise.resolve(null),
      weightMeta ? fetchRuleDocument(weightMeta.id) : Promise.resolve(null),
      standardMeta ? fetchRuleDocument(standardMeta.id) : Promise.resolve(null),
      fetchParameterTables(jurisdiction.value, version.value),
      fetchReferenceLists(jurisdiction.value, version.value),
      fetchProductGroupMappings(version.value)
    ]);
    classDoc.value = classResult ? classResult.body : null;
    weightDoc.value = weightResult ? weightResult.body : null;
    dataStandardDoc.value = standardResult || null;
    tables.value = tableRows || [];
    lists.value = listRows || [];
    groupMappings.value = Object.fromEntries(((groupMapResult && groupMapResult.groups) || []).map((item) => [item.groupCode, item]));
    ensureOverlayClasses();
    await nextTick();
    ensureOverlayClasses();
    await loadScope();
    active.value = moduleKey.value;
  } catch (err) {
    error.value = err.message || "加载产品配置失败";
  } finally {
    loading.value = false;
  }
}

async function confirmLeaveMapping() {
  if (!mappingDirty.value) return true;
  return askConfirm("字段映射还有未保存的修改，离开后这些修改会丢失。", {
    title: "离开字段映射",
    confirmText: "离开",
    cancelText: "继续编辑"
  });
}

async function setFieldPane(pane) {
  // 统一工作台：标准字段以字段库抽屉呈现，主区域始终是映射工作台。
  if (pane === "fields") {
    fieldLibraryOpen.value = true;
    fieldPane.value = "mapping";
    mappingVisited.value = true;
    active.value = "fields";
    return;
  }
  fieldPane.value = "mapping";
  mappingVisited.value = true;
  active.value = "fields";
}

async function switchModule(key) {
  if (!MODULES.some((item) => item.key === key)) return;
  if (key !== active.value && exposureOpen.value) {
    if (!(await confirmDiscardExposure())) return;
    exposureOpen.value = false;
  }
  if (key !== active.value && active.value === "fields" && mappingDirty.value) {
    const yes = await askConfirm("字段映射还有未保存的修改，离开后这些修改会丢失。", {
      title: "离开字段映射",
      confirmText: "离开",
      cancelText: "继续编辑"
    });
    if (!yes) return;
  }
  active.value = key;
  if (key === "fields") {
    fieldPane.value = "mapping";
    mappingVisited.value = true;
  }
  router.replace({
    name: "product-workbench",
    params: { family: family.value, module: key },
    query: {
      entry: String(entryIndex.value),
      jurisdiction: jurisdiction.value,
      version: version.value,
      ...(key === "fields" ? { pane: fieldPane.value } : {})
    }
  });
}

async function backToList() {
  if (!(await confirmDiscardExposure())) return;
  const leaveMapping = await confirmLeaveMapping();
  if (!leaveMapping) return;
  bypassLeaveGuard = true;
  router.push("/product-config");
}

function openExposureDrawer() {
  exposureOpen.value = true;
}

async function confirmDiscardExposure() {
  if (!exposureOpen.value || !exposureDirty.value) return true;
  const yes = await askConfirm("适用风险暴露类型还有未保存的修改，关闭后这些修改会丢失。", {
    title: "关闭适用风险暴露类型",
    confirmText: "关闭",
    cancelText: "继续编辑"
  });
  if (!yes) return false;
  selectedClasses.value = savedExposureClasses.value.slice();
  ensureOverlayClasses();
  overlayAutoAdded.value = false;
  return true;
}

async function closeExposureDrawer() {
  if (await confirmDiscardExposure()) exposureOpen.value = false;
}

async function saveExposureAndClose() {
  if (await saveExposureScope()) exposureOpen.value = false;
}

async function saveExposureScope() {
  if (!registry.value || entryIndex.value < 0) return false;
  if (readOnly.value) {
    say("当前监管版本已发布，配置只读；请先撤回发布。", "warn");
    return false;
  }
  if (!selectedClasses.value.length) {
    say("至少选择一个适用风险暴露类型", "warn");
    return false;
  }
  if (!exposureDirty.value) {
    say("适用风险暴露类型没有变化", "info");
    return false;
  }
  const outOfScope = (mappingBody.value.mappings || []).filter((item) => (
    item && item.target_field && !scopedFieldNames.value.includes(item.target_field)
  )).length;
  saving.value = true;
  try {
    const body = clone(registry.value.body);
    body.product_mappings[entryIndex.value] = Object.assign({}, body.product_mappings[entryIndex.value], {
      candidate_exposure_classes: selectedClasses.value.slice()
    });
    const saved = await saveRuleDocument(registry.value.id, { body: body, baseRevision: registry.value.revision });
    registry.value = saved;
    syncInfoFromEntry();
    overlayAutoAdded.value = false;
    say(
      outOfScope
        ? "适用风险暴露类型已保存；有 " + outOfScope + " 条已有映射不在新范围内，字段映射中会折叠提示"
        : "适用风险暴露类型已保存",
      "ok"
    );
    return true;
  } catch (err) {
    say(err.message, "danger");
    return false;
  } finally {
    saving.value = false;
  }
}

async function saveInfo() {
  if (!registry.value || entryIndex.value < 0) return;
  if (readOnly.value) {
    say("当前监管版本已发布，配置只读；请先撤回发布。", "warn");
    return;
  }
  const codes = infoForm.value.codesText.split(/\n|,|，/).map((item) => item.trim()).filter(Boolean);
  if (!codes.length) {
    say("至少需要一个适用产品代码", "warn");
    return;
  }
  const duplicated = [];
  (registry.value.body.product_mappings || []).forEach((item, index) => {
    if (index === entryIndex.value) return;
    (item.product_codes || []).forEach((code) => { if (codes.includes(code)) duplicated.push(code); });
  });
  if (duplicated.length) {
    say("产品代码已被其它产品组占用：" + duplicated.join("、"), "danger");
    return;
  }
  saving.value = true;
  try {
    const body = clone(registry.value.body);
    const current = body.product_mappings[entryIndex.value];
    const next = Object.assign({}, current, { product_codes: codes });
    if (infoForm.value.mappingVersion) next.data_mapping_version = infoForm.value.mappingVersion;
    else delete next.data_mapping_version;
    if (infoForm.value.targetProfileRef) next.target_profile_ref = infoForm.value.targetProfileRef;
    else delete next.target_profile_ref;
    if (infoForm.value.note) next.note = infoForm.value.note;
    else delete next.note;
    body.product_mappings[entryIndex.value] = next;
    const saved = await saveRuleDocument(registry.value.id, { body: body, baseRevision: registry.value.revision });
    registry.value = saved;
    say("产品组信息已保存", "ok");
  } catch (err) {
    say(err.message, "danger");
  } finally {
    saving.value = false;
  }
}

function toggleCandidate(code) {
  if (readOnly.value) return;
  if (overlayClassSet.value.has(code)) {
    say("全局覆盖层涉及的暴露类型为必选，不能取消。", "warn");
    return;
  }
  selectedClasses.value = selectedClasses.value.includes(code)
    ? selectedClasses.value.filter((item) => item !== code)
    : selectedClasses.value.concat(code);
}

async function removeFields(names, options = {}) {
  const list = Array.from(new Set((Array.isArray(names) ? names : [names]).filter(Boolean)));
  if (!list.length) return;
  if (saving.value) return;
  if (options.confirm !== false) {
    const yes = await askConfirm(
      list.length === 1
        ? "删除标准字段「" + list[0] + "」后，保存时会同时删除它已有的映射关系。"
        : "删除选中的 " + list.length + " 个标准字段后，保存时会同时删除它们已有的映射关系。",
      {
        title: "删除标准字段",
        confirmText: "删除",
        danger: true
      }
    );
    if (!yes) return;
  }
  const set = new Set(list);
  const beforeCount = fields.value.length;
  fields.value = fields.value.filter((field) => !set.has(field.name));
  if (editingFieldName.value && set.has(editingFieldName.value)) closeFieldEditor();
  const count = beforeCount - fields.value.length;
  if (count) say("已移除 " + count + " 个标准字段，保存后写入产品注册", "info");
}

function removeField(name) {
  return removeFields([name]);
}

/** 字段映射工作台已经做过影响确认，这里只负责应用删除。 */
function applyRemoveSources(names) {
  return removeFields(names, { confirm: false });
}

/** 批量修改标准字段属性，只应用传入的键。 */
function applyFieldPatch(payload = {}) {
  if (readOnly.value || saving.value) return;
  const list = Array.isArray(payload.names) ? payload.names.filter(Boolean) : [];
  const patch = payload.patch || {};
  if (!list.length || !Object.keys(patch).length) return;
  const set = new Set(list);
  const standard = patch.standard_code
    ? dataStandards.value.find((item) => item.standard_code === patch.standard_code)
    : null;
  fields.value = fields.value.map((field) => {
    if (!set.has(field.name)) return field;
    const next = { ...field };
    if (patch.group !== undefined) next.group = patch.group;
    if (patch.required !== undefined) next.required = !!patch.required;
    if (patch.input_mode !== undefined) {
      next.input_mode = patch.input_mode;
      if (patch.input_mode === "manual") {
        next.default_value = "";
        delete next.shared_defaults;
      } else if (patch.input_mode === "default" && patch.default_value !== undefined) {
        next.default_value = String(patch.default_value || "");
        delete next.shared_defaults;
      }
    }
    if (patch.standard_code !== undefined) {
      next.standard_code = patch.standard_code || "";
      if (standard) {
        next.type = standard.value_type || next.type || "string";
        const domain = standard.domain || {};
        next.dictionary = domain.dictionary || "";
        next.enum_values = domain.dictionary
          ? []
          : (domain.options || []).map((item) => ({ code: item.code, label: item.label || item.code }));
        next.unit = standard.unit || "";
        next.precision = standard.precision == null ? null : standard.precision;
        next.scale = standard.scale == null ? null : standard.scale;
        next.format = standard.format || "";
      }
    }
    return next;
  });
  say("已更新 " + list.length + " 个标准字段，点「校验并保存」写入产品注册", "info");
}

function activeDictionaryItems(code) {
  const dict = dictionaries.value.find((item) => item.dict_code === code);
  return dict ? (dict.items || []).filter((item) => item.status !== "DISABLED") : [];
}

function validateFieldList() {
  const problems = [];
  const seen = new Set();
  const groupIds = new Set(standardGroups.value.map((group) => group.id));
  fields.value.forEach((field) => {
    if (!field.name || !/^[A-Za-z][A-Za-z0-9_]*$/.test(field.name)) problems.push("字段编码不合法：" + (field.name || "（空）"));
    if (seen.has(field.name)) problems.push("字段编码重复：" + field.name);
    seen.add(field.name);
    if (!String(field.label || "").trim()) problems.push(field.name + "：中文名称不能为空");
    if (!originalFields.value.includes(field.name) && !String(field.labelEn || field.label_en || "").trim()) problems.push(field.name + "：新增字段必须填写英文名称");
    if (!field.group || !groupIds.has(field.group)) problems.push(field.name + "：所属分组不存在");
    if (field.type === "enum" && !field.dictionary && !(field.enum_values || []).length) problems.push(field.name + "：enum 字段必须配置字典或临时枚举值");
    if (field.dictionary && !activeDictionaryItems(field.dictionary).length) problems.push(field.name + "：字典 " + field.dictionary + " 没有可用码值");
    if (!["manual", "default"].includes(field.input_mode || "manual")) problems.push(field.name + "：输入方式只能是人工输入或默认值");
    if ((field.input_mode || "manual") === "default" && !String(field.default_value || "").trim() && !field.shared_defaults) problems.push(field.name + "：默认值字段必须填写默认值");
  });
  return problems;
}

function fieldPayload(field) {
  return {
    name: field.name,
    label: field.label || field.name,
    label_en: String(field.labelEn || field.label_en || "").trim(),
    standard_code: field.standard_code || "",
    type: field.type || "string",
    input_mode: field.input_mode || (field.type === "constant" ? "default" : "manual"),
    group: field.group || "OTHER",
    required: !!field.required,
    status: field.status || "ACTIVE",
    unit: field.unit || "",
    precision: field.precision == null || field.precision === "" ? null : Number(field.precision),
    scale: field.scale == null || field.scale === "" ? null : Number(field.scale),
    format: field.format || "",
    default_value: field.default_value || "",
    shared_defaults: !!field.shared_defaults,
    description: field.description || field.label || field.name,
    description_en: field.description_en || "",
    dictionary: field.dictionary || "",
    enum_values: Array.isArray(field.enum_values) ? field.enum_values : [],
    source_hint: field.source_hint || field.name,
    aliases: Array.isArray(field.aliases) ? field.aliases : []
  };
}

async function saveFields() {
  if (readOnly.value) {
    say("当前监管版本已发布，配置只读；请先撤回发布。", "warn");
    return;
  }
  if (!mappingMeta.value) {
    say("这个产品组还没有字段映射文档，先在字段映射里建立映射。", "warn");
    return;
  }
  if (!fields.value.length) {
    say("至少保留一个标准字段", "warn");
    return;
  }
  const problems = validateFieldList();
  if (problems.length) {
    say("字段校验没有通过：" + problems.slice(0, 4).join("；"), "danger");
    return;
  }
  const removed = originalFields.value.filter((name) => !fields.value.some((field) => field.name === name));
  if (removed.length) {
    const yes = await askConfirm("保存字段会删除 " + removed.length + " 个已移除字段的映射关系。", {
      title: "保存标准字段",
      confirmText: "保存",
      danger: true
    });
    if (!yes) return;
  }
  saving.value = true;
  try {
    const definitions = {};
    fields.value.forEach((field) => { definitions[field.name] = field; });
    const body = mappingRef.value && mappingRef.value.currentBody
      ? clone(mappingRef.value.currentBody())
      : clone(mappingBody.value);
    body.mappings = (body.mappings || [])
      .filter((item) => !removed.includes(item.source_field))
      .map((item) => {
        const definition = definitions[item.source_field];
        if (!definition) return item;
        const next = Object.assign({}, item, {
          source_type: mappingSourceType(definition.type),
          description: definition.label
        });
        if (definition.unit) next.unit = definition.unit;
        else delete next.unit;
        if ((definition.input_mode || "manual") === "default" && !definition.shared_defaults && definition.default_value && next.transform && next.transform.type === "constant") {
          next.transform = {
            ...next.transform,
            parameters: Object.assign({}, next.transform.parameters || {}, { value: definition.default_value })
          };
        }
        return next;
      });
    const savedMapping = await saveRuleDocument(mappingMeta.value.id, { body: body, baseRevision: mappingMeta.value.revision });
    mappingMeta.value = Object.assign({}, mappingMeta.value, { revision: savedMapping.revision });

    const registryBody = clone(registry.value.body);
    const registryEntry = registryBody.product_mappings[entryIndex.value];
    registryBody.field_schema_version = 2;
    registryBody.dictionaries = clone(dictionaries.value || []);
    registryBody.product_mappings[entryIndex.value] = Object.assign({}, registryEntry, {
      standard_fields: fields.value.map(fieldPayload),
      standard_field_groups: standardGroups.value.map((group) => ({
        group_id: group.id,
        label: group.label || group.id,
        label_en: group.labelEn || readableGroup(group.id),
        description: group.description || "",
        order: typeof group.order === "number" ? group.order : 999,
        field_count: fields.value.filter((field) => field.group === group.id).length
      }))
    });
    const savedRegistry = await saveRuleDocument(registry.value.id, { body: registryBody, baseRevision: registry.value.revision });
    registry.value = savedRegistry;
    dictionaries.value = (savedRegistry.body && savedRegistry.body.dictionaries) || [];
    groupEdits.value = [];
    mappingDoc.value = savedMapping;
    mappingDirty.value = false;
    if (mappingRef.value && mappingRef.value.markSaved) mappingRef.value.markSaved();
    syncFieldsFromMapping();
    if (!fieldGroupNav.value.some((group) => group.id === activeFieldGroup.value)) resetFieldGroupSelection();
    say("标准字段已保存，并同步映射字段类型", "ok");
    saveSeq.value += 1;
  } catch (err) {
    say(err.message, "danger");
  } finally {
    saving.value = false;
  }
}

function openFieldImport() {
  fieldImportOpen.value = true;
  fieldImportText.value = "";
}

function parseEnumText(value) {
  return String(value || "").split(/[;；|]+/).map((item) => item.trim()).filter(Boolean).map((item) => {
    const index = item.indexOf("=");
    if (index < 0) return { code: item, label: item };
    return { code: item.slice(0, index).trim(), label: item.slice(index + 1).trim() };
  }).filter((item) => item.code);
}

function applyFieldImport() {
  fieldImportPreview.value = [];
  const rows = fieldImportText.value.split(/\n+/).map((line) => line.split(/[,\t]/).map((item) => item.trim())).filter((parts) => parts.length >= 1 && parts[0]);
  if (!rows.length) {
    say("没有可导入的行", "warn");
    return;
  }
  const groupIds = new Set(standardGroups.value.map((group) => group.id));
  const namesInFile = new Set();
  rows.forEach((parts, index) => {
    const [name, label, labelEn, type, group, required, unit, precision, scale, format, dictionary, enumText, description, descriptionEn, sourceHint, aliases, status, inputMode, defaultValue] = parts;
    const field = {
      name,
      label: label || name,
      labelEn: labelEn || "",
      label_en: labelEn || "",
      type: type || "string",
      input_mode: ["default", "默认值"].includes(String(inputMode || "").toLowerCase()) ? "default" : "manual",
      group: group || "",
      required: ["true", "1", "是"].includes(String(required || "").toLowerCase()),
      status: status === "DISABLED" ? "DISABLED" : "ACTIVE",
      unit: unit || "",
      precision: precision ? Number(precision) : null,
      scale: scale ? Number(scale) : null,
      format: format || "",
      default_value: defaultValue || "",
      description: description || label || name,
      description_en: descriptionEn || "",
      dictionary: dictionary || "",
      enum_values: parseEnumText(enumText),
      source_hint: sourceHint || name,
      aliases: String(aliases || "").split(/[;；]+/).map((item) => item.trim()).filter(Boolean),
      count: 0
    };
    const errors = [];
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) errors.push("字段编码不合法");
    if (namesInFile.has(name)) errors.push("本次导入中字段编码重复");
    namesInFile.add(name);
    if (!field.label.trim()) errors.push("中文名称不能为空");
    if (!field.labelEn.trim()) errors.push("英文名称不能为空");
    if (!field.group) errors.push("分组编码不能为空");
    else if (!groupIds.has(field.group)) errors.push("分组 " + field.group + " 不存在");
    if (!["string", "number", "boolean", "date", "enum", "derived", "constant"].includes(field.type)) errors.push("数据类型不合法");
    if (field.precision != null && (!Number.isInteger(field.precision) || field.precision < 0)) errors.push("精度必须是非负整数");
    if (field.scale != null && (!Number.isInteger(field.scale) || field.scale < 0)) errors.push("小数位必须是非负整数");
    if (field.dictionary && !activeDictionaryItems(field.dictionary).length) errors.push("字典 " + field.dictionary + " 不存在或没有可用码值");
    if (field.type === "enum" && !field.dictionary && !field.enum_values.length) errors.push("enum 字段必须配置字典或临时枚举值");
    if (field.input_mode === "default" && !String(field.default_value || "").trim()) errors.push("默认值字段必须填写默认值");
    fieldImportPreview.value.push({ line: index + 1, field, errors });
  });
}

function confirmFieldImport() {
  const valid = fieldImportPreview.value.filter((row) => !row.errors.length);
  if (!valid.length) return;
  valid.forEach((row) => {
    const existing = fields.value.find((field) => field.name === row.field.name);
    if (existing) Object.assign(existing, row.field);
    else fields.value.push({ ...row.field });
  });
  fieldImportOpen.value = false;
  fieldImportText.value = "";
  fieldImportPreview.value = [];
  say("已导入 " + valid.length + " 个字段，保存后写入产品注册", "ok");
}

function downloadJson(name, data) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportFields() {
  downloadJson("STC_FIELDS_" + (entry.value ? entry.value.product_family : "PRODUCT") + ".json", {
    product_family: entry.value ? entry.value.product_family : "",
    mapping: entry.value ? entry.value.data_mapping_ref : "",
    mapping_version: entry.value ? entry.value.data_mapping_version || "" : "",
    field_schema_version: 2,
    fields: activeFields.value.map(fieldPayload),
    groups: standardGroups.value.map((group) => ({
      group_id: group.id,
      label: group.label,
      label_en: group.labelEn,
      description: group.description,
      order: group.order
    })),
    dictionaries: clone(dictionaries.value || [])
  });
}

function exportProductRules() {
  downloadJson("STC_PRODUCT_RULES_" + (entry.value ? entry.value.product_family : "PRODUCT") + ".json", {
    product_family: entry.value ? entry.value.product_family : "",
    candidate_exposure_classes: selectedClasses.value.slice(),
    classification_rule_ref: ruleSets.value.classification_rule_ref || "",
    classification_rule_version: ruleSets.value.classification_rule_version || "",
    risk_weight_rule_ref: ruleSets.value.risk_weight_rule_ref || "",
    risk_weight_rule_version: ruleSets.value.risk_weight_rule_version || "",
    classification_rules: classRules.value.map((rule) => rule.id),
    risk_weight_rules: weightRules.value.map((rule) => rule.id)
  });
}

async function saveMapping(body) {
  if (!mappingMeta.value) return;
  if (readOnly.value) {
    notice.value = { text: "当前监管版本已发布，字段映射只读；请先去监管规则维护工作台撤回发布。", kind: "warn" };
    return;
  }
  saving.value = true;
  conflict.value = "";
  try {
    const saved = await saveRuleDocument(mappingMeta.value.id, { body: body, baseRevision: mappingMeta.value.revision });
    mappingDoc.value = saved;
    mappingMeta.value = Object.assign({}, mappingMeta.value, { revision: saved.revision });
    syncFieldsFromMapping();
    if (mappingRef.value && mappingRef.value.markSaved) mappingRef.value.markSaved();
    say("字段映射已保存", "ok");
  } catch (err) {
    if (err && err.status === 409) {
      conflict.value = "映射文档已被其他人更新（修订号冲突）。当前页面上的修改还在，请先导出备份再重新加载，避免覆盖别人的改动。";
    } else {
      say(err.message, "danger");
    }
  } finally {
    saving.value = false;
  }
}

const WARNING_TYPE_LABELS = {
  pending: "非必填未配置",
  steps: "处理步骤缺失",
  disabled: "映射停用",
  "unregistered-source": "未登记映射源"
};
function warningSummary(warnings) {
  const counts = {};
  (warnings || []).forEach((item) => {
    const key = (item && item.type) || "other";
    counts[key] = (counts[key] || 0) + 1;
  });
  return Object.keys(counts).map((key) => (
    (WARNING_TYPE_LABELS[key] || key) + " " + counts[key] + " 项"
  )).join("；");
}

async function saveAllFieldsAndMappings() {
  let check = mappingRef.value && typeof mappingRef.value.validateForSave === "function"
    ? mappingRef.value.validateForSave()
    : null;
  // 规则文档可能已经在服务端修正（例如 V4 把遗留 calc 输入字段改为 column），
  // 当前页面还持有旧的目标字段画像。先软重读规则文档，再重跑校验；
  // 这样不会丢掉页面上尚未保存的映射修改，也不需要整页刷新。
  if (check && check.blockers && check.blockers.length && mappingRef.value
    && typeof mappingRef.value.reloadRuleDocs === "function") {
    await mappingRef.value.reloadRuleDocs();
    await nextTick();
    const retry = typeof mappingRef.value.validateForSave === "function"
      ? mappingRef.value.validateForSave()
      : null;
    if (retry) check = retry;
  }
  if (check && check.blockers && check.blockers.length) {
    const first = check.blockers.slice(0, 3).map((item) => item.message).join("；");
    say("保存被阻断：共 " + check.blockers.length + " 项阻断。 " + first, "danger");
    if (mappingRef.value && mappingRef.value.openAssistantPane) mappingRef.value.openAssistantPane();
    return;
  }
  if (check && check.warnings && check.warnings.length) {
    const summary = warningSummary(check.warnings);
    const sample = check.warnings.slice(0, 6).map((item) => item.message).join("\n");
    const detail = "共 " + check.warnings.length + " 项：" + summary
      + (sample ? "\n\n" + sample : "")
      + (check.warnings.length > 6 ? "\n…… 共 " + check.warnings.length + " 项" : "");
    const yes = await askConfirm("保存前检查发现 " + check.warnings.length + " 项警告，是否继续保存？", {
      title: "保存前检查",
      detail: detail,
      confirmText: "继续保存",
      cancelText: "返回处理"
    });
    if (!yes) return;
  }
  await saveFields();
}

async function resetProduct() {
  if (!entry.value || !registry.value) {
    say("当前产品还没有准备好。", "warn");
    return;
  }
  if (readOnly.value) {
    say("当前监管版本已发布，配置只读；请先撤回发布。", "warn");
    return;
  }
  if (saving.value) return;
  const fieldCount = activeFields.value.length;
  const mappingCount = (mappingBody.value.mappings || []).length;
  const detail = [
    "将删除产品族 " + family.value + " 的 " + fieldCount + " 个标准字段。",
    "将清空映射文档 " + (entry.value.data_mapping_ref || "—") + " 的 " + mappingCount + " 条监管字段关联。",
    "字段分组、码值字典、适用风险暴露类型和产品注册信息保留。",
    "该产品族下的业务产品组会一起失去这些字段和映射。",
    mappingDirty.value ? "当前未保存的字段和映射修改也会丢失。" : "",
    "此操作不可撤销；如需保留，请先导出字段和映射备份。"
  ].filter(Boolean).join("\n");
  const yes = await askConfirm("确认重置本产品配置？", {
    title: "重置本产品",
    detail,
    confirmText: "确认重置",
    cancelText: "取消",
    danger: true
  });
  if (!yes) return;
  saving.value = true;
  try {
    const result = await resetProductConfig(family.value, {
      version: version.value,
      entryIndex: entryIndex.value,
      keepGroups: true
    });
    await load();
    if (mappingRef.value && typeof mappingRef.value.resetLocalState === "function") {
      mappingRef.value.resetLocalState();
    }
    mappingDirty.value = false;
    saveSeq.value += 1;
    say(
      "已重置：删除 " + (result.fieldsRemoved || 0) + " 个标准字段，清空 "
      + (result.mappingsRemoved || 0) + " 条映射；字段分组和码值字典已保留。",
      "ok"
    );
  } catch (err) {
    if (err && err.status === 409) {
      conflict.value = err.message || "配置已被其他人更新，请重新加载后再试。";
    } else {
      say(err.message || "重置失败", "danger");
    }
  } finally {
    saving.value = false;
  }
}

function exportLocalMapping() {
  if (mappingRef.value && mappingRef.value.exportMappings) mappingRef.value.exportMappings();
}

function applyAssistantStandardFields(list) {
  if (readOnly.value || !Array.isArray(list) || !list.length) return;
  const standardFor = (item) => {
    const explicit = item.standard_code || item.standardCode || "";
    if (explicit) return explicit;
    const name = String(item.name || "").toLowerCase();
    const label = String(item.label || "").trim();
    const hit = dataStandards.value.find((standard) => (
      (name && String(standard.name || "").toLowerCase() === name)
      || (label && String(standard.label || "").trim() === label)
    ));
    return hit ? hit.standard_code : "";
  };
  let added = 0;
  let updated = 0;
  list.forEach((item) => {
    if (!item) return;
    const name = String(item.name || item.code || "").trim();
    if (!name) return;
    const next = {
      name: name,
      label: item.label || name,
      label_en: item.label_en || item.labelEn || "",
      standard_code: standardFor(item),
      type: item.type || "string",
      group: item.group || "",
      input_mode: item.input_mode || item.inputMode || (item.type === "constant" ? "default" : "manual"),
      default_value: item.default_value || item.defaultValue || "",
      required: !!item.required,
      status: item.status || "ACTIVE",
      description: item.description || item.label || name,
      dictionary: item.dictionary || "",
      enum_values: Array.isArray(item.enum_values) ? item.enum_values : [],
      precision: item.precision == null ? null : item.precision,
      scale: item.scale == null ? null : item.scale,
      format: item.format || "",
      count: 0
    };
    const index = fields.value.findIndex((field) => field.name === name);
    if (index >= 0) {
      fields.value[index] = { ...fields.value[index], ...next, count: fields.value[index].count || 0 };
      updated += 1;
    } else {
      fields.value.push(next);
      added += 1;
    }
  });
  say("已应用助手建议：新增 " + added + " 个、更新 " + updated + " 个标准字段，保存字段时写入。", "info");
}

function applyAssistantGroups(groups) {  if (readOnly.value || !Array.isArray(groups) || !groups.length) return;
  const current = standardGroups.value.map((group) => ({
    id: group.id,
    label: group.label,
    labelEn: group.labelEn || "",
    description: group.description || "",
    order: group.order
  }));
  groups.forEach((group) => {
    const id = group.group_id || group.id;
    if (!id || current.some((item) => item.id === id)) return;
    current.push({
      id,
      label: group.label || id,
      labelEn: group.label_en || group.labelEn || "",
      description: group.description || "",
      order: typeof group.order === "number" ? group.order : 999
    });
  });
  groupEdits.value = current;
  say("已加入 " + groups.length + " 个标准字段分组建议，保存字段时写入。", "info");
}

function applyAssistantDictionaries(list) {
  if (readOnly.value || !Array.isArray(list) || !list.length) return;
  const next = (dictionaries.value || []).slice();
  let added = 0;
  let updated = 0;
  list.forEach((item) => {
    if (!item) return;
    const code = item.dict_code || item.code || "";
    if (!code) return;
    const items = (item.items || [])
      .filter((row) => row && (row.item_code || row.code))
      .map((row) => ({
        item_code: row.item_code || row.code,
        item_name: row.item_name || row.name || row.item_code || row.code,
        item_name_en: row.item_name_en || row.itemNameEn || row.item_code || row.code,
        status: row.status || "ACTIVE"
      }));
    const normalized = {
      dict_code: code,
      dict_name: item.dict_name || item.name || code,
      dict_name_en: item.dict_name_en || item.dictNameEn || item.dict_name || item.name || code,
      description: item.description || "",
      status: "ACTIVE",
      items
    };
    const index = next.findIndex((dict) => (dict.dict_code || dict.code) === code);
    if (index >= 0) {
      const existingItems = Array.isArray(next[index].items) ? next[index].items.slice() : [];
      items.forEach((item) => {
        if (!existingItems.some((row) => (row.item_code || row.code) === item.item_code)) existingItems.push(item);
      });
      next[index] = Object.assign({}, next[index], normalized, {
        items: existingItems.length ? existingItems : (next[index].items || [])
      });
      updated += 1;
    } else {
      next.push(normalized);
      added += 1;
    }
  });
  dictionaries.value = next;
  say("已应用字典建议：新增 " + added + " 个、更新 " + updated + " 个，保存字段时写入。", "info");
}

function applyAssistantFields(list) {
  if (readOnly.value) return;
  const groupIds = new Set(standardGroups.value.map((group) => group.id));
  const fallbackGroup = standardGroups.value[0] ? standardGroups.value[0].id : "PRODUCT_TRANSACTION";
  (list || []).forEach((item) => {
    if (!item || !item.name) return;
    const group = groupIds.has(item.group) ? item.group : fallbackGroup;
    const next = {
      name: item.name,
      label: item.label || item.name,
      labelEn: item.labelEn || "",
      label_en: item.labelEn || "",
      type: item.type || "string",
      input_mode: item.inputMode === "default" ? "default" : "manual",
      group: group,
      required: !!item.required,
      status: "ACTIVE",
      unit: "",
      precision: null,
      scale: null,
      format: "",
      default_value: item.defaultValue || "",
      description: item.description || item.label || item.name,
      description_en: "",
      dictionary: item.dictionary || "",
      enum_values: Array.isArray(item.enumValues) ? item.enumValues : [],
      source_hint: item.sourceHint || item.name,
      aliases: Array.isArray(item.aliases) ? item.aliases : []
    };
    const index = fields.value.findIndex((field) => field.name === item.name);
    if (index >= 0) fields.value[index] = Object.assign({}, fields.value[index], next);
    else fields.value.push(Object.assign({ count: 0 }, next));
  });
  say("已应用 " + (list || []).length + " 个标准字段建议，请保存字段。", "info");
}

function assistantDraft() {
  return {
    standardFields: fields.value
      .filter((field) => !field.deleted)
      .map((field) => ({
        name: field.name,
        label: field.label || field.name,
        labelEn: field.labelEn || field.label_en || "",
        group: field.group,
        type: field.type || "string",
        inputMode: field.input_mode || (field.type === "constant" ? "default" : "manual"),
        defaultValue: field.default_value || "",
        required: !!field.required,
        dictionary: field.dictionary || "",
        enumValues: Array.isArray(field.enum_values) ? field.enum_values : [],
        description: field.description || field.label || field.name
      })),
    mappings: mappingRef.value && mappingRef.value.draftMappings
      ? mappingRef.value.draftMappings()
      : (mappingBody.value.mappings || []).map((item) => ({
        targetField: item.target_field,
        sourceField: item.source_field,
        mappingType: item.transform && item.transform.type === "constant"
          ? "constant"
          : (item.transform && item.transform.parameters && item.transform.parameters.mappingType) || "direct",
        defaultValue: item.transform && item.transform.type === "constant"
          ? String((item.transform.parameters || {}).value ?? "")
          : ""
      })),
    dirty: mappingDirty.value
  };
}

async function ensureMappingReady() {
  fieldPane.value = "mapping";
  mappingVisited.value = true;
  active.value = "fields";
  await nextTick();
  for (let i = 0; i < 60; i += 1) {
    if (mappingRef.value && (!mappingRef.value.isReady || mappingRef.value.isReady())) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return !!mappingRef.value;
}

async function applyAssistantMappings(list) {
  if (readOnly.value || !(list || []).length) return;
  const ready = await ensureMappingReady();
  if (ready && mappingRef.value && mappingRef.value.applyMappingsProposal) {
    mappingRef.value.applyMappingsProposal(list);
    say("已应用 " + list.length + " 条映射建议，请保存映射。", "info");
  } else {
    say("字段映射面板还没有就绪，请切换到「字段映射」后重试。", "warn");
  }
}

async function reloadMapping() {
  const yes = await askConfirm("重新加载会丢弃当前未保存的字段映射修改，确定继续？", {
    title: "重新加载映射",
    confirmText: "重新加载",
    danger: true
  });
  if (!yes) return;
  conflict.value = "";
  await load();
}

function focusFieldInMapping(field) {
  if (!field || !field.count) return;
  // 页签切换会按 route key 重挂工作台，过滤条件随 route.query 传过去。
  fieldPane.value = "mapping";
  mappingVisited.value = true;
  active.value = "fields";
  router.replace({
    name: "product-workbench",
    params: { family: family.value, module: "fields" },
    query: {
      entry: String(entryIndex.value),
      jurisdiction: jurisdiction.value,
      version: version.value,
      pane: "mapping",
      source: field.name
    }
  });
}

function openExposureConfig() {
  router.push("/exposure-config");
}

function syncPaneFromRoute() {
  // 兼容旧链接 ?pane=fields：打开字段库抽屉，主区域仍是统一映射工作台。
  if (String(route.query.pane || "") === "fields") fieldLibraryOpen.value = true;
  fieldPane.value = "mapping";
  mappingVisited.value = true;
}

watch(
  () => [route.params.module, route.query.pane],
  () => {
    active.value = moduleKey.value;
    syncPaneFromRoute();
    if (String(route.params.module || "") === "exposure") exposureOpen.value = true;
  }
);

onMounted(async () => {
  await nextTick();
  await load();
  syncPaneFromRoute();
  if (String(route.params.module || "") === "exposure") exposureOpen.value = true;
});

onBeforeRouteLeave(async (to, from) => {
  // 同页签切换（module 参数变化）已由 switchModule 处理；面包屑直接改地址时仍要确认范围修改。
  if (to.name === from.name) {
    if (exposureOpen.value) {
      if (!(await confirmDiscardExposure())) return false;
      exposureOpen.value = false;
    }
    return true;
  }
  if (bypassLeaveGuard) {
    bypassLeaveGuard = false;
    return true;
  }
  if (!(await confirmDiscardExposure())) return false;
  if (!mappingDirty.value) return true;
  return askConfirm("字段映射还有未保存的修改，离开后这些修改会丢失。", {
    title: "离开字段映射",
    confirmText: "离开",
    cancelText: "继续编辑"
  });
});
</script>

<template>
  <RuleConfigShell class="pws-shell" :class="{ 'pws-shell-fields': moduleKey === 'fields', 'has-mapping': !!mappingMeta }">
    <div v-if="moduleKey === 'fields'" class="pws-crumb-bar">
      <PagePath leaf="标准字段与映射" :leaf-parent="productInfoPath" />
    </div>
    <div class="pws-top">
      <button type="button" class="btn sm" @click="backToList">← 返回产品管理</button>
      <span class="spacer"></span>
      <span class="dim" style="font-size: 12px">当前版本 <span class="pg-code-sm">{{ version }}</span></span>
    </div>

    <div v-if="loading" class="loading"><span class="spin"></span>正在读取产品配置</div>
    <div v-else-if="error" class="notice danger">{{ error }}</div>

    <template v-else-if="entry">
      <div class="pws-prodhead">
        <div class="pws-head-main">
          <div class="pws-head-title">
            <h1>{{ meta.name }}</h1>
            <span class="pws-tag blue">{{ entry.product_family }}</span>
            <StatusChip :tone="statusTone" :label="status.label" />
          </div>
          <div class="pws-subline">
            <span class="mono">{{ entry.data_mapping_ref }} v{{ entry.data_mapping_version || mappingBody.version || "—" }}</span>
            <span v-if="mappingBody.source_system">{{ mappingBody.source_system }}</span>
            <span>映射 {{ scopedMappingCoverage.mapped }} / {{ scopedMappingCoverage.required }}，{{ scopedMappingCoverage.pct }}%</span>
            <span>规则 {{ ruleSets.classification_rule_ref || "—" }} / {{ ruleSets.risk_weight_rule_ref || "—" }}</span>
          </div>
        </div>
        <MetricStrip class="pws-header-metrics" :items="headerMetrics" />
      </div>

      <nav class="pws-modtabs">
        <button
          v-for="item in MODULES"
          :key="item.key"
          type="button"
          :class="{ on: moduleKey === item.key }"
          @click="switchModule(item.key)"
        >{{ item.label }}</button>
        <span class="spacer"></span>
        <button type="button" class="btn sm" @click="openExposureConfig">在敞口划分查看规则</button>
      </nav>

      <p v-if="notice.text" class="notice" :class="notice.kind">{{ notice.text }}</p>
      <p v-if="readOnly" class="notice warn">
        当前监管版本已发布，产品配置和字段映射只读。要修改请先撤回发布。
        <button v-if="currentVersion" type="button" class="btn sm" @click="router.push('/versions/' + currentVersion.id + '/workbench')">去撤回发布</button>
      </p>
      <div v-if="conflict" class="notice danger">
        {{ conflict }}
        <button type="button" class="btn sm" @click="exportLocalMapping">导出当前映射</button>
        <button type="button" class="btn sm" @click="reloadMapping">重新加载</button>
      </div>

      <section v-show="moduleKey === 'info'" class="pws-module">
        <div class="panel">
          <div class="panel-head">
            <h3>产品组信息</h3>
            <span class="spacer"></span>
            <span class="dim" style="font-size: 11.5px">保存写入产品规则注册</span>
            <button type="button" class="btn sm primary" :disabled="saving || readOnly" @click="saveInfo">{{ saving ? "保存中" : "保存产品组信息" }}</button>
          </div>
          <div class="panel-body">
            <div class="pws-formgrid">
              <label>产品族<input :value="entry.product_family" type="text" disabled /></label>
              <label>映射配置<input :value="entry.data_mapping_ref" type="text" disabled /></label>
              <label>映射版本<input v-model="infoForm.mappingVersion" type="text" /></label>
              <label>目标画像引用<input v-model="infoForm.targetProfileRef" type="text" placeholder="例如 LOAN" /></label>
              <label>适用产品代码数<input :value="(entry.product_codes || []).length" type="text" disabled /></label>
              <label class="wide">备注<textarea v-model="infoForm.note" rows="2"></textarea></label>
              <label class="wide">适用产品代码（每行一个）<textarea v-model="infoForm.codesText" rows="3"></textarea></label>

              <div v-if="businessGroups.length" class="wide pws-groups">
                <div class="pws-group-head">
                  <b>业务产品组</b>
                  <span class="mini">标准字段和字段映射继承产品族；覆盖情况按业务产品组统计</span>
                </div>
                <div class="pws-group-grid">
                  <div v-for="group in businessGroups" :key="group.code" class="pws-group-card">
                    <div class="pws-group-title"><span class="mono">{{ group.code }}</span></div>
                    <div class="pws-group-members" :title="group.members.join('、')">
                      成员产品代码 {{ group.members.length }} 个 · 映射 {{ group.mappingRef || "—" }}
                    </div>
                    <div class="pws-group-coverage" :class="{ warn: group.coveragePct != null && group.coveragePct < 100 }">
                      {{ group.coveragePct == null ? "映射覆盖待计算" : "规则输入映射 " + group.coveredTargets + " / " + group.requiredTargets + "（" + group.coveragePct + "%）" }}
                    </div>
                  </div>
                </div>
              </div>

              <div class="wide pws-publish">
                <div class="pws-pubhead">
                  <b>配置检查</b>
                  <span class="tag" :class="failedChecks ? 'amber' : 'green'">{{ failedChecks ? failedChecks + " 项未通过" : "全部通过" }}</span>
                </div>
                <div class="pws-checklist">
                  <div v-for="check in configChecks" :key="check.label" :class="check.ok ? 'ok' : 'bad'">
                    {{ check.ok ? "✓" : "✗" }} {{ check.label }}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section v-show="moduleKey === 'fields'" class="pws-module pws-module-unified">
        <div class="pws-unified-head">
          <button type="button" class="pws-workspace-back" title="返回产品配置工作台" @click="switchModule('info')">← 产品配置</button>
          <div class="pws-unified-title">
            <h3>{{ family }} · {{ version }}</h3>
            <span>标准字段与映射</span>
          </div>
          <span class="spacer"></span>
          <button type="button" class="btn sm" @click="exportFields">导出字段</button>
          <button type="button" class="btn sm" :disabled="readOnly" @click="openFieldCreate">＋ 新建字段</button>
          <button type="button" class="btn sm primary" :disabled="saving || readOnly" @click="saveAllFieldsAndMappings">{{ saving ? "校验并保存" : "校验并保存" }}</button>
        </div>
        <div v-if="!mappingMeta" class="notice warn">这个产品组还没有字段映射文档。可以先在字段库维护标准字段，或检查产品注册。</div>
        <FieldMappingWorkbench
          v-else-if="mappingVisited"
          ref="mappingRef"
          :meta="mappingMeta"
          :document="mappingBody"
          :docs="docs"
          :standard-fields="activeFields"
          :standard-field-groups="standardGroups"
          :data-standards="dataStandards"
          :scope-classes="selectedClasses"
          :scope-class-labels="scopeClassLabels"
          :scope-fields="scopedFieldNames"
          :scope-field-defs="serverScopeFields"
          :scope-by-class="scopeByClass"
          :scope-required-by-class="scopeRequiredByClass"
          :scope-field-defs-by-class="scopeFieldDefsByClass"
          :scope-class-state="scopeClassState"
          :required-fields="overlayFieldNames"
          :dictionaries="dictionaries"
          :read-only="readOnly"
          :saving="saving"
          :workspace-title="family + ' · ' + version"
          :version="version"
          :family="family"
          :entry-index="entryIndex"
          :jurisdiction="jurisdiction"
          @save="saveMapping"
          @edit-scope="openExposureDrawer"
          @update:dirty="mappingDirty = $event"
          @create-source="openFieldCreate"
          @edit-source="openFieldEdit"
          @open-field-library="fieldLibraryOpen = true"
          @open-assistant="groupWizardOpen = true"
          @back="switchModule('info')"
          @save-all="saveAllFieldsAndMappings"
          @export-fields="exportFields"
          @reload-scope="reloadClassScopes"
          @apply-standard-fields="applyAssistantStandardFields"
          @apply-dictionaries="applyAssistantDictionaries"
          @remove-sources="applyRemoveSources"
          @update-sources="applyFieldPatch"
          @reset-product="resetProduct"
          @open-standards="standardsOpen = true"
        />
      </section>

      <StandardFieldLibraryDrawer
        :open="fieldLibraryOpen"
        :fields="activeFields"
        :groups="standardGroups"
        :dictionaries="dictionaries"
        :standards="dataStandards"
        :read-only="readOnly"
        :saving="saving"
        @close="fieldLibraryOpen = false"
        @create="openFieldCreate"
        @edit="openFieldEdit"
        @copy="copyField"
        @remove="removeField"
        @remove-many="removeFields"
        @manage-groups="openGroupEditor"
        @manage-dictionaries="openDictionaries"
        @import="fieldImportOpen = true"
        @export="exportFields"
        @save="saveFields"
      />
      <Drawer :open="standardsOpen" wide title="数据标准" @close="standardsOpen = false">
        <p class="hint" style="margin-bottom: 10px">
          数据标准是字段语义、值类型、字典和缺失策略的唯一来源。标准字段通过「数据标准」下拉引用，保存时继承类型和字典。
        </p>
        <div v-if="!dataStandards.length" class="notice warn">当前监管版本还没有数据标准文档。</div>
        <div v-else class="table-wrap">
          <table class="tbl compact">
            <thead>
              <tr>
                <th>数据标准</th>
                <th>中文名</th>
                <th style="width: 90px">值类型</th>
                <th>字典 / 枚举</th>
                <th style="width: 70px">状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="standard in dataStandards" :key="standard.standard_code">
                <td>
                  <div class="mono">{{ standard.standard_code }}</div>
                  <div class="dim" style="font-size: 10px">{{ standard.name || "" }}</div>
                </td>
                <td>{{ standard.label }}</td>
                <td><span class="tag">{{ standard.value_type }}</span></td>
                <td>
                  <span v-if="standard.domain && standard.domain.dictionary" class="tag blue">{{ standard.domain.dictionary }}</span>
                  <span v-else-if="standard.domain && (standard.domain.options || []).length" class="dim">{{ (standard.domain.options || []).length }} 个枚举值</span>
                  <span v-else class="dim">—</span>
                </td>
                <td><span class="tag" :class="standard.status === 'DISABLED' ? '' : 'green'">{{ standard.status === "DISABLED" ? "停用" : "启用" }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </Drawer>
      <Drawer :open="fieldImportOpen" wide title="批量导入标准字段" @close="fieldImportOpen = false; fieldImportPreview = []">
        <div class="pws-import">
          <div class="pws-import-head">
            <b>批量导入标准字段</b>
            <span class="mini">列顺序：字段编码, 中文名, 英文名, 类型, 分组编码, 必填, 单位, 精度, 小数位, 格式, 字典编码, 临时枚举, 中文说明, 英文说明, 来源列名, 别名, 状态, 输入方式(manual/default), 默认值</span>
          </div>
          <textarea v-model="fieldImportText" rows="6" placeholder="CUST_NO,客户号,Customer No,string,OBLIGOR_PROFILE,true,,,,,CUST_TYPE,,,,,,"></textarea>
          <p class="hint">临时枚举写 CODE=名称，多个用分号分隔；别名用分号分隔。导入先解析，逐行显示错误，确认后只写入没有错误的行。</p>
          <div class="pws-import-acts">
            <button type="button" class="btn sm" @click="fieldImportOpen = false; fieldImportPreview = []">取消</button>
            <button type="button" class="btn sm" @click="applyFieldImport">解析预览</button>
            <button type="button" class="btn sm primary" :disabled="!fieldImportPreview.some((row) => !row.errors.length)" @click="confirmFieldImport">确认导入</button>
          </div>
          <div v-if="fieldImportPreview.length" class="table-wrap" style="margin-top: 10px">
            <table class="tbl compact">
              <thead><tr><th style="width: 54px">行号</th><th>字段编码</th><th>中文名</th><th>英文名</th><th>错误</th></tr></thead>
              <tbody>
                <tr v-for="row in fieldImportPreview" :key="row.line" :class="{ 'row-bad': row.errors.length }">
                  <td class="num">{{ row.line }}</td>
                  <td class="mono small">{{ row.field.name }}</td>
                  <td>{{ row.field.label }}</td>
                  <td>{{ row.field.labelEn || "—" }}</td>
                  <td><span v-if="row.errors.length" class="tag danger">{{ row.errors.join("；") }}</span><span v-else class="tag green">可导入</span></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </Drawer>
      <StandardFieldDrawer
        :open="fieldEditorOpen"
        :field="fieldDraft"
        :original-name="editingFieldName"
        :groups="standardGroups"
        :dictionaries="dictionaries"
        :standards="dataStandards"
        :existing-names="fields.map((field) => field.name)"
        @close="closeFieldEditor"
        @save="handleFieldSave"
        @dictionaries="openDictionaries"
      />
      <FieldGroupDrawer
        :open="groupEditorOpen"
        :groups="groupEditorGroups"
        @close="groupEditorOpen = false"
        @save="handleGroupSave"
      />
      <DictionaryManagerDrawer
        :open="dictionaryOpen"
        :registry="registry"
        :dictionaries="dictionaries"
        :fields="activeFields"
        @close="dictionaryOpen = false"
        @saved="handleDictionariesSaved"
      />
      <ProductGroupWizard
        :open="groupWizardOpen"
        :family="family"
        :entry-index="entryIndex"
        :version="version"
        :read-only="readOnly"
        :saving="saving"
        :save-seq="saveSeq"
        :known-dictionaries="knownDictionaryCodes"
        :exposure-classes="selectedClasses"
        :get-draft="assistantDraft"
        @close="groupWizardOpen = false"
        @apply-fields="applyAssistantFields"
        @apply-mappings="applyAssistantMappings"
        @apply-groups="applyAssistantGroups"
        @apply-dictionaries="applyAssistantDictionaries"
        @save-all="saveAllFieldsAndMappings"
      />

      <Drawer :open="exposureOpen" wide title="适用风险暴露类型" @close="closeExposureDrawer">
        <div class="panel pws-exposure-panel">
          <div class="panel-head">
            <span class="tag">{{ selectedClasses.length }} 个已选</span>
            <span v-if="exposureDirty && !readOnly" class="tag amber">有未保存修改</span>
            <span v-if="overlayAutoAdded && !readOnly" class="tag amber">已自动补选全局覆盖层类型，请保存</span>
            <span class="spacer"></span>
            <span class="dim" style="font-size: 11.5px">选择结果决定字段映射的监管目标字段范围</span>
          </div>
          <div class="panel-body">
            <p v-if="readOnly" class="notice warn">当前监管版本已发布，适用风险暴露类型只读。要修改请先到监管规则维护工作台撤回发布。</p>
            <div class="notice info">
              <span class="ni">i</span>
              <div>只显示分类规则和权重规则实际引用到的字段。选中的暴露类型越多，字段映射需要覆盖的监管目标字段越多。</div>
            </div>
            <div v-if="overlayClassCodes.length" class="notice warn">
              <span class="ni">!</span>
              <div>全局覆盖层涉及的暴露类型（{{ overlayClassText }}）默认必选且不能取消；这些类型及其通用覆盖规则引用的字段都会进入字段映射范围。</div>
            </div>

            <div class="pws-exp-toolbar">
              <input v-model="classSearch" class="pws-search" type="search" placeholder="搜索暴露类型编码 / 名称 / 业务分支" />
              <label class="pws-inline-check"><input v-model="showSelectedOnly" type="checkbox" /> 只看已选</label>
              <button type="button" class="btn sm" :disabled="readOnly" @click="toggleAllCandidates">全选</button>
              <button type="button" class="btn sm" :disabled="readOnly" @click="clearCandidates">清空</button>
              <span class="spacer"></span>
              <span class="dim" style="font-size: 11px">
                分类节点 {{ scopeStats.cls }} · 权重节点 {{ scopeStats.rw }} · 涉及字段 {{ scopeStats.fields }} · 必填字段 {{ scopeStats.required }}
              </span>
            </div>

            <div class="table-wrap">
              <table class="tbl compact">
                <thead>
                  <tr>
                    <th style="width: 42px"></th>
                    <th>暴露类型</th>
                    <th style="width: 190px">业务分支</th>
                    <th class="num" style="width: 86px">分类节点</th>
                    <th class="num" style="width: 86px">权重节点</th>
                    <th class="num" style="width: 86px">涉及字段</th>
                    <th class="num" style="width: 86px">必填字段</th>
                    <th style="width: 150px">规则</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="item in filteredCandidates"
                    :key="item.code"
                    class="pws-exp-row"
                    :class="{ 'pws-exp-row-on': item.selected, 'pws-exp-row-locked': item.locked }"
                    :title="item.locked ? '全局覆盖层涉及的暴露类型，必须纳入适用风险暴露类型' : ''"
                    @click="toggleCandidate(item.code)"
                  >
                    <td><input type="checkbox" :checked="item.selected" :disabled="item.locked || readOnly" @click.stop @change="toggleCandidate(item.code)" /></td>
                    <td>
                      <b>{{ item.label }}</b>
                      <span v-if="item.locked" class="tag amber" style="margin-left: 6px">全局覆盖层 · 必选</span>
                      <div class="mono dim" style="font-size: 10.5px">{{ item.code }}</div>
                    </td>
                    <td>{{ item.lane }}</td>
                    <td class="num">{{ item.clsCount }}</td>
                    <td class="num">{{ item.rwCount }}</td>
                    <td class="num">{{ item.fieldCount }}</td>
                    <td class="num">{{ item.requiredCount }}</td>
                    <td>
                      <span class="tag" :class="item.clsCount ? 'green' : 'danger'">分类 {{ item.clsCount ? "有" : "缺" }}</span>
                      <span class="tag" :class="item.rwCount ? 'green' : 'danger'">权重 {{ item.rwCount ? "有" : "缺" }}</span>
                    </td>
                  </tr>
                </tbody>
              </table>
              <p v-if="!filteredCandidates.length" class="dim" style="padding: 16px">
                {{ showSelectedOnly ? "还没有已选的暴露类型。" : "没有匹配的暴露类型。" }}
              </p>
            </div>

            <div class="wide pws-publish" style="margin-top: 12px">
              <div class="pws-pubhead">
                <b>范围检查</b>
                <span class="tag" :class="failedExposureChecks ? 'amber' : 'green'">{{ failedExposureChecks ? failedExposureChecks + " 项待处理" : "通过" }}</span>
              </div>
              <div class="pws-checklist">
                <div v-for="check in exposureChecks" :key="check.label" :class="check.ok ? 'ok' : 'bad'">
                  {{ check.ok ? "✓" : "✗" }} {{ check.label }}
                </div>
              </div>
            </div>
          </div>
        </div>
        <template #footer>
          <button type="button" class="btn" @click="closeExposureDrawer">取消</button>
          <button type="button" class="btn primary" :disabled="saving || readOnly || !exposureDirty" @click="saveExposureAndClose">
            {{ saving ? "保存中" : "保存适用风险暴露类型" }}
          </button>
        </template>
      </Drawer>

      <section v-show="moduleKey === 'rules'" class="pws-module">
        <div class="panel">
          <div class="panel-head">
            <h3>产品规则预览</h3>
            <span class="tag">{{ selectedClasses.length }} 类 · 分类 {{ scopedNodeCounts.cls }} / 权重 {{ scopedNodeCounts.rw }} 节点</span>
            <span class="spacer"></span>
            <span class="dim" style="font-size: 11.5px">只展示当前产品候选暴露类型触达的规则</span>
            <button type="button" class="btn sm" @click="exportProductRules">导出产品规则清单</button>
          </div>
          <div class="panel-body">
            <div class="pws-rule-overview">
              <div v-for="item in ruleOverview" :key="item.label" class="pws-ov">
                <span class="k">{{ item.label }}</span>
                <b>{{ item.value }}</b>
                <span class="s">{{ item.sub }}</span>
              </div>
            </div>
            <ExposureOverview
              embedded
              :classification="classDoc"
              :weight="weightDoc"
              :tables="tables"
              :lists="lists"
              :docs="docs"
              :jurisdiction="jurisdiction"
              :version="version"
              :scope-classes="selectedClasses"
            />
          </div>
        </div>
      </section>
    </template>
  </RuleConfigShell>
</template>

<style scoped>
.pws-subline > span + span {
  padding-left: 9px;
  border-left: 1px solid var(--border);
}
</style>

<script setup>
import { computed } from "vue";
import { DECISION_OPTIONS, decisionLabel, decisionTone } from "./workbench";
import DecisionRowEditor from "./DecisionRowEditor.vue";

const props = defineProps({
  rows: { type: Array, default: () => [] },
  counts: { type: Object, default: () => ({}) },
  tab: { type: String, default: "overview" },
  decisionFilter: { type: String, default: "all" },
  onlyRequired: { type: Boolean, default: false },
  typeFilter: { type: String, default: "" },
  search: { type: String, default: "" },
  typeOptions: { type: Array, default: () => [] },
  newDictionaries: { type: Array, default: () => [] },
  missingItems: { type: Array, default: () => [] },
  hasProposal: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  expandedTarget: { type: String, default: "" }
});
const emit = defineEmits([
  "update:tab", "update:decisionFilter", "update:onlyRequired", "update:typeFilter", "update:search",
  "toggle-select", "update-row", "revert-row", "ask-assistant", "toggle-expand", "generate", "locate"
]);

const tabs = computed(() => ([
  { key: "overview", label: "决策总览", count: props.rows.length },
  { key: "fields", label: "标准字段", count: standardFields.value.length },
  { key: "dictionaries", label: "字典", count: dictionaries.value.length },
  { key: "rules", label: "规则用途", count: ruleRows.value.length },
  { key: "manual", label: "待人工", count: manualRows.value.length }
]));

const keyword = computed(() => String(props.search || "").trim().toLowerCase());

const visibleRows = computed(() => props.rows.filter((row) => {
  if (props.onlyRequired && !row.required) return false;
  if (props.typeFilter && row.type !== props.typeFilter) return false;
  if (props.decisionFilter !== "all" && row.decisionType !== props.decisionFilter) return false;
  if (!keyword.value) return true;
  const hay = [
    row.targetField, row.label, row.type, row.rationale,
    ...(row.rules || []).map((rule) => [rule.code, rule.category, rule.description, rule.whenText, rule.article].join(" "))
  ].join(" ").toLowerCase();
  return hay.includes(keyword.value);
}));

const standardFields = computed(() => {
  const map = new Map();
  props.rows.forEach((row) => {
    if (!["reuse", "create"].includes(row.decisionType) || !row.standardField || !row.standardField.name) return;
    const name = row.standardField.name;
    if (!map.has(name)) {
      map.set(name, {
        name,
        label: row.standardField.label || name,
        type: row.standardField.type || row.type,
        group: row.standardField.group || "",
        dictionary: row.dictionary ? row.dictionary.dict_code : "",
        defaultValue: row.defaultValue || "",
        confidence: row.confidence,
        newField: row.decisionType === "create",
        targets: []
      });
    }
    map.get(name).targets.push({ targetField: row.targetField, label: row.label });
  });
  return Array.from(map.values());
});

const dictionaries = computed(() => {
  const map = new Map();
  const add = (code, name, items, isNew, target) => {
    if (!code) return;
    if (!map.has(code)) map.set(code, { code, name: name || code, items: items || [], isNew: !!isNew, targets: [] });
    const entry = map.get(code);
    if (items && items.length && !(entry.items || []).length) entry.items = items;
    if (target && !entry.targets.some((item) => item.targetField === target.targetField)) entry.targets.push(target);
  };
  (props.newDictionaries || []).forEach((dict) => {
    add(dict.dict_code, dict.dict_name, dict.items, true);
  });
  props.rows.forEach((row) => {
    if (!row.dictionary || !row.dictionary.dict_code) return;
    add(row.dictionary.dict_code, row.dictionary.dict_name, row.dictionary.items, false, { targetField: row.targetField, label: row.label });
  });
  return Array.from(map.values());
});

const ruleRows = computed(() => props.rows.filter((row) => (row.rules || []).length > 0));
const manualRows = computed(() => props.rows.filter((row) => row.decisionType === "manual" || row.decisionType === "missing"));

function toggle(row) {
  emit("toggle-expand", row.targetField);
}
function selectTab(key) {
  if (key !== props.tab) emit("update:tab", key);
}
function locate(targetField) {
  emit("locate", targetField);
}
function update(typeAndTarget, change) {
  emit("update-row", typeAndTarget, change);
}
function filteredLabel() {
  if (!props.rows.length) return "";
  return "显示 " + visibleRows.value.length + " / " + props.rows.length;
}
function ruleSummary(row) {
  const rules = row.rules || [];
  if (!rules.length) return "—";
  return rules.slice(0, 2);
}
function configText(row) {
  if (row.decisionType === "reuse" || row.decisionType === "create") {
    return row.standardField && row.standardField.name ? "标准字段 " + row.standardField.name : "未选择标准字段";
  }
  if (row.decisionType === "default") return "默认值 " + (row.defaultValue || "（空）");
  if (row.decisionType === "system") return "系统派生";
  if (row.decisionType === "skip") return "本组不处理";
  return "待人工确认";
}
function configSub(row) {
  if (row.decisionType === "reuse" || row.decisionType === "create") {
    const dictionary = row.dictionary && row.dictionary.dict_code ? "字典 " + row.dictionary.dict_code : "不绑定字典";
    return row.defaultValue ? dictionary + " · 源值为空时默认 " + row.defaultValue : dictionary;
  }
  if (row.decisionType === "default") return "不建标准字段";
  if (row.decisionType === "system") return "不建标准字段";
  return "";
}
</script>

<template>
  <section class="wzw">
    <div class="wzw-tabs" role="tablist" aria-label="决策视图">
      <button
        v-for="item in tabs"
        :key="item.key"
        type="button"
        role="tab"
        :aria-selected="tab === item.key"
        :class="{ on: tab === item.key }"
        @click="selectTab(item.key)"
      >{{ item.label }} <em>{{ item.count }}</em></button>
    </div>

    <div class="wzw-filters">
      <label class="wzw-check">
        <input type="checkbox" :checked="onlyRequired" @change="emit('update:onlyRequired', $event.target.checked)">
        仅看必填
      </label>
      <select :value="typeFilter" aria-label="字段类型" @change="emit('update:typeFilter', $event.target.value)">
        <option value="">全部类型</option>
        <option v-for="type in typeOptions" :key="type.value" :value="type.value">{{ type.label }}</option>
      </select>
      <div class="wzw-search">
        <span aria-hidden="true">⌕</span>
        <input :value="search" type="search" placeholder="搜索字段、中文名或规则" @input="emit('update:search', $event.target.value)">
      </div>
      <span class="wzw-count">{{ filteredLabel() }}</span>
      <button
        v-if="onlyRequired || typeFilter || search || decisionFilter !== 'all'"
        type="button"
        class="wzw-clear"
        @click="emit('update:onlyRequired', false); emit('update:typeFilter', ''); emit('update:search', ''); emit('update:decisionFilter', 'all')"
      >清除</button>
    </div>

    <div v-if="loading && !hasProposal" class="wzw-empty">
      <div class="wzw-empty-title">正在生成本组建议…</div>
      <div>会读取本组监管字段画像、规则用途、已有标准字段和字典。</div>
    </div>
    <div v-else-if="!hasProposal" class="wzw-empty">
      <div class="wzw-empty-title">本组尚未生成配置建议</div>
      <div>先生成建议，再逐项调整处理方式、标准字段、字典与映射。</div>
      <button type="button" class="wz-btn primary" :disabled="readOnly || loading" @click="emit('generate')">生成本组建议</button>
    </div>

    <template v-else>
      <div v-if="tab === 'overview'" class="wzw-table-box">
        <table class="wzw-table">
          <thead>
            <tr>
              <th class="wzw-col-check"></th>
              <th>监管字段与类型</th>
              <th class="wzw-col-rule">规则用途</th>
              <th class="wzw-col-decision">处理决策</th>
              <th>标准字段 / 映射配置</th>
              <th class="wzw-col-conf">置信度</th>
              <th class="wzw-col-more"></th>
            </tr>
          </thead>
          <tbody>
            <template v-for="row in visibleRows" :key="row.targetField">
              <tr class="wzw-row" :class="{ expanded: expandedTarget === row.targetField, edited: row.edited }" :data-row-target="row.targetField" @click="toggle(row)">
                <td class="wzw-col-check" @click.stop>
                  <input
                    type="checkbox"
                    :checked="row.selected"
                    :disabled="readOnly || row.decisionType === 'system'"
                    :aria-label="'选择字段 ' + row.targetField"
                    @change="emit('toggle-select', row.targetField)"
                  >
                </td>
                <td>
                  <div class="wzw-field">
                    <span class="mono wzw-code">{{ row.targetField }}</span>
                    <span v-if="row.required" class="wzw-req">必填</span>
                    <span v-if="row.decisionType === 'system'" class="wzw-calc">系统计算</span>
                    <span v-if="row.edited" class="wzw-edited">已修改</span>
                  </div>
                  <div class="wzw-name">{{ row.label }}</div>
                  <div class="wzw-type">{{ row.typeLabel }}<template v-if="(row.enumValues || []).length"> · {{ row.enumValues.length }} 个取值</template></div>
                </td>
                <td class="wzw-col-rule">
                  <div v-if="(row.rules || []).length" class="wzw-rules">
                    <div v-for="rule in ruleSummary(row)" :key="rule.code + rule.description" class="wzw-rule">
                      <span class="mono">{{ rule.code }}</span>
                      <span class="wzw-rule-cat">{{ rule.category }}</span>
                    </div>
                    <button v-if="row.rules.length > 2" type="button" class="wzw-more-rules" @click.stop="toggle(row)">+{{ row.rules.length - 2 }}</button>
                  </div>
                  <span v-else class="wzw-dim">—</span>
                </td>
                <td class="wzw-col-decision" @click.stop>
                  <select
                    class="wzw-decision"
                    :class="decisionTone(row.decisionType)"
                    :value="row.decisionType"
                    :disabled="readOnly || row.decisionType === 'system'"
                    :aria-label="row.targetField + ' 的处理决策'"
                    @change="update(row.targetField, { decisionType: $event.target.value })"
                  >
                    <option v-for="option in DECISION_OPTIONS" :key="option.value" :value="option.value">{{ option.label }}</option>
                  </select>
                </td>
                <td>
                  <div class="wzw-config">
                    <span class="wzw-config-main">
                      <span v-if="row.decisionType === 'reuse' || row.decisionType === 'create'" class="wzw-config-label">标准字段</span>
                      <span v-else-if="row.decisionType === 'default'" class="wzw-config-label">默认值</span>
                      <code v-if="row.decisionType === 'reuse' || row.decisionType === 'create'">{{ row.standardField ? row.standardField.name : "—" }}</code>
                      <code v-else-if="row.decisionType === 'default'">{{ row.defaultValue || "（空）" }}</code>
                      <span v-else class="wzw-config-text">{{ configText(row) }}</span>
                    </span>
                    <span class="wzw-config-sub">{{ configSub(row) }}</span>
                  </div>
                </td>
                <td class="wzw-col-conf"><span class="wzw-conf" :class="{ low: row.confidence < 70 }">{{ row.confidence }}%</span></td>
                <td class="wzw-col-more">
                  <button type="button" class="wzw-chev" :aria-expanded="expandedTarget === row.targetField" @click.stop="toggle(row)">
                    {{ expandedTarget === row.targetField ? "▾" : "›" }}
                  </button>
                </td>
              </tr>
              <tr v-if="expandedTarget === row.targetField" class="wzw-detail">
                <td colspan="7">
                  <DecisionRowEditor
                    :row="row"
                    :read-only="readOnly"
                    @update="update"
                    @revert="emit('revert-row', $event)"
                    @ask-assistant="emit('ask-assistant', $event)"
                  />
                </td>
              </tr>
            </template>
          </tbody>
        </table>
        <p v-if="!visibleRows.length" class="wzw-none">没有符合筛选条件的监管字段。</p>
      </div>

      <div v-else-if="tab === 'fields'" class="wzw-table-box">
        <table class="wzw-table">
          <thead><tr><th>标准字段</th><th>中文名</th><th>服务的监管字段</th><th>类型 / 分组</th><th>字典 / 默认值</th><th class="wzw-col-conf">置信度</th></tr></thead>
          <tbody>
            <tr v-for="field in standardFields" :key="field.name" class="wzw-row" @click="locate(field.targets[0] && field.targets[0].targetField)">
              <td><span class="mono wzw-code">{{ field.name }}</span> <span class="wzw-badge" :class="field.newField ? 'new' : 'reuse'">{{ field.newField ? "新建" : "复用" }}</span></td>
              <td>{{ field.label }}</td>
              <td>
                <button v-for="target in field.targets" :key="target.targetField" type="button" class="wzw-link" @click.stop="locate(target.targetField)">
                  {{ target.targetField }}
                </button>
              </td>
              <td class="wzw-dim">{{ field.type }} · {{ field.group || "—" }}</td>
              <td class="wzw-dim">{{ field.dictionary || (field.defaultValue ? "默认值 " + field.defaultValue : "—") }}</td>
              <td class="wzw-col-conf">{{ field.confidence }}%</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!standardFields.length" class="wzw-none">本组没有复用或新建的标准字段。</p>
      </div>

      <div v-else-if="tab === 'dictionaries'" class="wzw-table-box">
        <table class="wzw-table">
          <thead><tr><th>字典编码</th><th>字典名称</th><th>码值数</th><th>码值预览</th><th>使用字段</th></tr></thead>
          <tbody>
            <tr v-for="dict in dictionaries" :key="dict.code" class="wzw-row">
              <td><span class="mono wzw-code">{{ dict.code }}</span> <span v-if="dict.isNew" class="wzw-badge new">新建</span></td>
              <td>{{ dict.name }}</td>
              <td>{{ (dict.items || []).length }}</td>
              <td class="wzw-dim">{{ (dict.items || []).slice(0, 10).map((item) => (item.item_code || item.code) + " " + (item.item_name || item.label)).join(" · ") }}</td>
              <td>
                <button v-for="target in dict.targets" :key="target.targetField" type="button" class="wzw-link" @click="locate(target.targetField)">{{ target.targetField }}</button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!dictionaries.length" class="wzw-none">本组没有绑定字典。</p>
      </div>

      <div v-else-if="tab === 'rules'" class="wzw-table-box">
        <table class="wzw-table">
          <thead><tr><th>监管字段</th><th>规则</th><th>条件 / 说明</th></tr></thead>
          <tbody>
            <tr v-for="row in ruleRows" :key="row.targetField" class="wzw-row" @click="locate(row.targetField)">
              <td><span class="mono wzw-code">{{ row.targetField }}</span><div class="wzw-name">{{ row.label }}</div></td>
              <td>
                <div v-for="rule in row.rules" :key="rule.code + rule.description" class="wzw-rule-line">
                  <span class="mono">{{ rule.code }}</span> <span class="wzw-dim">{{ rule.category }}</span>
                </div>
              </td>
              <td class="wzw-dim">{{ row.rules.map((rule) => rule.whenText || rule.description).filter(Boolean).join("；") || "—" }}</td>
            </tr>
          </tbody>
        </table>
        <p v-if="!ruleRows.length" class="wzw-none">本组没有引用规则的字段。</p>
      </div>

      <div v-else class="wzw-table-box">
        <table class="wzw-table">
          <thead><tr><th>监管字段</th><th>原因</th><th>建议</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="row in manualRows" :key="row.targetField" class="wzw-row" @click="locate(row.targetField)">
              <td><span class="mono wzw-code">{{ row.targetField }}</span><div class="wzw-name">{{ row.label }}</div></td>
              <td>{{ row.rationale || "当前没有有效处理方案。" }}</td>
              <td class="wzw-dim">{{ row.standardField ? row.standardField.name : "—" }}</td>
              <td><button type="button" class="wzw-link" @click.stop="locate(row.targetField)">在线处理</button></td>
            </tr>
            <tr v-for="item in missingItems" :key="'missing-' + item.targetField" class="wzw-row" @click="locate(item.targetField)">
              <td><span class="mono wzw-code">{{ item.targetField }}</span></td>
              <td>{{ item.reason }}</td>
              <td class="wzw-dim">{{ item.suggestedField || "—" }}</td>
              <td><button type="button" class="wzw-link" @click.stop="locate(item.targetField)">在线处理</button></td>
            </tr>
          </tbody>
        </table>
        <p v-if="!manualRows.length && !missingItems.length" class="wzw-none">没有待人工处理的字段。</p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.wzw { flex: 1; min-height: 0; display: flex; flex-direction: column; background: #fff; }
.wzw-tabs { flex: 0 0 auto; display: flex; align-items: center; gap: 2px; padding: 4px 10px 0; border-bottom: 1px solid #eef2f0; flex-wrap: wrap; }
.wzw-tabs button { height: 32px; padding: 0 10px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #64748b; font-size: 11.5px; cursor: pointer; }
.wzw-tabs button em { margin-left: 3px; font-style: normal; color: #94a3b8; font-size: 9.5px; }
.wzw-tabs button.on { color: #0f5132; border-bottom-color: #0f5132; font-weight: 600; }
.wzw-tabs button.on em { color: #0f5132; }
.wzw-filters { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding: 8px 12px; border-bottom: 1px solid #f1f5f4; flex-wrap: wrap; }
.wzw-check { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; color: #64748b; font-size: 10.5px; cursor: pointer; }
.wzw-check input { width: 13px; height: 13px; accent-color: #0f5132; }
.wzw-filters select { flex: 0 0 112px; width: 112px; height: 28px; padding: 0 8px; border: 1px solid #e2e8f0; border-radius: 5px; background: #fff; color: #475569; font-size: 10.5px; font-family: inherit; line-height: 26px; cursor: pointer; }
.wzw-search { flex: 0 0 236px; width: 236px; max-width: 100%; display: flex; align-items: center; gap: 4px; height: 28px; padding: 0 8px; border: 1px solid #e2e8f0; border-radius: 5px; background: #fff; overflow: hidden; }
.wzw-search span { flex: 0 0 auto; color: #94a3b8; font-size: 12px; }
.wzw-filters .wzw-search input { flex: 1; min-width: 0; width: 100%; height: 26px; padding: 0; border: 0; border-radius: 0; background: transparent; color: #334155; font-size: 10.5px; font-family: inherit; line-height: 26px; outline: none; box-shadow: none; -webkit-appearance: none; appearance: none; }
.wzw-filters .wzw-search input:focus { border: 0; box-shadow: none; }
.wzw-count { flex: 0 0 auto; margin-left: auto; color: #94a3b8; font-size: 9.5px; }
.wzw-clear { flex: 0 0 auto; border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.wzw-table-box { flex: 1; min-height: 0; overflow: auto; }
.wzw-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 11.5px; }
.wzw-table th { position: sticky; top: 0; z-index: 2; padding: 8px 6px; border-bottom: 1px solid #e5e9e7; background: #f8faf9; color: #64748b; font-size: 10px; font-weight: 600; text-align: left; white-space: nowrap; }
.wzw-table td { padding: 8px 6px; border-bottom: 1px solid #f1f5f4; vertical-align: top; color: #334155; word-break: break-word; }
.wzw-table tr:last-child td { border-bottom: 0; }
.wzw-row { cursor: pointer; }
.wzw-row:hover > td { background: #f8faf9; }
.wzw-row.expanded > td { background: #f4faf7; }
.wzw-row.edited > td:first-child { box-shadow: inset 2px 0 0 #b54708; }
.wzw-detail > td { padding: 0; background: #f9fbfa; }
.wzw-col-check { width: 30px; padding-left: 12px !important; }
.wzw-col-rule { width: 150px; }
.wzw-col-decision { width: 96px; }
.wzw-col-conf { width: 62px; text-align: right !important; }
.wzw-col-more { width: 28px; text-align: right !important; }
.wzw-table input[type="checkbox"] { width: 13px; height: 13px; accent-color: #0f5132; }
.wzw-field { display: flex; align-items: center; gap: 4px; flex-wrap: wrap; }
.wzw-code { color: #0f172a; font-size: 11.5px; font-weight: 600; }
.wzw-req { color: #dc2626; font-size: 9.5px; font-weight: 600; }
.wzw-calc { padding: 0 4px; border-radius: 3px; background: #f5f3ff; color: #6d28d9; font-size: 9px; }
.wzw-edited { padding: 0 4px; border-radius: 3px; background: #fffbeb; color: #b54708; font-size: 9px; }
.wzw-name { margin-top: 1px; color: #64748b; font-size: 10.5px; }
.wzw-type { margin-top: 1px; color: #94a3b8; font-size: 9.5px; }
.wzw-rules { display: flex; flex-direction: column; gap: 2px; }
.wzw-rule { display: flex; align-items: baseline; gap: 4px; color: #64748b; font-size: 10px; min-width: 0; white-space: nowrap; overflow: hidden; }
.wzw-rule .mono { color: #0369a1; font-size: 10px; overflow: hidden; text-overflow: ellipsis; }
.wzw-rule-cat { color: #94a3b8; font-size: 9.5px; overflow: hidden; text-overflow: ellipsis; }
.wzw-more-rules { align-self: flex-start; border: 0; background: transparent; color: #94a3b8; font-size: 9.5px; cursor: pointer; padding: 0; }
.wzw-more-rules:hover { color: #0f5132; }
.wzw-decision { width: 86px; height: 27px; padding: 0 4px; border: 1px solid; border-radius: 5px; font-size: 10.5px; font-weight: 600; cursor: pointer; }
.wzw-decision.reuse { background: #ebf5f1; border-color: #cbe2d7; color: #0f5132; }
.wzw-decision.create { background: #eff6ff; border-color: #bfdbfe; color: #1d4ed8; }
.wzw-decision.default { background: #fffbeb; border-color: #fde68a; color: #b54708; }
.wzw-decision.system { background: #f5f3ff; border-color: #ddd6fe; color: #6d28d9; }
.wzw-decision.skip { background: #f1f5f9; border-color: #e2e8f0; color: #64748b; }
.wzw-decision.manual { background: #ffe4e6; border-color: #fecdd3; color: #be123c; }
.wzw-config { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.wzw-config-main { display: flex; align-items: baseline; gap: 4px; min-width: 0; }
.wzw-config-label { flex: 0 0 auto; color: #94a3b8; font-size: 9.5px; }
.wzw-config-main code { color: #0f172a; font-family: var(--mono); font-size: 10.5px; background: #f1f5f9; padding: 0 3px; border-radius: 3px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wzw-config-text { color: #475569; font-size: 10.5px; }
.wzw-config-sub { color: #94a3b8; font-size: 9.5px; }
.wzw-conf { color: #475569; font-family: var(--mono); font-size: 10px; }
.wzw-conf.low { color: #b54708; background: #fffbeb; padding: 0 3px; border-radius: 3px; }
.wzw-chev { width: 22px; height: 22px; border: 0; border-radius: 4px; background: transparent; color: #94a3b8; font-size: 15px; cursor: pointer; }
.wzw-chev:hover { background: #eef2f0; color: #0f5132; }
.wzw-dim { color: #94a3b8 !important; font-size: 10px; }
.wzw-badge { padding: 0 4px; border-radius: 3px; font-size: 9px; }
.wzw-badge.new { background: #eff6ff; color: #1d4ed8; }
.wzw-badge.reuse { background: #ebf5f1; color: #0f5132; }
.wzw-link { border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; margin-right: 6px; text-align: left; }
.wzw-link:hover { text-decoration: underline; }
.wzw-rule-line { display: flex; gap: 4px; align-items: baseline; font-size: 10px; }
.wzw-rule-line .mono { color: #0369a1; }
.wzw-empty { flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 7px; color: #94a3b8; font-size: 11px; text-align: center; padding: 40px 20px; }
.wzw-empty-title { color: #334155; font-size: 14px; font-weight: 600; }
.wzw-none { padding: 18px; color: #94a3b8; font-size: 10.5px; text-align: center; }
@media (max-width: 1100px) {
  .wzw-table { min-width: 860px; }
}
</style>

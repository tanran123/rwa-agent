<script setup>
import { computed, ref } from "vue";

const props = defineProps({
  counts: { type: Object, default: () => ({}) },
  quality: { type: Object, default: () => ({ passed: 0, warning: 0, failed: 0, unchecked: 0 }) },
  progress: { type: Object, default: () => ({}) },
  nextActions: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  selectedCount: { type: Number, default: 0 },
  generatedAt: { type: String, default: "" },
  groupStatus: { type: String, default: "pending" },
  applied: { type: Boolean, default: false },
  saved: { type: Boolean, default: false },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["focus-type", "open-tab", "open-summary", "action"]);

const expanded = ref(true);

const items = computed(() => {
  const counts = props.counts || {};
  return [
    { key: "reuse", label: "复用", tone: "reuse" },
    { key: "create", label: "新建", tone: "create" },
    { key: "default", label: "默认值", tone: "default" },
    { key: "system", label: "系统计算", tone: "system" },
    { key: "skip", label: "跳过", tone: "skip" },
    { key: "missing", label: "待决策", tone: "missing" }
  ].map((item) => ({ ...item, value: counts[item.key] || 0 }));
});

const qualityItems = computed(() => ([
  { key: "passed", label: "通过", tone: "ok", filter: "" },
  { key: "warning", label: "警告", tone: "warn", filter: "quality-warning" },
  { key: "failed", label: "失败", tone: "danger", filter: "quality-failed" },
  { key: "unchecked", label: "待检查", tone: "muted", filter: "unchecked" }
]).map((item) => ({ ...item, value: (props.quality || {})[item.key] || 0 })));

const progressItems = computed(() => {
  const progress = props.progress || {};
  return [
    { key: "execution", label: "执行", ...(progress.execution || { done: 0, total: 0, pct: 0 }) },
    { key: "decision", label: "决策", ...(progress.decision || { done: 0, total: 0, pct: 0 }) },
    { key: "config", label: "配置", ...(progress.config || { done: 0, total: 0, pct: 0 }) },
    { key: "approval", label: "审核", ...(progress.approval || { done: 0, total: 0, pct: 0 }) }
  ];
});

function focusQuality(item) {
  if (item && item.filter) emit("focus-type", item.filter);
}
</script>

<template>
  <section class="pgo">
    <div class="pgo-head">
      <button type="button" class="pgo-chev" :class="{ open: expanded }" :aria-expanded="expanded" aria-label="展开或收起任务概览" @click="expanded = !expanded">›</button>
      <button type="button" class="pgo-title" @click="expanded = !expanded">
        <b>任务概览</b>
        <span>决策 {{ selectedCount }}/{{ total }} · 待决策 {{ counts.missing || 0 }} · 失败 {{ quality.failed || 0 }}</span>
      </button>
      <span class="spacer"></span>
      <button type="button" class="pgo-link" @click="emit('open-summary')">查看详情 →</button>
    </div>

    <div v-if="expanded" class="pgo-counts">
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        class="pgo-count"
        :title="'筛选 ' + item.label + ' 字段'"
        @click="emit('focus-type', item.key)"
      >
        <b :class="item.tone">{{ item.value }}</b>
        <span>{{ item.label }}</span>
      </button>
    </div>

    <div v-if="expanded" class="pgo-progress">
      <div v-for="item in progressItems" :key="item.key" class="pgo-progress-item">
        <span>{{ item.label }}</span>
        <b>{{ item.total ? item.done + "/" + item.total : "—" }}</b>
      </div>
    </div>

    <div v-if="expanded" class="pgo-quality">
      <button
        v-for="item in qualityItems"
        :key="item.key"
        type="button"
        class="pgo-quality-item"
        :class="{ clickable: !!item.filter }"
        :disabled="!item.filter"
        @click="focusQuality(item)"
      >
        <b :class="item.tone">{{ item.value }}</b>
        <span>{{ item.label }}</span>
      </button>
    </div>

    <div v-if="expanded && nextActions && nextActions.length" class="pgo-next">
      <div class="pgo-next-title">下一步处理</div>
      <button
        v-for="action in nextActions"
        :key="action.key"
        type="button"
        class="pgo-next-item"
        :class="action.tone"
        @click="emit('action', action)"
      >
        <b>{{ action.label }}</b>
        <span>{{ action.detail }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.pgo { flex: 0 0 auto; padding: 12px 16px 10px; border-bottom: 1px solid #e5e9e7; background: #f8faf9; }
.pgo-head { display: flex; align-items: center; gap: 6px; }
.pgo-head .spacer { flex: 1; }
.pgo-chev { width: 16px; height: 16px; border: 0; background: transparent; color: #94a3b8; font-size: 15px; line-height: 1; cursor: pointer; transition: transform .15s; transform: rotate(0deg); }
.pgo-chev.open { transform: rotate(90deg); }
.pgo-title { display: flex; align-items: baseline; gap: 8px; min-width: 0; padding: 0; border: 0; background: transparent; cursor: pointer; text-align: left; }
.pgo-title b { color: #0f172a; font-size: 12px; font-weight: 700; }
.pgo-title span { color: #94a3b8; font-size: 10px; }
.pgo-link { border: 0; background: transparent; color: #0f5132; font-size: 10.5px; cursor: pointer; padding: 0; white-space: nowrap; }
.pgo-link:hover { text-decoration: underline; }
.pgo-counts { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 0; margin-top: 8px; }
.pgo-count { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 2px 0; border: 0; background: transparent; cursor: pointer; }
.pgo-count b { font-family: var(--mono); font-size: 16px; font-weight: 700; line-height: 1.25; color: #94a3b8; }
.pgo-count span { color: #94a3b8; font-size: 9.5px; white-space: nowrap; }
.pgo-count:hover span { color: #0f5132; }
.pgo-count b.reuse { color: #0f5132; }
.pgo-count b.create { color: #1d4ed8; }
.pgo-count b.default { color: #b54708; }
.pgo-count b.system { color: #6d28d9; }
.pgo-count b.skip { color: #64748b; }
.pgo-count b.missing { color: #be123c; }
.pgo-progress { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin-top: 6px; }
.pgo-progress-item { display: flex; align-items: baseline; justify-content: space-between; gap: 4px; padding: 3px 5px; border-radius: 5px; background: #fff; color: #64748b; font-size: 9px; }
.pgo-progress-item b { color: #334155; font-family: var(--mono); font-size: 9.5px; font-weight: 600; }
.pgo-quality { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin-top: 5px; }
.pgo-quality-item { display: flex; align-items: baseline; justify-content: center; gap: 3px; padding: 3px 2px; border: 1px solid transparent; border-radius: 5px; background: #fff; font-size: 9px; color: #64748b; }
.pgo-quality-item.clickable { cursor: pointer; }
.pgo-quality-item.clickable:hover { border-color: #cbe2d7; background: #f4faf7; }
.pgo-quality-item b { font-family: var(--mono); font-size: 11px; font-weight: 700; }
.pgo-quality-item b.ok { color: #0f5132; }
.pgo-quality-item b.warn { color: #b54708; }
.pgo-quality-item b.danger { color: #be123c; }
.pgo-quality-item b.muted { color: #64748b; }
.pgo-next { margin-top: 7px; padding-top: 6px; border-top: 1px dashed #e2e8f0; }
.pgo-next-title { margin-bottom: 3px; color: #94a3b8; font-size: 9px; font-weight: 600; letter-spacing: .03em; }
.pgo-next-item { display: flex; flex-direction: column; gap: 1px; width: 100%; padding: 4px 6px; border: 0; border-radius: 5px; background: #fff; text-align: left; cursor: pointer; }
.pgo-next-item:hover { background: #f4faf7; }
.pgo-next-item b { color: #14533e; font-size: 10.5px; font-weight: 600; }
.pgo-next-item span { color: #94a3b8; font-size: 9px; line-height: 1.4; }
.pgo-next-item.danger b { color: #be123c; }
.pgo-next-item.warn b { color: #b54708; }
.pgo-next-item.muted b { color: #475569; }
</style>

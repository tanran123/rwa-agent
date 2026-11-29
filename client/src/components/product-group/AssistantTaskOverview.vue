<script setup>
import { computed, ref } from "vue";

const props = defineProps({
  counts: { type: Object, default: () => ({}) },
  total: { type: Number, default: 0 },
  selectedCount: { type: Number, default: 0 },
  generatedAt: { type: String, default: "" },
  groupStatus: { type: String, default: "pending" },
  applied: { type: Boolean, default: false },
  saved: { type: Boolean, default: false },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["focus-type", "open-tab", "open-summary"]);

const expanded = ref(true);

const items = computed(() => ([
  { key: "reuse", label: "复用", tone: "reuse" },
  { key: "create", label: "新建", tone: "create" },
  { key: "default", label: "默认值", tone: "default" },
  { key: "system", label: "系统计算", tone: "system" },
  { key: "skip", label: "跳过", tone: "skip" },
  { key: "missing", label: "缺失", tone: "missing" }
]).map((item) => ({ ...item, value: props.counts[item.key] || 0 })));
</script>

<template>
  <section class="pgo">
    <div class="pgo-head">
      <button type="button" class="pgo-chev" :class="{ open: expanded }" :aria-expanded="expanded" aria-label="展开或收起任务概览" @click="expanded = !expanded">›</button>
      <button type="button" class="pgo-title" @click="expanded = !expanded">
        <b>任务概览</b>
        <span>决策 {{ selectedCount }}/{{ total }} · 待确认 {{ counts.missing || 0 }}</span>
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
</style>

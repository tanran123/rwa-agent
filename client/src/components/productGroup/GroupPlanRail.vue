<script setup>
import { computed } from "vue";

const props = defineProps({
  groups: { type: Array, default: () => [] },
  activeIndex: { type: Number, default: 0 },
  filter: { type: String, default: "all" },
  bulkRunning: { type: Boolean, default: false },
  bulkDone: { type: Number, default: 0 },
  bulkTotal: { type: Number, default: 0 },
  readOnly: { type: Boolean, default: false },
  collapsed: { type: Boolean, default: false }
});
const emit = defineEmits(["select", "move", "bulk", "reset", "update:filter"]);

const doneCount = computed(() => props.groups.filter((group) => group.done).length);
const progressPct = computed(() => (props.groups.length ? Math.round((doneCount.value / props.groups.length) * 100) : 0));
const pendingCount = computed(() => props.groups.length - doneCount.value);
const totalFields = computed(() => props.groups.reduce((sum, group) => sum + Number(group.fields || 0), 0));
const ungenerated = computed(() => props.groups.filter((group) => !group.done && !group.hasProposal && Number(group.fields || 0) > 0).length);

const visibleGroups = computed(() => {
  if (props.filter === "pending") return props.groups.filter((group) => !group.done);
  if (props.filter === "done") return props.groups.filter((group) => group.done);
  return props.groups;
});

const tabs = computed(() => [
  { key: "all", label: "全部", count: props.groups.length },
  { key: "pending", label: "待处理", count: pendingCount.value },
  { key: "done", label: "已完成", count: doneCount.value }
]);

function selectGroup(index) {
  emit("select", index);
}
</script>

<template>
  <aside class="wzl" :class="{ collapsed }">
    <div class="wzl-head">
      <div class="wzl-title">
        <b>分组计划</b>
        <span>{{ doneCount }} / {{ groups.length }} 已确认</span>
      </div>
      <div class="wzl-progress"><i :style="{ width: progressPct + '%' }"></i></div>
      <div class="wzl-tabs" role="tablist">
        <button
          v-for="tab in tabs"
          :key="tab.key"
          type="button"
          role="tab"
          :aria-selected="filter === tab.key"
          :class="{ on: filter === tab.key }"
          @click="emit('update:filter', tab.key)"
        >{{ tab.label }} <em>{{ tab.count }}</em></button>
      </div>
    </div>

    <div class="wzl-list">
      <div
        v-for="group in visibleGroups"
        :key="group.id"
        class="wzl-card"
        :class="{ active: group.index === activeIndex, done: group.done }"
        role="button"
        tabindex="0"
        @click="selectGroup(group.index)"
        @keydown.enter.prevent="selectGroup(group.index)"
        @keydown.space.prevent="selectGroup(group.index)"
      >
        <span class="wzl-no">{{ String(group.order || group.index + 1).padStart(2, "0") }}</span>
        <div class="wzl-body">
          <div class="wzl-name">{{ group.label }}</div>
          <div class="wzl-meta">{{ group.fields }} 字段 · 必填 {{ group.required }}</div>
        </div>
        <span class="wzl-status" :class="group.statusTone">{{ group.statusText }}</span>
        <div class="wzl-move" @click.stop>
          <button type="button" title="上移" :disabled="group.index === 0 || bulkRunning" @click="emit('move', group.index, -1)">↑</button>
          <button type="button" title="下移" :disabled="group.index === groups.length - 1 || bulkRunning" @click="emit('move', group.index, 1)">↓</button>
        </div>
      </div>
      <p v-if="!visibleGroups.length" class="wzl-empty">这个筛选下没有分组。</p>
    </div>

    <div class="wzl-foot">
      <button type="button" class="wzl-batch" :disabled="readOnly || (!bulkRunning && !ungenerated)" @click="emit('bulk')">
        {{ bulkRunning ? "停止生成（" + bulkDone + "/" + bulkTotal + "）" : "批量生成未处理组（" + ungenerated + "）" }}
      </button>
      <div class="wzl-foot-row">
        <button type="button" class="wzl-reset" :disabled="bulkRunning" @click="emit('reset')">↺ 重置进度</button>
        <span>共 {{ totalFields }} 字段</span>
      </div>
    </div>
  </aside>
</template>

<style scoped>
.wzl { flex: 0 0 auto; width: 258px; display: flex; flex-direction: column; min-height: 0; background: #fff; border-right: 1px solid #e5e9e7; }
.wzl.collapsed { display: none; }
.wzl-head { flex: 0 0 auto; padding: 14px 14px 8px; border-bottom: 1px solid #eef2f0; }
.wzl-title { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.wzl-title b { color: #1e293b; font-size: 12.5px; }
.wzl-title span { color: #94a3b8; font-size: 10.5px; }
.wzl-progress { height: 3px; margin-top: 8px; border-radius: 999px; background: #eef2f0; overflow: hidden; }
.wzl-progress i { display: block; height: 100%; border-radius: 999px; background: #0f5132; transition: width .25s; }
.wzl-tabs { display: flex; gap: 4px; margin-top: 10px; }
.wzl-tabs button { flex: 1; height: 26px; border: 1px solid transparent; border-radius: 6px; background: #f6f8f7; color: #64748b; font-size: 10.5px; cursor: pointer; }
.wzl-tabs button em { margin-left: 2px; font-style: normal; color: #94a3b8; font-size: 9.5px; }
.wzl-tabs button.on { background: #fff; border-color: #cbe2d7; color: #0f5132; font-weight: 600; }
.wzl-tabs button.on em { color: #0f5132; }
.wzl-list { flex: 1; min-height: 0; overflow: auto; padding: 6px; display: flex; flex-direction: column; gap: 2px; }
.wzl-card { position: relative; display: flex; align-items: flex-start; gap: 7px; padding: 7px 8px; border: 1px solid transparent; border-radius: 8px; cursor: pointer; }
.wzl-card:hover { background: #f8faf9; }
.wzl-card:focus-visible { outline: 2px solid #cbe2d7; }
.wzl-card.active { background: #edf6f0; border-color: #cbe2d7; }
.wzl-no { flex: 0 0 auto; padding-top: 1px; color: #94a3b8; font-family: var(--mono); font-size: 9.5px; }
.wzl-body { flex: 1; min-width: 0; }
.wzl-name { color: #1e293b; font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.wzl-card.done .wzl-name { color: #0f5132; }
.wzl-meta { margin-top: 1px; color: #94a3b8; font-size: 9.5px; }
.wzl-status { flex: 0 0 auto; padding: 0 5px; border-radius: 4px; font-size: 9px; line-height: 16px; white-space: nowrap; }
.wzl-status.pending { background: #f1f5f9; color: #64748b; }
.wzl-status.ready { background: #eff6ff; color: #1d4ed8; }
.wzl-status.manual { background: #fffbeb; color: #b54708; }
.wzl-status.confirmed { background: #ebf5f1; color: #0f5132; }
.wzl-status.skipped { background: #f1f5f9; color: #94a3b8; }
.wzl-move { position: absolute; right: 4px; bottom: 3px; display: none; gap: 1px; }
.wzl-card:hover .wzl-move { display: flex; }
.wzl-move button { width: 16px; height: 14px; border: 0; border-radius: 3px; background: #fff; color: #94a3b8; font-size: 9px; cursor: pointer; }
.wzl-move button:hover:not(:disabled) { background: #edf6f0; color: #0f5132; }
.wzl-move button:disabled { opacity: .3; cursor: not-allowed; }
.wzl-empty { padding: 18px 8px; color: #94a3b8; font-size: 10.5px; text-align: center; }
.wzl-foot { flex: 0 0 auto; padding: 8px 10px 10px; border-top: 1px solid #eef2f0; background: #fbfcfb; }
.wzl-batch { width: 100%; height: 30px; border: 1px solid #cbe2d7; border-radius: 6px; background: #edf6f0; color: #0f5132; font-size: 10.5px; font-weight: 600; cursor: pointer; }
.wzl-batch:hover:not(:disabled) { background: #e3f1ea; }
.wzl-batch:disabled { opacity: .5; cursor: not-allowed; }
.wzl-foot-row { display: flex; align-items: center; justify-content: space-between; margin-top: 6px; color: #94a3b8; font-size: 9.5px; }
.wzl-reset { border: 0; background: transparent; color: #94a3b8; font-size: 9.5px; cursor: pointer; padding: 0; }
.wzl-reset:hover { color: #0f5132; }
@media (max-width: 1080px) {
  .wzl { position: absolute; top: 0; left: 0; bottom: 0; z-index: 30; box-shadow: 16px 0 32px rgba(15,23,42,.12); }
}
</style>

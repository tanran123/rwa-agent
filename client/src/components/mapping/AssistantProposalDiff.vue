<script setup>
import { computed } from "vue";
import { proposalChanges } from "@/utils/mappingAgent";

const props = defineProps({
  proposal: { type: Object, default: null },
  draftMappings: { type: Array, default: () => [] },
  limit: { type: Number, default: 6 }
});
const emit = defineEmits(["locate"]);

const rowsForDiff = computed(() => (props.draftMappings || []).map((item) => {
  const target = item.targetField || item.target_field || "";
  const source = item.sourceField || item.source_field || "";
  return {
    field: { name: target, label: target },
    link: target ? {
      mappingType: item.mappingType || item.mapping_type || "direct",
      defaultValue: item.defaultValue ?? item.default_value ?? "",
      source: source,
      sources: source ? [source] : []
    } : null,
    sources: source ? [{ name: source, label: source }] : [],
    system: false,
    skipped: false,
    plan: null
  };
}));
const allChanges = computed(() => proposalChanges(props.proposal, rowsForDiff.value));
const rows = computed(() => allChanges.value.slice(0, props.limit));
const total = computed(() => ((props.proposal && props.proposal.decisions) || []).length);
const changed = computed(() => allChanges.value.filter((row) => row.status !== "unchanged").length);
</script>

<template>
  <div v-if="proposal && rows.length" class="mpd">
    <div class="mpd-head">
      <b>配置变更预览</b>
      <span>{{ changed }} / {{ total }} 项会变化</span>
    </div>
    <div class="mpd-list">
      <div v-for="row in rows" :key="row.targetField" class="mpd-row" :class="row.status">
        <div class="mpd-target">
          <span class="mono">{{ row.targetField }}</span>
          <span>{{ row.targetLabel }}</span>
        </div>
        <div class="mpd-change">
          <span class="mpd-before">{{ row.current }}</span>
          <span class="mpd-arrow">→</span>
          <span class="mpd-after">{{ row.proposed }}</span>
        </div>
        <div class="mpd-foot">
          <span class="mpd-status">{{ row.status === "conflict" ? "已有配置，默认不覆盖" : row.status === "added" ? "新增" : row.status === "changed" ? "修改" : "不变" }}</span>
          <button type="button" class="mpd-link" @click="emit('locate', row.targetField)">定位</button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.mpd { margin-top: 5px; padding: 6px 7px; border: 1px solid #e2e8f0; border-radius: 7px; background: #fbfcfe; }
.mpd-head { display: flex; align-items: baseline; gap: 6px; }
.mpd-head b { color: #334155; font-size: 10.5px; font-weight: 650; }
.mpd-head span { color: #94a3b8; font-size: 9px; }
.mpd-list { display: flex; flex-direction: column; gap: 3px; margin-top: 4px; }
.mpd-row { padding: 4px 5px; border-radius: 5px; background: #fff; border-left: 2px solid #cbd5e1; }
.mpd-row.added { border-left-color: #19614a; }
.mpd-row.changed { border-left-color: #1d4ed8; }
.mpd-row.conflict { border-left-color: #d97706; }
.mpd-row.unchanged { opacity: .62; }
.mpd-target { display: flex; align-items: baseline; gap: 5px; min-width: 0; }
.mpd-target .mono { color: #0f172a; font-size: 10px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mpd-target span:last-child { color: #94a3b8; font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.mpd-change { display: flex; align-items: center; gap: 5px; margin-top: 1px; font-size: 9.5px; word-break: break-word; }
.mpd-before { color: #94a3b8; text-decoration: line-through; }
.mpd-arrow { color: #cbd5e1; }
.mpd-after { color: #14533e; }
.mpd-foot { display: flex; align-items: center; justify-content: space-between; gap: 6px; margin-top: 2px; }
.mpd-status { color: #94a3b8; font-size: 8.5px; }
.mpd-link { border: 0; background: transparent; color: #14533e; font-size: 8.5px; cursor: pointer; padding: 0; }
.mpd-link:hover { text-decoration: underline; }
</style>

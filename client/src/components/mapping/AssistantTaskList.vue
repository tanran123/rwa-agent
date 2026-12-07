<script setup>
import { computed } from "vue";

const props = defineProps({
  batch: { type: Object, default: null }
});
const emit = defineEmits(["select-group"]);

const STATUS_LABELS = {
  pending: "待执行",
  running: "运行中",
  done: "已完成",
  failed: "失败",
  stopped: "已停止"
};

const groups = computed(() => ((props.batch && props.batch.groups) || []));
const doneCount = computed(() => groups.value.filter((group) => group.status === "done").length);
</script>

<template>
  <section v-if="batch && groups.length" class="matl">
    <div class="matl-head">
      <b>批量任务</b>
      <span>{{ doneCount }} / {{ groups.length }} 组</span>
      <span class="spacer"></span>
      <span v-if="batch.stale" class="matl-stale">草稿已变化</span>
    </div>
    <div class="matl-list">
      <button
        v-for="group in groups"
        :key="group.groupId"
        type="button"
        class="matl-row"
        :class="group.status"
        @click="emit('select-group', group.groupId)"
      >
        <span class="matl-label">
          <b>{{ group.groupLabel || group.groupId }}</b>
          <span class="mono">{{ group.groupId }}</span>
        </span>
        <span class="matl-meta">{{ group.fields.length }} 个字段</span>
        <span class="matl-status" :class="group.status">{{ STATUS_LABELS[group.status] || group.status }}</span>
        <span v-if="group.status === 'done'" class="matl-result">{{ group.resultCount }} 条建议</span>
        <span v-else-if="group.status === 'failed'" class="matl-error" :title="group.error">{{ group.error || "失败" }}</span>
      </button>
    </div>
  </section>
</template>

<style scoped>
.matl { flex: 0 0 auto; padding: 9px 16px 7px; border-bottom: 1px solid #e5e9e7; background: #fff; }
.matl-head { display: flex; align-items: baseline; gap: 6px; }
.matl-head b { color: #0f172a; font-size: 12px; font-weight: 700; }
.matl-head span { color: #94a3b8; font-size: 9.5px; }
.matl-head .spacer { flex: 1; }
.matl-stale { color: #b54708 !important; }
.matl-list { display: flex; flex-direction: column; gap: 2px; margin-top: 5px; }
.matl-row { display: flex; align-items: center; gap: 6px; width: 100%; padding: 4px 5px; border: 0; border-radius: 5px; background: transparent; text-align: left; font: inherit; cursor: pointer; }
.matl-row:hover { background: #f8faf9; }
.matl-row.done { color: #14533e; }
.matl-row.failed { color: #be123c; }
.matl-label { display: flex; align-items: baseline; gap: 5px; min-width: 0; flex: 1; }
.matl-label b { color: #334155; font-size: 10.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.matl-label .mono { color: #94a3b8; font-size: 8.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.matl-meta { flex: 0 0 auto; color: #94a3b8; font-size: 9px; }
.matl-status { flex: 0 0 auto; padding: 0 5px; border-radius: 3px; background: #f1f5f9; color: #64748b; font-size: 8.5px; line-height: 15px; }
.matl-status.running { background: #eff6ff; color: #1d4ed8; }
.matl-status.done { background: #ebf5f1; color: #14533e; }
.matl-status.failed { background: #fff1f2; color: #be123c; }
.matl-result { flex: 0 0 auto; color: #94a3b8; font-size: 8.5px; }
.matl-error { flex: 0 1 auto; max-width: 110px; color: #be123c; font-size: 8.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>

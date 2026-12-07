<script setup>
import { computed } from "vue";

const props = defineProps({
  batch: { type: Object, default: null },
  proposal: { type: Object, default: null }
});
const emit = defineEmits(["retry"]);

const groups = computed(() => ((props.batch && props.batch.groups) || []));
const done = computed(() => groups.value.filter((group) => group.status === "done").length);
const failed = computed(() => groups.value.filter((group) => group.status === "failed" || group.status === "stopped").length);
const decisions = computed(() => ((props.proposal && props.proposal.decisions) || []).length);
const adoptable = computed(() => ((props.proposal && props.proposal.decisions) || []).filter((decision) => {
  const validation = decision.validation || {};
  return ["reuse", "create", "default"].includes(decision.decisionType) && validation.level !== "blocked";
}).length);
const manual = computed(() => ((props.proposal && props.proposal.decisions) || []).filter((decision) => (
  decision.decisionType === "missing" || decision.decisionType === "manual"
)).length);
const conflicts = computed(() => ((props.proposal && props.proposal.conflicts) || []).length);
</script>

<template>
  <section v-if="batch && batch.finishedAt" class="mats">
    <div class="mats-head">
      <b>本次智能补全完成</b>
      <span class="spacer"></span>
      <span>{{ done }} / {{ groups.length }} 组</span>
    </div>
    <div class="mats-stats">
      <div><b>{{ decisions }}</b><span>已生成决策</span></div>
      <div><b>{{ adoptable }}</b><span>可采纳建议</span></div>
      <div><b>{{ manual }}</b><span>待人工确认</span></div>
      <div v-if="failed"><b class="danger">{{ failed }}</b><span>失败/停止</span></div>
    </div>
    <p v-if="conflicts" class="mats-note">检测到 {{ conflicts }} 条跨组冲突，采纳前请查看配置变更预览。</p>
    <p v-if="batch.stale" class="mats-note">生成期间草稿已变化，采纳前请重新核对或重新生成。</p>
    <p v-else class="mats-note">本次结果尚未应用到正式配置；采纳只写本地草稿。</p>
    <div class="mats-actions">
      <button v-if="failed" type="button" class="mats-btn" @click="emit('retry')">重试失败分组</button>
    </div>
  </section>
</template>

<style scoped>
.mats { flex: 0 0 auto; padding: 9px 16px 8px; border-bottom: 1px solid #e5e9e7; background: #f7fcfa; }
.mats-head { display: flex; align-items: baseline; gap: 6px; }
.mats-head b { color: #14533e; font-size: 12px; font-weight: 700; }
.mats-head span { color: #94a3b8; font-size: 9.5px; }
.mats-head .spacer { flex: 1; }
.mats-stats { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 4px; margin-top: 5px; }
.mats-stats div { display: flex; flex-direction: column; align-items: center; gap: 0; padding: 3px 2px; border-radius: 5px; background: #fff; }
.mats-stats b { color: #14533e; font-family: var(--mono); font-size: 13px; line-height: 1.3; }
.mats-stats b.danger { color: #be123c; }
.mats-stats span { color: #94a3b8; font-size: 8.5px; }
.mats-note { margin: 5px 0 0; color: #64748b; font-size: 9.5px; line-height: 1.5; }
.mats-actions { display: flex; gap: 6px; margin-top: 4px; }
.mats-btn { height: 23px; padding: 0 8px; border: 1px solid #cbe2d7; border-radius: 5px; background: #fff; color: #14533e; font-size: 9.5px; cursor: pointer; }
.mats-btn:hover { background: #ebf5f1; }
</style>

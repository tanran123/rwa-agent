<script setup>
import { computed, ref } from "vue";

const props = defineProps({
  issues: { type: Array, default: () => [] },
  allClear: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false }
});
const emit = defineEmits(["action", "acknowledge"]);

const expanded = ref(true);

const summary = computed(() => {
  const counts = { blocking: 0, missing: 0, pending: 0, low: 0 };
  props.issues.forEach((issue) => {
    if (counts[issue.kind] != null) counts[issue.kind] += 1;
  });
  const parts = [];
  if (counts.blocking) parts.push("阻断 " + counts.blocking);
  if (counts.missing) parts.push("待人工 " + counts.missing);
  if (counts.pending) parts.push("提示 " + counts.pending);
  if (counts.low) parts.push("待确认 " + counts.low);
  return parts.join(" · ");
});

function act(issue) {
  if (!issue) return;
  if (issue.action === "fix" && issue.finding) {
    emit("action", { key: "apply-issue-finding", finding: issue.finding });
    return;
  }
  emit("action", { key: "issue-action", issue });
}
</script>

<template>
  <section class="pgis">
    <div class="pgis-head">
      <button type="button" class="pgis-chev" :class="{ open: expanded }" :aria-expanded="expanded" aria-label="展开或收起待处理事项" @click="expanded = !expanded">›</button>
      <button type="button" class="pgis-title" @click="expanded = !expanded">
        <b>待处理事项</b>
        <span>{{ issues.length }}</span>
      </button>
      <span class="spacer"></span>
      <span class="pgis-summary">{{ summary }}</span>
    </div>

    <div v-if="expanded" class="pgis-body">
      <div v-if="allClear" class="pgis-clear">
        <span class="pgis-check">✓</span>
        <div>
          <b>本组已完成审核</b>
          <span>没有阻断、缺失或待确认事项</span>
        </div>
      </div>

      <div v-else class="pgis-list">
        <div v-for="issue in issues" :key="issue.id" class="pgis-item" :class="issue.kind">
          <div class="pgis-line">
            <span class="mono pgis-field">{{ issue.targetField || "本组" }}</span>
            <span class="pgis-tag" :class="issue.tone">{{ issue.tag }}</span>
            <span class="spacer"></span>
            <span class="pgis-zh">{{ issue.targetLabel }}</span>
          </div>
          <div class="pgis-msg">{{ issue.message }}</div>
          <div class="pgis-actions">
            <button type="button" class="pgis-link" :disabled="issue.action === 'fix' && (loading || readOnly)" @click="act(issue)">{{ issue.actionLabel }} →</button>
            <span class="spacer"></span>
            <button v-if="issue.severity !== 'error'" type="button" class="pgis-ack" @click="emit('acknowledge', issue)">确认无误</button>
          </div>
        </div>
        <p v-if="!issues.length" class="pgis-empty">还没有可处理的事项。先生成本组建议。</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.pgis { flex: 0 0 auto; padding: 12px 16px 6px; border-bottom: 1px solid #e5e9e7; background: #fff; }
.pgis-head { display: flex; align-items: center; gap: 6px; }
.pgis-head .spacer { flex: 1; }
.pgis-chev { width: 16px; height: 16px; border: 0; background: transparent; color: #94a3b8; font-size: 15px; line-height: 1; cursor: pointer; transition: transform .15s; transform: rotate(0deg); }
.pgis-chev.open { transform: rotate(90deg); }
.pgis-title { display: flex; align-items: baseline; gap: 7px; padding: 0; border: 0; background: transparent; cursor: pointer; text-align: left; }
.pgis-title b { color: #0f172a; font-size: 12px; font-weight: 700; }
.pgis-title span { color: #94a3b8; font-family: var(--mono); font-size: 10px; }
.pgis-summary { color: #94a3b8; font-size: 9.5px; white-space: nowrap; }
.pgis-body { margin-top: 4px; }
.pgis-list { display: flex; flex-direction: column; }
.pgis-item { padding: 9px 0 7px; border-top: 1px solid #f1f5f4; }
.pgis-item:first-child { border-top: 0; }
.pgis-line { display: flex; align-items: center; gap: 5px; min-width: 0; }
.pgis-line .spacer { flex: 1; }
.pgis-field { color: #0f172a; font-size: 11px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgis-tag { flex: 0 0 auto; padding: 0 5px; border-radius: 3px; font-size: 9px; line-height: 16px; white-space: nowrap; }
.pgis-tag.rose { background: #fff1f2; color: #be123c; }
.pgis-tag.amber { background: #fffbeb; color: #b54708; }
.pgis-tag.blue { background: #eff6ff; color: #1d4ed8; }
.pgis-tag.gray { background: #f1f5f9; color: #64748b; }
.pgis-zh { flex: 0 0 auto; color: #94a3b8; font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgis-msg { margin: 2px 0 4px; color: #64748b; font-size: 10px; line-height: 1.55; word-break: break-word; }
.pgis-actions { display: flex; align-items: center; gap: 6px; }
.pgis-actions .spacer { flex: 1; }
.pgis-link { border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.pgis-link:hover:not(:disabled) { text-decoration: underline; }
.pgis-link:disabled { opacity: .45; cursor: not-allowed; }
.pgis-ack { border: 0; background: transparent; color: #94a3b8; font-size: 10px; cursor: pointer; padding: 0; }
.pgis-ack:hover { color: #0f5132; text-decoration: underline; }
.pgis-empty { margin: 0; padding: 8px 0; color: #94a3b8; font-size: 10.5px; }
.pgis-clear { display: flex; align-items: center; gap: 8px; margin: 6px 0 2px; padding: 8px 10px; border-radius: 6px; background: #f4faf7; }
.pgis-check { flex: 0 0 auto; width: 16px; height: 16px; border-radius: 50%; background: #0f5132; color: #fff; font-size: 10px; line-height: 16px; text-align: center; }
.pgis-clear b { display: block; color: #0f5132; font-size: 10.5px; font-weight: 600; }
.pgis-clear span { display: block; color: #94a3b8; font-size: 9.5px; }
</style>

<script setup>
defineProps({
  statusText: { type: String, default: "待开始" },
  statusTone: { type: String, default: "idle" },
  subStatusText: { type: String, default: "" },
  groupLabel: { type: String, default: "当前分组" },
  groupId: { type: String, default: "" },
  generatedAt: { type: String, default: "" },
  applied: { type: Boolean, default: false },
  saved: { type: Boolean, default: false },
  historyEnabled: { type: Boolean, default: false },
  historyCount: { type: Number, default: 0 },
  compact: { type: Boolean, default: false },
  hideClose: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "history"]);
</script>

<template>
  <header class="pgh" :class="{ compact }">
    <div class="pgh-main">
      <b>智能助手</b>
      <span class="pgh-status" :class="statusTone">
        <i class="pgh-dot"></i>{{ statusText }}
      </span>
      <span class="spacer"></span>
      <button v-if="historyEnabled" type="button" class="pgh-history" @click="emit('history')">历史<template v-if="historyCount"> ({{ historyCount }})</template></button>
      <button v-if="!hideClose" type="button" class="pgh-close" aria-label="收起智能助手" @click="emit('close')">×</button>
    </div>
    <div class="pgh-sub">
      <span class="pgh-group" :title="groupLabel">{{ groupLabel }}</span>
      <span v-if="groupId" class="mono pgh-id">{{ groupId }}</span>
      <span v-if="generatedAt" class="pgh-time">更新 {{ generatedAt }}</span>
      <span class="spacer"></span>
      <span v-if="saved" class="pgh-flag ok">已保存</span>
      <span v-else-if="applied" class="pgh-flag warn">已应用 · 未保存</span>
    </div>
    <div v-if="subStatusText" class="pgh-substatus">{{ subStatusText }}</div>
  </header>
</template>

<style scoped>
.pgh { flex: 0 0 auto; display: flex; flex-direction: column; gap: 3px; padding: 7px 10px 6px; border-bottom: 1px solid #f1f5f9; background: #fbfcfe; }
.pgh.compact { padding: 5px 8px 4px; }
.pgh.compact .pgh-main b { font-size: 12px; }
.pgh-main { display: flex; align-items: center; gap: 8px; }
.pgh-main b { color: #14533e; font-size: 12.5px; }
.pgh-main .spacer { flex: 1; }
.pgh-status { display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; border-radius: 999px; background: #f1f5f9; color: #475569; font-size: 9.5px; line-height: 17px; white-space: nowrap; }
.pgh-dot { width: 5px; height: 5px; border-radius: 50%; background: #94a3b8; }
.pgh-status.ok { background: #ebf5f1; color: #14533e; }
.pgh-status.ok .pgh-dot { background: #19614a; }
.pgh-status.busy { background: #eff6ff; color: #1d4ed8; }
.pgh-status.busy .pgh-dot { background: #1d4ed8; animation: pgh-pulse 1s ease-in-out infinite; }
.pgh-status.warn { background: #fffbeb; color: #92400e; }
.pgh-status.warn .pgh-dot { background: #d97706; }
.pgh-status.error { background: #fff1f2; color: #be123c; }
.pgh-status.error .pgh-dot { background: #be123c; }
@keyframes pgh-pulse { 0%, 100% { opacity: .35; } 50% { opacity: 1; } }
.pgh-history { height: 20px; padding: 0 6px; border: 1px solid #e2e8f0; border-radius: 5px; background: #fff; color: #64748b; font-size: 9.5px; cursor: pointer; }
.pgh-history:hover { border-color: #cbe2d7; color: #14533e; }
.pgh-close { width: 22px; height: 22px; border: 0; border-radius: 5px; background: transparent; color: #94a3b8; cursor: pointer; font-size: 16px; line-height: 1; }
.pgh-close:hover { background: #f1f5f9; color: #0f172a; }
.pgh-sub { display: flex; align-items: center; gap: 6px; min-width: 0; }
.pgh-sub .spacer { flex: 1; }
.pgh-group { min-width: 0; color: #94a3b8; font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgh-id { flex: 0 0 auto; max-width: 130px; color: #cbd5e1; font-size: 9px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgh-time { flex: 0 0 auto; color: #94a3b8; font-size: 9px; }
.pgh-flag { flex: 0 0 auto; padding: 0 5px; border-radius: 4px; font-size: 9px; line-height: 16px; }
.pgh-flag.ok { background: #ebf5f1; color: #14533e; }
.pgh-flag.warn { background: #fffbeb; color: #92400e; }
.pgh-substatus { color: #64748b; font-size: 9px; line-height: 1.4; }
</style>

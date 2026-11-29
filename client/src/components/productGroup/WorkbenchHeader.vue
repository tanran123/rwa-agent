<script setup>
defineProps({
  group: { type: Object, default: null },
  index: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  statusText: { type: String, default: "未生成" },
  statusTone: { type: String, default: "pending" },
  generatedAt: { type: String, default: "" },
  description: { type: String, default: "" }
});
const emit = defineEmits(["prev", "next"]);
</script>

<template>
  <div v-if="group" class="wzh">
    <div class="wzh-main">
      <div class="wzh-title">
        <span class="wzh-no">{{ String(index + 1).padStart(2, "0") }}</span>
        <b>{{ group.label }}</b>
        <span class="mono wzh-code">{{ group.id }}</span>
        <span class="wzh-dot">·</span>
        <span class="wzh-status" :class="statusTone">{{ statusText }}</span>
        <span v-if="generatedAt" class="wzh-time">{{ generatedAt }}</span>
      </div>
      <p class="wzh-desc">{{ description || group.description || "按监管字段逐项确认处理方式。" }}</p>
    </div>
    <div class="wzh-nav">
      <button type="button" :disabled="index === 0" @click="emit('prev')">← 上一组</button>
      <span class="wzh-count">{{ index + 1 }}/{{ total }}</span>
      <button type="button" :disabled="index >= total - 1" @click="emit('next')">下一组 →</button>
    </div>
  </div>
</template>

<style scoped>
.wzh { flex: 0 0 auto; display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 16px 22px 10px; background: #fff; border-bottom: 1px solid #eef2f0; }
.wzh-main { min-width: 0; }
.wzh-title { display: flex; align-items: baseline; gap: 7px; flex-wrap: wrap; }
.wzh-no { color: #94a3b8; font-family: var(--mono); font-size: 12px; }
.wzh-title b { color: #0f172a; font-size: 18px; font-weight: 700; }
.wzh-code { color: #94a3b8; font-size: 10px; }
.wzh-dot { color: #cbd5e1; }
.wzh-status { font-size: 10.5px; font-weight: 600; }
.wzh-status.ready { color: #1d4ed8; }
.wzh-status.manual { color: #b54708; }
.wzh-status.confirmed { color: #0f5132; }
.wzh-status.skipped, .wzh-status.pending { color: #94a3b8; }
.wzh-time { color: #94a3b8; font-size: 10px; }
.wzh-desc { margin: 6px 0 0; color: #64748b; font-size: 12px; line-height: 1.6; }
.wzh-nav { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; padding-top: 4px; }
.wzh-nav button { height: 26px; padding: 0 8px; border: 1px solid #e2e8f0; border-radius: 6px; background: #fff; color: #475569; font-size: 10.5px; cursor: pointer; }
.wzh-nav button:hover:not(:disabled) { border-color: #cbe2d7; color: #0f5132; }
.wzh-nav button:disabled { opacity: .4; cursor: not-allowed; }
.wzh-count { color: #94a3b8; font-family: var(--mono); font-size: 10.5px; }
</style>

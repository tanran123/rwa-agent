<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from "vue";

const props = defineProps({
  stage: { type: String, default: "" },
  message: { type: String, default: "" },
  done: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  startedAt: { type: Number, default: 0 },
  lines: { type: Array, default: () => [] },
  unit: { type: String, default: "个监管字段" }
});
const emit = defineEmits(["cancel"]);

const now = ref(Date.now());
let timer = null;

const pct = computed(() => {
  if (!props.total) return 8;
  return Math.min(100, Math.round(((props.done || 0) / props.total) * 100));
});
const seconds = computed(() => {
  if (!props.startedAt) return 0;
  return Math.max(0, Math.round((now.value - props.startedAt) / 1000));
});
const elapsed = computed(() => {
  if (!props.startedAt) return "";
  if (seconds.value < 60) return seconds.value + " 秒";
  return Math.floor(seconds.value / 60) + " 分 " + (seconds.value % 60) + " 秒";
});
const lastLine = computed(() => {
  const line = props.lines[props.lines.length - 1];
  return line ? line.text : "";
});
const waitingHint = computed(() => (seconds.value >= 20 && !props.done));

onMounted(() => {
  timer = window.setInterval(() => { now.value = Date.now(); }, 1000);
});
onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
  timer = null;
});
</script>

<template>
  <div class="pgr">
    <div class="pgr-head">
      <span class="pgr-spinner" aria-hidden="true"></span>
      <b>{{ stage || "分析中" }}</b>
      <span class="spacer"></span>
      <span v-if="elapsed" class="pgr-time">{{ elapsed }}</span>
      <button type="button" class="pgr-stop" @click="emit('cancel')">停止</button>
    </div>
    <div class="pgr-bar"><i :style="{ width: pct + '%' }"></i></div>
    <div class="pgr-meta">
      <span v-if="total">{{ done || 0 }} / {{ total }} {{ unit }}</span>
      <span v-else>正在准备本组字段画像…</span>
    </div>
    <div v-if="message" class="pgr-message">{{ message }}</div>
    <div v-if="waitingHint" class="pgr-hint">模型正在生成第一批决策，字段较多时可能需要 1–3 分钟；可以随时停止。</div>
    <div v-else-if="lastLine && lastLine !== message" class="pgr-last">{{ lastLine }}</div>
  </div>
</template>

<style scoped>
.pgr { flex: 0 0 auto; display: flex; flex-direction: column; gap: 4px; padding: 7px 10px; border-bottom: 1px solid #dbeafe; background: #f5f9ff; }
.pgr-head { display: flex; align-items: center; gap: 5px; color: #1e3a8a; font-size: 10.5px; }
.pgr-head b { font-size: 10.5px; font-weight: 650; }
.pgr-head .spacer { flex: 1; }
.pgr-time { color: #64748b; font-size: 9.5px; }
.pgr-stop { border: 0; background: transparent; color: #0f5132; font-size: 9.5px; cursor: pointer; padding: 0; }
.pgr-stop:hover { text-decoration: underline; }
.pgr-spinner { width: 10px; height: 10px; border: 1.5px solid #bfdbfe; border-top-color: #1d4ed8; border-radius: 50%; animation: pgr-spin .8s linear infinite; }
@keyframes pgr-spin { to { transform: rotate(360deg); } }
.pgr-bar { height: 4px; border-radius: 999px; background: #dbeafe; overflow: hidden; }
.pgr-bar i { display: block; height: 100%; border-radius: 999px; background: #1d4ed8; transition: width .2s; }
.pgr-meta { display: flex; align-items: center; gap: 6px; color: #64748b; font-size: 9.5px; }
.pgr-message { color: #1e3a8a; font-size: 10px; line-height: 1.5; word-break: break-word; }
.pgr-last { color: #94a3b8; font-size: 9.5px; line-height: 1.5; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgr-hint { color: #94a3b8; font-size: 9px; line-height: 1.5; }
</style>

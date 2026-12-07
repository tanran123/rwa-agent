<script setup>
import { computed, onBeforeUnmount, ref, watch } from "vue";
import AssistantEventCard from "./AssistantEventCard.vue";

const props = defineProps({
  events: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  pending: { type: Boolean, default: false },
  pendingMessage: { type: String, default: "" },
  pendingLines: { type: Array, default: () => [] },
  emptyTitle: { type: String, default: "可以开始分组配置" },
  emptyText: { type: String, default: "提出调整意见，或直接问当前分组的字段、字典、规则和映射细节。" }
});
const emit = defineEmits(["action", "cancel"]);

const MESSAGE_TYPES = ["user_message", "assistant_answer"];

const streaming = computed(() => props.events.some((event) => event.streaming));
const pendingElapsed = ref(0);
let timer = null;

watch(() => props.pending, (value) => {
  if (timer) { window.clearInterval(timer); timer = null; }
  pendingElapsed.value = 0;
  if (!value) return;
  timer = window.setInterval(() => { pendingElapsed.value += 1; }, 1000);
}, { immediate: true });

onBeforeUnmount(() => {
  if (timer) window.clearInterval(timer);
  timer = null;
});

function dividerOf(event, index) {
  if (!MESSAGE_TYPES.includes(event.type) || !event.groupId) return "";
  const previous = props.events
    .slice(0, index)
    .reverse()
    .find((item) => MESSAGE_TYPES.includes(item.type));
  // 第一条消息不需要分组标签；换组时才提示所属分组。
  if (!previous) return "";
  if (previous.groupId === event.groupId) return "";
  return event.groupLabel || event.groupId;
}
</script>

<template>
  <section class="pgcv">
    <div class="pgcv-head">
      <b>对话与分析</b>
      <span class="spacer"></span>
      <span v-if="events.length" class="pgcv-count">{{ events.length }} 条</span>
    </div>

    <div v-if="!events.length" class="pgcv-empty">
      <div class="pgcv-empty-title">{{ emptyTitle }}</div>
      <div>{{ emptyText }}</div>
    </div>

    <div v-else class="pgcv-list">
      <template v-for="(event, index) in events" :key="event.id">
        <div v-if="dividerOf(event, index)" class="pgcv-divider">{{ dividerOf(event, index) }}</div>
        <AssistantEventCard
          :data-event-type="event.type"
          :event="event"
          :read-only="readOnly"
          :loading="loading"
          @action="emit('action', $event)"
        />
      </template>
    </div>

    <div v-if="pending && !streaming" class="pgcv-pending" aria-live="polite">
      <div class="pgcv-pending-line">
        <span class="pgcv-dots"><i></i><i></i><i></i></span>
        <span>正在整理回答…</span>
        <span v-if="pendingElapsed >= 2" class="pgcv-elapsed">{{ pendingElapsed }}s</span>
        <button type="button" class="pgcv-cancel" @click="emit('cancel')">停止</button>
      </div>
      <div v-if="pendingElapsed >= 10" class="pgcv-hint">模型先识别意图再生成，首个片段可能需要 10–60 秒。</div>
      <div v-if="pendingMessage" class="pgcv-stage">{{ pendingMessage }}</div>
      <ul v-if="pendingLines.length" class="pgcv-steps">
        <li v-for="(line, index) in pendingLines" :key="index">{{ line && line.text ? line.text : line }}</li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.pgcv { display: flex; flex-direction: column; gap: 5px; padding: 12px 16px 14px; border-bottom: 1px solid #e5e9e7; background: #fff; }
.pgcv-head { display: flex; align-items: center; gap: 5px; }
.pgcv-head b { color: #0f172a; font-size: 12px; font-weight: 700; }
.pgcv-head .spacer { flex: 1; }
.pgcv-count { color: #94a3b8; font-size: 9.5px; }
.pgcv-list { display: flex; flex-direction: column; gap: 7px; }
.pgcv-empty { padding: 14px 2px; color: #94a3b8; font-size: 11px; line-height: 1.7; }
.pgcv-empty-title { margin-bottom: 4px; color: #475569; font-size: 12px; font-weight: 600; }
.pgcv-divider { margin: 4px 0 0; color: #94a3b8; font-size: 9px; font-weight: 600; letter-spacing: .04em; }
.pgcv-pending { display: flex; flex-direction: column; gap: 2px; align-self: flex-start; margin-top: 2px; padding: 6px 9px; border: 1px solid #e2e8f0; border-radius: 9px; background: #fbfcfe; color: #64748b; font-size: 10.5px; }
.pgcv-pending-line { display: inline-flex; align-items: center; gap: 6px; }
.pgcv-dots { display: inline-flex; align-items: center; gap: 3px; }
.pgcv-dots i { width: 4px; height: 4px; border-radius: 50%; background: #94a3b8; animation: pgcv-blink 1.1s ease-in-out infinite; }
.pgcv-dots i:nth-child(2) { animation-delay: .18s; }
.pgcv-dots i:nth-child(3) { animation-delay: .36s; }
.pgcv-elapsed { color: #94a3b8; font-family: var(--mono); font-size: 9.5px; }
.pgcv-cancel { border: 0; background: transparent; color: #0f5132; font-size: 9.5px; cursor: pointer; padding: 0; margin-left: 2px; }
.pgcv-cancel:hover { text-decoration: underline; }
.pgcv-hint { color: #94a3b8; font-size: 9px; line-height: 1.5; }
.pgcv-stage { margin-top: 3px; color: #475569; font-size: 10px; line-height: 1.55; }
.pgcv-steps { display: flex; flex-direction: column; gap: 1px; margin: 2px 0 0; padding: 0; list-style: none; color: #94a3b8; font-size: 9px; line-height: 1.55; }
.pgcv-steps li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; max-width: 280px; }
.pgcv-steps li::before { content: "· "; color: #b6c2cf; }
@keyframes pgcv-blink { 0%, 80%, 100% { opacity: .25; } 40% { opacity: 1; } }
</style>

<script setup>
import { computed, nextTick, ref, watch } from "vue";
import AssistantHeader from "./AssistantHeader.vue";
import AssistantRunStrip from "./AssistantRunStrip.vue";
import AssistantTaskOverview from "./AssistantTaskOverview.vue";
import AssistantResults from "./AssistantResults.vue";
import AssistantIssues from "./AssistantIssues.vue";
import AssistantConversation from "./AssistantConversation.vue";
import AssistantComposer from "./AssistantComposer.vue";

const props = defineProps({
  width: { type: Number, default: 380 },
  resizing: { type: Boolean, default: false },
  statusText: { type: String, default: "待开始" },
  statusTone: { type: String, default: "idle" },
  groupLabel: { type: String, default: "当前分组" },
  groupId: { type: String, default: "" },
  groupStatus: { type: String, default: "pending" },
  applied: { type: Boolean, default: false },
  saved: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  hasProposal: { type: Boolean, default: false },
  counts: { type: Object, default: () => ({}) },
  decisionTotal: { type: Number, default: 0 },
  selectedCount: { type: Number, default: 0 },
  generatedAt: { type: String, default: "" },
  results: { type: Array, default: () => [] },
  issues: { type: Array, default: () => [] },
  allClear: { type: Boolean, default: false },
  events: { type: Array, default: () => [] },
  filter: { type: String, default: "group" },
  loading: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  quickActions: { type: Array, default: () => [] },
  modelValue: { type: String, default: "" },
  runActive: { type: Boolean, default: false },
  runStage: { type: String, default: "" },
  runMessage: { type: String, default: "" },
  runDone: { type: Number, default: 0 },
  runTotal: { type: Number, default: 0 },
  runStartedAt: { type: Number, default: 0 },
  runLines: { type: Array, default: () => [] },
  answerPending: { type: Boolean, default: false },
  historyCount: { type: Number, default: 0 },
  contextLabel: { type: String, default: "" },
  contextZh: { type: String, default: "" }
});
const emit = defineEmits([
  "close", "resize-start", "resize-reset", "update:filter", "update:modelValue", "send", "action",
  "open-summary", "acknowledge-issue", "history", "clear-context", "cancel-pending", "cancel-run"
]);

const MESSAGE_TYPES = ["user_message", "assistant_answer"];
const bodyRef = ref(null);
const nearBottom = ref(false);
const hasScrolled = ref(false);
const newCount = ref(0);

const displayEvents = computed(() => {
  const list = props.events || [];
  if (props.filter === "chat") return list.filter((event) => MESSAGE_TYPES.includes(event.type));
  return list;
});

function onScroll() {
  const el = bodyRef.value;
  if (!el) return;
  hasScrolled.value = true;
  const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
  nearBottom.value = distance < 80;
  if (nearBottom.value) newCount.value = 0;
}
function toBottom() {
  nextTick(() => {
    const el = bodyRef.value;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    nearBottom.value = true;
    newCount.value = 0;
  });
}

const signature = computed(() => {
  const list = displayEvents.value;
  const last = list[list.length - 1];
  return list.length + ":" + (last ? String(last.text || last.title || "").length : 0) + ":" + props.filter;
});
watch(signature, () => {
  const list = displayEvents.value;
  const last = list[list.length - 1];
  if (last && last.type === "user_message") {
    toBottom();
    return;
  }
  if (nearBottom.value) toBottom();
  else if (hasScrolled.value) newCount.value += 1;
});
watch(() => props.filter, () => toBottom());

defineExpose({ toBottom });
</script>

<template>
  <aside class="pga" :style="{ width: width + 'px' }">
    <div
      class="pga-resize"
      :class="{ active: resizing }"
      title="拖动调整助手宽度，双击恢复默认"
      @mousedown.prevent="emit('resize-start', $event)"
      @dblclick="emit('resize-reset')"
    ></div>

    <AssistantHeader
      :status-text="statusText"
      :status-tone="statusTone"
      :group-label="groupLabel"
      :group-id="groupId"
      :generated-at="generatedAt"
      :applied="applied"
      :saved="saved"
      :history-enabled="historyCount > 0"
      :history-count="historyCount"
      @close="emit('close')"
      @history="emit('history')"
    />

    <AssistantRunStrip
      v-if="runActive"
      :stage="runStage"
      :message="runMessage"
      :done="runDone"
      :total="runTotal"
      :started-at="runStartedAt"
      :lines="runLines"
      @cancel="emit('cancel-run')"
    />

    <div ref="bodyRef" class="pga-body" @scroll.passive="onScroll">
      <AssistantTaskOverview
        v-if="hasProposal"
        :counts="counts"
        :total="decisionTotal"
        :selected-count="selectedCount"
        :generated-at="generatedAt"
        :group-status="groupStatus"
        :applied="applied"
        :saved="saved"
        :saving="saving"
        @focus-type="emit('action', { key: 'focus-type', type: $event })"
        @open-tab="emit('action', { key: 'open-tab', tab: $event })"
        @open-summary="emit('open-summary')"
      />

      <AssistantIssues
        v-if="hasProposal || issues.length"
        :issues="issues"
        :all-clear="hasProposal && allClear"
        :loading="loading"
        :read-only="readOnly"
        @action="emit('action', $event)"
        @acknowledge="emit('acknowledge-issue', $event)"
      />

      <AssistantResults
        v-if="hasProposal"
        :rows="results"
        :read-only="readOnly"
        @action="emit('action', $event)"
        @open-summary="emit('open-summary')"
      />

      <AssistantConversation
        :events="displayEvents"
        :read-only="readOnly"
        :loading="loading"
        :pending="answerPending"
        :pending-message="runMessage"
        :pending-lines="runLines.slice(-4)"
        @action="emit('action', $event)"
        @cancel="emit('cancel-pending')"
      />
    </div>

    <button v-if="newCount && !nearBottom" type="button" class="pga-new" @click="toBottom">
      有新消息 ↓ <em>{{ newCount > 9 ? "9+" : newCount }}</em>
    </button>

    <div v-if="contextLabel" class="pga-context">
      <span class="pga-context-label">操作对象</span>
      <code>{{ contextLabel }}</code>
      <span v-if="contextZh" class="pga-context-zh">{{ contextZh }}</span>
      <span class="spacer"></span>
      <button type="button" @click="emit('clear-context')">切换</button>
    </div>

    <AssistantComposer
      :model-value="modelValue"
      :quick-actions="quickActions"
      :loading="loading"
      :read-only="readOnly"
      :placeholder="answerPending ? '正在回答上一个问题，新问题会替换当前回答…' : ('当前分组 · ' + decisionTotal + ' 个监管字段 · Enter 发送')"
      @update:model-value="emit('update:modelValue', $event)"
      @send="emit('send', $event)"
      @action="emit('action', $event)"
    />
  </aside>
</template>

<style scoped>
.pga { position: relative; flex: 0 0 auto; min-width: 340px; max-width: 560px; display: flex; flex-direction: column; min-height: 0; border-left: 1px solid #e5e9e7; background: #fff; overflow: hidden; }
.pga-resize { position: absolute; left: -5px; top: 0; bottom: 0; width: 10px; cursor: col-resize; z-index: 4; background: transparent; border-left: 1px solid #e5e9e7; transition: background .15s; }
.pga-resize::after { content: ""; position: absolute; left: 4px; top: 50%; width: 2px; height: 30px; transform: translateY(-50%); border-radius: 2px; background: #cbd5e1; opacity: .75; }
.pga-resize:hover, .pga-resize.active { background: #d9ede4; }
.pga-resize:hover::after, .pga-resize.active::after { background: #0f5132; }
.pga-body { flex: 1; min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 0; padding: 0; background: #fff; }
.pga-tools { display: flex; align-items: center; gap: 6px; }
.pga-tools .spacer { flex: 1; }
.pga-scope { color: #94a3b8; font-size: 9.5px; }
.pga-tools select { flex: 0 0 auto; height: 22px; max-width: 92px; border: 1px solid #e2e8f0; border-radius: 5px; background: #fff; color: #64748b; font-size: 9.5px; }
.pga-new { position: absolute; left: 50%; bottom: 132px; transform: translateX(-50%); z-index: 5; padding: 4px 10px; border: 1px solid #cbe2d7; border-radius: 999px; background: #fff; color: #14533e; font-size: 10px; box-shadow: 0 4px 12px rgba(15,23,42,.12); cursor: pointer; }
.pga-new em { font-style: normal; color: #19614a; font-weight: 650; }
.pga-context { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-top: 1px solid #f1f5f4; background: #f8faf9; color: #64748b; font-size: 10px; }
.pga-context-label { color: #94a3b8; }
.pga-context code { color: #0f5132; font-family: var(--mono); font-size: 10px; background: #e3f1ea; padding: 0 4px; border-radius: 3px; }
.pga-context-zh { color: #64748b; }
.pga-context .spacer { flex: 1; }
.pga-context button { border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.pga-context button:hover { text-decoration: underline; }
@media (max-width: 1180px) {
  .pga { position: absolute; top: 0; right: 0; bottom: 0; width: min(420px, 100%) !important; max-width: none; border-radius: 0; box-shadow: -12px 0 28px rgba(15,23,42,.16); z-index: 20; }
  .pga-resize { display: none; }
}
@media (max-width: 720px) {
  .pga { left: 0; width: 100% !important; border-radius: 0; box-shadow: none; }
}
</style>

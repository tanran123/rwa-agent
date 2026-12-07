<script setup>
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue";
import { assistProductGroupWorkflow } from "@/api/product";

const props = defineProps({
  version: { type: String, default: "" },
  family: { type: String, default: "" },
  entryIndex: { type: Number, default: -1 },
  exposureClasses: { type: Array, default: () => [] },
  groupId: { type: String, default: "" },
  groupLabel: { type: String, default: "" },
  focusFields: { type: Array, default: () => [] },
  standardFields: { type: Array, default: () => [] },
  draftMappings: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false },
  scopeKey: { type: String, default: "default" },
  scopeLabel: { type: String, default: "" },
  fieldCount: { type: Number, default: 0 }
});
const emit = defineEmits(["apply-proposal", "review", "busy"]);

const placeholderText = computed(() => (
  "当前范围 · " + (props.fieldCount || 0) + " 个字段，输入映射或建表指令，Enter 发送"
));

const messages = ref([]);
const input = ref("");
const logEl = ref(null);
const running = ref(false);
const liveAnswer = ref("");
const progressText = ref("");
const errorText = ref("");
const cursor = ref(0);
const sessionId = ref(readSession());
let controller = null;
let timer = 0;
let runToken = 0;

const sessionStorageKey = computed(() => "rwa-map-chat-session:" + props.scopeKey + ":" + (props.groupId || "all"));

function readSession() {
  try {
    const raw = localStorage.getItem("rwa-map-chat-session:" + props.scopeKey + ":" + (props.groupId || "all"));
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    cursor.value = parsed.cursor || 0;
    return parsed.sessionId || "";
  } catch (err) {
    return "";
  }
}
function saveSession(id, nextCursor) {
  if (!id) return;
  sessionId.value = id;
  cursor.value = nextCursor || cursor.value || 0;
  try {
    localStorage.setItem(sessionStorageKey.value, JSON.stringify({ sessionId: id, cursor: cursor.value }));
  } catch (err) { /* 本地会话记不住不影响本次对话 */ }
}
function pushMessage(role, text) {
  const value = String(text || "").trim();
  if (!value) return;
  messages.value = messages.value.concat([{ role, text: value, at: Date.now() }]);
}
function historyForModel() {
  return messages.value.slice(-6).map((item) => ({ role: item.role, text: item.text }));
}
function stop() {
  runToken += 1;
  if (controller) controller.abort();
  controller = null;
  running.value = false;
  liveAnswer.value = "";
  progressText.value = "";
  emit("busy", false);
  clearTimeout(timer);
}
function handleResult(result) {
  if (!result) return;
  const answer = String(result.message || liveAnswer.value || "").trim();
  if (answer) pushMessage("assistant", answer);
  if (Array.isArray(result.reviewFindings) && result.reviewFindings.length) emit("review", result.reviewFindings);
  if (result.proposal) emit("apply-proposal", { proposal: result.proposal, selection: result.selection, message: answer });
  liveAnswer.value = "";
  progressText.value = "";
}
async function send() {
  const text = input.value.trim();
  if (!text || running.value || props.readOnly) return;
  if (props.entryIndex < 0) {
    errorText.value = "当前产品条目还没有准备好。";
    return;
  }
  input.value = "";
  errorText.value = "";
  liveAnswer.value = "";
  progressText.value = "正在识别意图…";
  pushMessage("user", text);
  const token = ++runToken;
  const alive = () => token === runToken;
  running.value = true;
  emit("busy", true);
  controller = new AbortController();
  timer = window.setTimeout(() => {
    if (alive() && running.value) {
      errorText.value = "助手响应超时，请重试。";
      stop();
    }
  }, 120000);
  const runId = "MAP-" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2, 5).toUpperCase();
  const payload = {
    action: "auto",
    text,
    intentMode: "model",
    version: props.version,
    family: props.family,
    entryIndex: props.entryIndex,
    groupId: props.groupId,
    exposureClasses: props.exposureClasses.slice(),
    sessionId: sessionId.value,
    cursor: cursor.value,
    threadId: sessionId.value || ["mapping", props.version, props.family, props.entryIndex, props.groupId || "all"].join(":"),
    runId,
    focusFields: props.focusFields.slice(),
    messages: historyForModel(),
    draftStandardFields: props.standardFields,
    draftMappings: props.draftMappings,
    draftDirty: false,
    currentProposal: null,
    previousProposal: null,
    currentSelections: { decisions: [], fields: [], mappings: [], dictionaries: [] },
    selection: { decisions: [], fields: [], mappings: [], dictionaries: [] },
    constraints: [],
    approvalStatus: ""
  };
  try {
    await assistProductGroupWorkflow(payload, {
      status(data) {
        if (!alive()) return;
        if (data && data.message) progressText.value = data.message;
      },
      token(data) {
        if (!alive()) return;
        if (data && data.text) liveAnswer.value += data.text;
      },
      session(data) {
        if (!alive()) return;
        if (data && data.sessionId) saveSession(data.sessionId, data.cursor);
      },
      result(data) {
        if (alive()) handleResult(data);
      },
      error(data) {
        if (alive()) errorText.value = (data && (data.message || data.error)) || "助手请求失败";
      }
    }, controller.signal);
  } catch (err) {
    if (alive() && err && err.name !== "AbortError") errorText.value = err.message || "助手请求失败";
  } finally {
    if (alive()) {
      running.value = false;
      progressText.value = "";
      emit("busy", false);
    }
    clearTimeout(timer);
    controller = null;
  }
}
function onKeydown(event) {
  if (event.key !== "Enter" || event.shiftKey) return;
  event.preventDefault();
  send();
}
watch(
  () => [props.scopeKey, props.groupId, props.version, props.family],
  () => {
    stop();
    messages.value = [];
    liveAnswer.value = "";
    errorText.value = "";
    progressText.value = "";
    cursor.value = 0;
    sessionId.value = readSession();
  }
);
watch([messages, liveAnswer], async () => {
  await nextTick();
  if (logEl.value) logEl.value.scrollTop = logEl.value.scrollHeight;
});
onBeforeUnmount(stop);
</script>

<template>
  <section class="fm-chat" :class="{ busy: running }">
    <div v-if="messages.length || liveAnswer || progressText || errorText" ref="logEl" class="fm-chat-log">
      <div v-for="(message, index) in messages" :key="index" class="fm-chat-msg" :class="message.role">
        <span class="fm-chat-role">{{ message.role === "user" ? "我" : "助手" }}</span>
        <p>{{ message.text }}</p>
      </div>
      <div v-if="liveAnswer" class="fm-chat-msg assistant">
        <span class="fm-chat-role">助手</span>
        <p>{{ liveAnswer }}</p>
      </div>
      <p v-if="progressText" class="fm-chat-status">{{ progressText }}</p>
      <p v-if="errorText" class="fm-chat-error">{{ errorText }}</p>
    </div>
    <div class="fm-chat-input">
      <textarea
        v-model="input"
        rows="2"
        :disabled="running || readOnly"
        :placeholder="placeholderText"
        @keydown="onKeydown"
      ></textarea>
      <button v-if="running" type="button" class="fm-chat-send stop" title="停止" aria-label="停止" @click="stop">■</button>
      <button v-else type="button" class="fm-chat-send" title="发送" aria-label="发送" :disabled="!input.trim() || readOnly" @click="send">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m22 2-7 20-4-9-9-4Z"></path>
          <path d="M22 2 11 13"></path>
        </svg>
      </button>
    </div>
  </section>
</template>

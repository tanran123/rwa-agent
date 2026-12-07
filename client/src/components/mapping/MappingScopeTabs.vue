<script setup>
const props = defineProps({
  classes: { type: Array, default: () => [] },
  labels: { type: Object, default: () => ({}) },
  active: { type: String, default: "all" },
  states: { type: Object, default: () => ({}) }
});
const emit = defineEmits(["update:active"]);

function labelOf(code) {
  const raw = String((props.labels && props.labels[code]) || code || "");
  if (/不纳入/.test(raw)) return "不纳入计量范围";
  if (/已违约/.test(raw)) return "已违约暴露";
  if (/资本基础扣除/.test(raw)) return "资本基础扣除";
  return raw;
}
function stateOf(code) {
  return (props.states && props.states[code]) || "";
}
function pick(code) {
  emit("update:active", code);
}
</script>

<template>
  <nav class="map-scope-tabs" aria-label="暴露范围">
    <button type="button" :class="{ active: active === 'all' }" @click="pick('all')">全部暴露</button>
    <button
      v-for="code in classes"
      :key="code"
      type="button"
      :class="{ active: active === code, loading: stateOf(code) === 'loading', error: stateOf(code) === 'error' }"
      :title="stateOf(code) === 'error' ? labelOf(code) + ' 字段集合读取失败' : labelOf(code)"
      @click="pick(code)"
    >
      {{ labelOf(code) }}
      <i v-if="stateOf(code) === 'loading'" class="map-scope-dot"></i>
      <i v-else-if="stateOf(code) === 'error'" class="map-scope-dot error"></i>
    </button>
  </nav>
</template>

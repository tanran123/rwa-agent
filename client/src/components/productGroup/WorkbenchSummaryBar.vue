<script setup>
import { computed } from "vue";

const props = defineProps({
  counts: { type: Object, default: () => ({}) },
  active: { type: String, default: "all" },
  requiredCount: { type: Number, default: 0 },
  dictionaryCount: { type: Number, default: 0 },
  readOnly: { type: Boolean, default: false }
});
const emit = defineEmits(["update:active"]);

const items = computed(() => [
  { key: "all", label: "全部字段", tone: "all" },
  { key: "reuse", label: "复用", tone: "reuse" },
  { key: "create", label: "新建", tone: "create" },
  { key: "default", label: "默认值", tone: "default" },
  { key: "system", label: "系统计算", tone: "system" },
  { key: "skip", label: "跳过", tone: "skip" },
  { key: "manual", label: "待人工", tone: "manual" }
].map((item) => ({ ...item, value: props.counts[item.key] || 0 })));

function choose(key) {
  if (props.readOnly) return;
  emit("update:active", props.active === key ? "all" : key);
}
</script>

<template>
  <div class="wzs">
    <div class="wzs-items">
      <button
        v-for="item in items"
        :key="item.key"
        type="button"
        class="wzs-item"
        :class="[item.tone, { on: active === item.key }]"
        @click="choose(item.key)"
      >
        {{ item.label }} <b>{{ item.value }}</b>
      </button>
    </div>
    <div class="wzs-hint">
      必填 {{ requiredCount }} · 字典 {{ dictionaryCount }} · 点击任意行可展开在线编辑
    </div>
  </div>
</template>

<style scoped>
.wzs { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 8px 22px; background: #fff; border-bottom: 1px solid #eef2f0; flex-wrap: wrap; }
.wzs-items { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; }
.wzs-item { height: 26px; padding: 0 8px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #64748b; font-size: 11.5px; cursor: pointer; white-space: nowrap; }
.wzs-item b { margin-left: 3px; font-family: var(--mono); font-size: 11px; color: #94a3b8; font-weight: 600; }
.wzs-item:hover { color: #0f5132; }
.wzs-item.on { color: #0f5132; border-bottom-color: #0f5132; font-weight: 600; }
.wzs-item.on b { color: #0f5132; }
.wzs-item.manual.on { color: #be123c; border-bottom-color: #be123c; }
.wzs-hint { color: #94a3b8; font-size: 10px; }
</style>

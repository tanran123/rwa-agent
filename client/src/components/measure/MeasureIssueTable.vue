<script setup>
import { computed, ref } from "vue";

const props = defineProps({
  issues: { type: Array, default: () => [] },
  limit: { type: Number, default: 80 }
});
const filter = ref("all");

const counts = computed(() => ({
  all: props.issues.length,
  error: props.issues.filter((item) => item.severity === "ERROR").length,
  warning: props.issues.filter((item) => item.severity === "WARNING").length,
  info: props.issues.filter((item) => item.severity === "INFO").length
}));
const rows = computed(() => {
  const list = filter.value === "all" ? props.issues : props.issues.filter((item) => item.severity === filter.value);
  return list.slice(0, props.limit);
});
function tone(severity) {
  return severity === "ERROR" ? "danger" : severity === "WARNING" ? "warn" : "muted";
}
function severityLabel(severity) {
  return severity === "ERROR" ? "阻断" : severity === "WARNING" ? "警告" : "提示";
}
</script>

<template>
  <div v-if="issues.length" class="mit">
    <div class="mit-head">
      <b>数据质量问题</b>
      <span class="mit-tabs">
        <button type="button" :class="{ active: filter === 'all' }" @click="filter = 'all'">全部 {{ counts.all }}</button>
        <button type="button" :class="{ active: filter === 'ERROR' }" @click="filter = 'ERROR'">阻断 {{ counts.error }}</button>
        <button type="button" :class="{ active: filter === 'WARNING' }" @click="filter = 'WARNING'">警告 {{ counts.warning }}</button>
        <button type="button" :class="{ active: filter === 'INFO' }" @click="filter = 'INFO'">提示 {{ counts.info }}</button>
      </span>
    </div>
    <div class="table-wrap">
      <table class="tbl compact">
        <thead><tr><th>级别</th><th>Sheet</th><th>Excel 行</th><th>债项</th><th>字段</th><th>原始值</th><th>原因</th><th>建议</th></tr></thead>
        <tbody>
          <tr v-for="(item, index) in rows" :key="item.code + ':' + item.loanId + ':' + item.fieldCode + ':' + index">
            <td><span class="tag" :class="tone(item.severity)">{{ severityLabel(item.severity) }}</span></td>
            <td class="mono">{{ item.sheet || "—" }}</td>
            <td class="mono">{{ item.excelRow || "—" }}</td>
            <td class="mono">{{ item.loanId || "—" }}</td>
            <td><span class="mono">{{ item.fieldCode || "—" }}</span><span class="dim"> {{ item.fieldName || "" }}</span></td>
            <td class="mono">{{ item.rawValue == null || item.rawValue === "" ? "—" : item.rawValue }}</td>
            <td>{{ item.message }}</td>
            <td class="dim">{{ item.suggestion || "—" }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-if="issues.length > rows.length" class="dim">只显示前 {{ rows.length }} 条，共 {{ issues.length }} 条。</p>
  </div>
</template>

<style scoped>
.mit { margin-top: 12px; border: 1px solid #f1d7d9; border-radius: 8px; background: #fff; overflow: hidden; }
.mit-head { display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-bottom: 1px solid #f1f5f4; background: #fff8f8; }
.mit-head b { color: #9f1239; font-size: 11.5px; }
.mit-tabs { display: flex; gap: 4px; }
.mit-tabs button { height: 22px; padding: 0 7px; border: 1px solid #fecdd3; border-radius: 999px; background: #fff; color: #9f1239; font-size: 9.5px; cursor: pointer; }
.mit-tabs button.active { background: #9f1239; color: #fff; }
</style>

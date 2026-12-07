<script setup>
import { computed, ref, watch } from "vue";

const props = defineProps({
  products: { type: Array, default: () => [] },
  selected: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false }
});
const emit = defineEmits(["update:selected", "download"]);

const PAGE_SIZES = [10, 20, 50];
const READINESS_RANK = { ready: 0, warning: 1, blocked: 2 };

const search = ref("");
const readinessFilter = ref("all");
const page = ref(1);
const pageSize = ref(10);
const expanded = ref([]);

function statusOf(product) {
  return (product && product.readiness && product.readiness.status) || "ready";
}
function isBlocked(product) {
  return statusOf(product) === "blocked";
}

const filtered = computed(() => {
  const keyword = search.value.trim().toLowerCase();
  return (props.products || []).filter((product) => {
    if (readinessFilter.value !== "all" && statusOf(product) !== readinessFilter.value) return false;
    if (!keyword) return true;
    return [
      product.code,
      product.label,
      ...(product.productCodes || []),
      ...(product.candidateExposureClasses || [])
    ].join(" ").toLowerCase().includes(keyword);
  });
});

const sorted = computed(() => filtered.value.slice().sort((left, right) => {
  const a = READINESS_RANK[statusOf(left)] == null ? 9 : READINESS_RANK[statusOf(left)];
  const b = READINESS_RANK[statusOf(right)] == null ? 9 : READINESS_RANK[statusOf(right)];
  if (a !== b) return a - b;
  return String(left.label || left.code).localeCompare(String(right.label || right.code), "zh");
}));

const pageCount = computed(() => Math.max(1, Math.ceil(sorted.value.length / pageSize.value)));
const pageSafe = computed(() => Math.min(Math.max(1, page.value), pageCount.value));
const pagedProducts = computed(() => {
  const start = (pageSafe.value - 1) * pageSize.value;
  return sorted.value.slice(start, start + pageSize.value);
});
const selectableFiltered = computed(() => filtered.value.filter((product) => !isBlocked(product)));
const selectedSet = computed(() => new Set(props.selected || []));
const selectedProducts = computed(() => (props.products || []).filter((product) => selectedSet.value.has(product.code)));

watch([search, readinessFilter, pageSize], () => { page.value = 1; });
watch(pageCount, (count) => {
  if (page.value > count) page.value = count;
});

function setSelected(codes) {
  emit("update:selected", Array.from(new Set(codes)));
}
function toggle(code) {
  const product = (props.products || []).find((item) => item.code === code);
  if (!product || isBlocked(product)) return;
  const set = new Set(props.selected || []);
  if (set.has(code)) set.delete(code);
  else set.add(code);
  setSelected(Array.from(set));
}
function toggleExpanded(code) {
  expanded.value = expanded.value.includes(code)
    ? expanded.value.filter((item) => item !== code)
    : expanded.value.concat(code);
}
function isExpanded(code) {
  return expanded.value.includes(code);
}
function onRowClick(product) {
  if (isBlocked(product)) {
    toggleExpanded(product.code);
    return;
  }
  toggle(product.code);
}
function pageRows() {
  return pagedProducts.value.filter((product) => !isBlocked(product));
}
function allPageSelected() {
  const rows = pageRows();
  return rows.length > 0 && rows.every((product) => selectedSet.value.has(product.code));
}
function togglePage() {
  const rows = pageRows();
  if (!rows.length) return;
  const set = new Set(props.selected || []);
  if (allPageSelected()) {
    rows.forEach((product) => set.delete(product.code));
  } else {
    rows.forEach((product) => set.add(product.code));
  }
  setSelected(Array.from(set));
}
function selectAllFiltered() {
  setSelected(selectableFiltered.value.map((product) => product.code));
}
function clearAll() {
  emit("update:selected", []);
}
function goPage(delta) {
  page.value = Math.min(Math.max(1, pageSafe.value + delta), pageCount.value);
}
function setPageSize(value) {
  const size = Number(value);
  pageSize.value = PAGE_SIZES.includes(size) ? size : 10;
}

function readinessLabel(product) {
  const status = statusOf(product);
  if (status === "blocked") return "不可生成";
  if (status === "warning") return "有警告";
  return "可生成";
}
function readinessTone(product) {
  const status = statusOf(product);
  if (status === "blocked") return "danger";
  if (status === "warning") return "warn";
  return "ok";
}
function templateFieldCount(product) {
  if (product.readiness) return product.readiness.templateFieldCount || 0;
  return (product.fields || []).length;
}
function requiredCount(product) {
  return (product.readiness && product.readiness.requiredCount) || 0;
}
function standardCount(product) {
  return (product.readiness && product.readiness.dataStandardCount) || 0;
}
function defaultCount(product) {
  return (product.readiness && product.readiness.defaultFieldCount) || 0;
}
function codesPreview(product) {
  return (product.productCodes || []).slice(0, 2).join("、");
}
function exposuresPreview(product) {
  return (product.candidateExposureClasses || []).slice(0, 2).join("、");
}
function issueText(product) {
  const readiness = product.readiness || {};
  return (readiness.blockers && readiness.blockers[0])
    || (readiness.warnings && readiness.warnings[0])
    || "";
}
</script>

<template>
  <section class="mpp panel">
    <div class="panel-head">
      <h3>选择本次计划导入的产品</h3>
      <span class="sub">产品族决定字段结构；字段和字段数据标准来自当前监管配置</span>
    </div>
    <div class="panel-body">
      <div class="mpp-tools">
        <input v-model="search" type="search" placeholder="搜索产品族、产品代码或暴露类型" />
        <select v-model="readinessFilter" aria-label="配置状态">
          <option value="all">全部状态</option>
          <option value="ready">可生成</option>
          <option value="warning">有警告</option>
          <option value="blocked">不可生成</option>
        </select>
        <span class="dim">可选 {{ selectableFiltered.length }} / {{ products.length }}</span>
        <span class="spacer"></span>
        <button type="button" class="btn xs" :disabled="!selectableFiltered.length" @click="selectAllFiltered">
          全选当前筛选（{{ selectableFiltered.length }}）
        </button>
        <button type="button" class="btn xs" :disabled="!selectedProducts.length" @click="clearAll">清空选择</button>
        <button type="button" class="btn primary" :disabled="loading || !selectedProducts.length" @click="emit('download')">下载模板</button>
      </div>

      <div v-if="loading" class="loading"><span class="spin"></span>正在读取产品配置</div>
      <div v-else-if="!products.length" class="notice">当前监管版本还没有产品配置。</div>
      <div v-else-if="!filtered.length" class="notice">没有匹配的产品，清除筛选后重试。</div>
      <template v-else>
        <p v-if="!selectableFiltered.length" class="notice warn">
          当前筛选下没有可生成模板的产品，请先完善产品字段配置。
        </p>
        <div class="mpp-table-wrap">
          <table class="mpp-table">
            <thead>
              <tr>
                <th class="mpp-col-check">
                  <input
                    type="checkbox"
                    :checked="allPageSelected()"
                    :disabled="!pageRows().length"
                    title="全选 / 取消当前页"
                    @change="togglePage"
                  />
                </th>
                <th>产品族</th>
                <th>状态</th>
                <th>产品代码</th>
                <th class="mpp-num">模板字段</th>
                <th class="mpp-num">必填</th>
                <th class="mpp-num">数据标准</th>
                <th class="mpp-num">默认/常量</th>
                <th>候选暴露类型</th>
                <th>配置提示</th>
                <th class="mpp-col-expand"></th>
              </tr>
            </thead>
            <tbody>
              <template v-for="product in pagedProducts" :key="product.code">
                <tr
                  class="mpp-row"
                  :class="{ selected: selectedSet.has(product.code), blocked: isBlocked(product) }"
                  @click="onRowClick(product)"
                >
                  <td class="mpp-col-check" @click.stop>
                    <input
                      type="checkbox"
                      :checked="selectedSet.has(product.code)"
                      :disabled="isBlocked(product)"
                      :title="isBlocked(product) ? '不可生成，不能选择' : '选择产品族'"
                      @change="toggle(product.code)"
                    />
                  </td>
                  <td class="mpp-family">
                    <b>{{ product.label }}</b>
                    <span class="mono">{{ product.code }}</span>
                  </td>
                  <td>
                    <span class="tag" :class="readinessTone(product)" :title="issueText(product)">{{ readinessLabel(product) }}</span>
                  </td>
                  <td class="mpp-clip" :title="(product.productCodes || []).join('、')">
                    <b>{{ (product.productCodes || []).length }}</b> 个
                    <span v-if="codesPreview(product)" class="dim"> · {{ codesPreview(product) }}</span>
                  </td>
                  <td class="mpp-num">{{ templateFieldCount(product) }}</td>
                  <td class="mpp-num">{{ requiredCount(product) }}</td>
                  <td class="mpp-num" :class="{ zero: standardCount(product) === 0 }">{{ standardCount(product) }}</td>
                  <td class="mpp-num">{{ defaultCount(product) }}</td>
                  <td class="mpp-clip" :title="(product.candidateExposureClasses || []).join('、')">
                    <b>{{ (product.candidateExposureClasses || []).length }}</b> 类
                    <span v-if="exposuresPreview(product)" class="dim"> · {{ exposuresPreview(product) }}</span>
                  </td>
                  <td class="mpp-issue" :title="issueText(product)">
                    <template v-if="issueText(product)">{{ issueText(product) }}</template>
                    <span v-else class="dim">—</span>
                  </td>
                  <td class="mpp-col-expand" @click.stop>
                    <button type="button" class="mpp-expand" :title="isExpanded(product.code) ? '收起详情' : '展开详情'" @click="toggleExpanded(product.code)">
                      {{ isExpanded(product.code) ? "▾" : "▸" }}
                    </button>
                  </td>
                </tr>
                <tr v-if="isExpanded(product.code)" class="mpp-detail-row">
                  <td colspan="11">
                    <div class="mpp-detail">
                      <div class="mpp-detail-block">
                        <h4>产品代码（{{ (product.productCodes || []).length }}）</h4>
                        <div v-if="product.productCodes && product.productCodes.length" class="mpp-chips">
                          <span v-for="code in product.productCodes" :key="code" class="mpp-chip mono">{{ code }}</span>
                        </div>
                        <p v-else class="dim">未配置产品代码。</p>
                      </div>
                      <div class="mpp-detail-block">
                        <h4>候选暴露类型（{{ (product.candidateExposureClasses || []).length }}）</h4>
                        <div v-if="product.candidateExposureClasses && product.candidateExposureClasses.length" class="mpp-chips">
                          <span v-for="code in product.candidateExposureClasses" :key="code" class="mpp-chip">{{ code }}</span>
                        </div>
                        <p v-else class="dim">未配置候选暴露类型。</p>
                      </div>
                      <div
                        v-if="(product.readiness && product.readiness.blockers && product.readiness.blockers.length) || (product.readiness && product.readiness.warnings && product.readiness.warnings.length)"
                        class="mpp-detail-block"
                      >
                        <h4>配置提示</h4>
                        <ul v-if="product.readiness && product.readiness.blockers && product.readiness.blockers.length" class="mpp-issues danger">
                          <li v-for="text in product.readiness.blockers" :key="'b_' + text">{{ text }}</li>
                        </ul>
                        <ul v-if="product.readiness && product.readiness.warnings && product.readiness.warnings.length" class="mpp-issues warn">
                          <li v-for="text in product.readiness.warnings" :key="'w_' + text">{{ text }}</li>
                        </ul>
                      </div>
                      <p v-else class="dim">没有阻断或警告。</p>
                    </div>
                  </td>
                </tr>
              </template>
            </tbody>
          </table>
        </div>

        <div class="mpp-pager">
          <span class="mpp-pager-info">共 {{ sorted.length }} 个产品族 · 第 {{ pageSafe }} / {{ pageCount }} 页</span>
          <template v-if="pageCount > 1">
            <button type="button" class="btn sm" :disabled="pageSafe <= 1" @click="page = 1">首页</button>
            <button type="button" class="btn sm" :disabled="pageSafe <= 1" @click="goPage(-1)">上一页</button>
            <button type="button" class="btn sm" :disabled="pageSafe >= pageCount" @click="goPage(1)">下一页</button>
            <button type="button" class="btn sm" :disabled="pageSafe >= pageCount" @click="page = pageCount">末页</button>
          </template>
          <span class="spacer"></span>
          <label class="mpp-page-size">
            每页
            <select :value="pageSize" aria-label="每页条数" @change="setPageSize($event.target.value)">
              <option v-for="size in PAGE_SIZES" :key="size" :value="size">{{ size }} 条</option>
            </select>
          </label>
        </div>

        <div v-if="selectedProducts.length" class="mpp-selected">
          <b>已选 {{ selectedProducts.length }} 个产品族</b>
          <button
            v-for="product in selectedProducts"
            :key="'sel_' + product.code"
            type="button"
            class="mpp-selected-chip"
            :title="'取消选择 ' + product.label"
            @click="toggle(product.code)"
          >
            {{ product.label }}<span aria-hidden="true">×</span>
          </button>
        </div>
      </template>
    </div>
  </section>
</template>

<style scoped>
.mpp-tools { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.mpp-tools input[type="search"] { width: 260px; }
.mpp-tools .spacer { flex: 1; }
.mpp-table-wrap { overflow: auto; border: 1px solid #e2e8f0; border-radius: 8px; }
.mpp-table { width: 100%; min-width: 1080px; border-collapse: collapse; font-size: 11.5px; }
.mpp-table th {
  position: sticky; top: 0; z-index: 1; padding: 7px 8px;
  border-bottom: 1px solid #e5e9e7; background: #f8faf9;
  color: #64748b; font-size: 10.5px; font-weight: 600; text-align: left; white-space: nowrap;
}
.mpp-table td { padding: 7px 8px; border-bottom: 1px solid #f1f5f4; vertical-align: middle; color: #334155; }
.mpp-table tbody tr:last-child td { border-bottom: 0; }
.mpp-row { cursor: pointer; }
.mpp-row:hover { background: #f8fbf9; }
.mpp-row.selected { background: #f2fbf7; }
.mpp-row.blocked { cursor: default; opacity: .72; }
.mpp-row.blocked:hover { background: transparent; }
.mpp-col-check { width: 34px; text-align: center; }
.mpp-col-check input { cursor: pointer; }
.mpp-col-check input:disabled { cursor: not-allowed; }
.mpp-col-expand { width: 32px; text-align: center; }
.mpp-expand { width: 20px; height: 20px; padding: 0; border: 1px solid #e2e8f0; border-radius: 4px; background: #fff; color: #64748b; cursor: pointer; line-height: 18px; }
.mpp-expand:hover { border-color: #9fd0be; color: #0f5132; }
.mpp-family { min-width: 150px; }
.mpp-family b { display: block; color: #0f172a; font-size: 12px; }
.mpp-family .mono { color: #64748b; font-size: 10px; }
.mpp-num { text-align: right; font-family: var(--mono); white-space: nowrap; }
.mpp-num.zero { color: #b45309; font-weight: 650; }
.mpp-clip { max-width: 220px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mpp-issue { max-width: 240px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #92400e; }
.mpp-detail-row td { background: #f8fafc; padding: 10px 12px; }
.mpp-detail { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 18px; }
.mpp-detail-block h4 { margin: 0 0 5px; color: #475569; font-size: 10.5px; font-weight: 600; }
.mpp-detail-block:last-child { grid-column: 1 / -1; }
.mpp-chips { display: flex; flex-wrap: wrap; gap: 4px; }
.mpp-chip { padding: 1px 6px; border-radius: 4px; background: #fff; border: 1px solid #e2e8f0; color: #475569; font-size: 10px; line-height: 16px; }
.mpp-issues { margin: 0; padding-left: 16px; font-size: 10.5px; line-height: 1.7; }
.mpp-issues.danger { color: #be123c; }
.mpp-issues.warn { color: #92400e; }
.mpp-pager { display: flex; align-items: center; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.mpp-pager-info { color: #64748b; font-size: 10.5px; }
.mpp-pager .spacer { flex: 1; }
.mpp-page-size { display: inline-flex; align-items: center; gap: 5px; color: #64748b; font-size: 10.5px; }
.mpp-page-size select { height: 25px; padding: 0 5px; border: 1px solid #e2e8f0; border-radius: 6px; background: #fff; font-size: 10.5px; }
.mpp-selected { margin-top: 10px; padding: 7px 9px; border-radius: 6px; background: #f4faf7; color: #475569; font-size: 10.5px; display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.mpp-selected b { color: #14533e; }
.mpp-selected-chip { display: inline-flex; align-items: center; gap: 4px; padding: 1px 7px; border: 1px solid #cbe2d7; border-radius: 999px; background: #fff; color: #14533e; font-size: 10px; cursor: pointer; }
.mpp-selected-chip:hover { background: #eef6f3; }
.mpp-selected-chip span { color: #94a3b8; }
</style>

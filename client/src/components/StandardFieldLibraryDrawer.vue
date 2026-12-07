<script setup>
import { computed, ref, watch } from "vue";
import Drawer from "@/components/Drawer.vue";

const props = defineProps({
  open: { type: Boolean, default: false },
  fields: { type: Array, default: () => [] },
  groups: { type: Array, default: () => [] },
  dictionaries: { type: Array, default: () => [] },
  standards: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false },
  saving: { type: Boolean, default: false },
  search: { type: String, default: "" }
});
const emit = defineEmits([
  "close", "create", "edit", "copy", "remove", "remove-many",
  "manage-groups", "manage-dictionaries", "import", "export", "save"
]);

const query = ref(props.search || "");
const groupFilter = ref("");
const groupLabel = (code) => {
  const found = (props.groups || []).find((group) => group.id === code || group.code === code);
  return found ? found.label || found.name || code : code || "未分组";
};
const dictionaryLabel = (code) => {
  const found = (props.dictionaries || []).find((dict) => dict.dict_code === code || dict.code === code);
  return found ? found.dict_name || found.name || code : code;
};
const standardLabel = (code) => {
  const found = (props.standards || []).find((standard) => standard.standard_code === code);
  return found ? found.label || code : "";
};
const visibleFields = computed(() => {
  const value = query.value.trim().toLowerCase();
  return (props.fields || []).filter((field) => {
    if (groupFilter.value && (field.group || "") !== groupFilter.value) return false;
    if (!value) return true;
    return [field.name, field.label, field.labelEn, field.label_en, field.description, field.dictionary, field.standard_code, standardLabel(field.standard_code)]
      .some((item) => String(item || "").toLowerCase().includes(value));
  });
});
const counts = computed(() => {
  const manual = (props.fields || []).filter((field) => (field.input_mode || "manual") === "manual").length;
  const defaults = (props.fields || []).filter((field) => (field.input_mode || "") === "default").length;
  const bound = (props.fields || []).filter((field) => field.standard_code).length;
  return { manual, defaults, bound, unbound: (props.fields || []).length - bound };
});
const selected = ref([]);
const selectedSet = computed(() => new Set(selected.value));
const allVisibleSelected = computed(() => (
  visibleFields.value.length > 0 && visibleFields.value.every((field) => selectedSet.value.has(field.name))
));
function toggleSelect(name) {
  selected.value = selectedSet.value.has(name)
    ? selected.value.filter((item) => item !== name)
    : selected.value.concat(name);
}
function toggleSelectAll() {
  if (allVisibleSelected.value) {
    const names = new Set(visibleFields.value.map((field) => field.name));
    selected.value = selected.value.filter((name) => !names.has(name));
    return;
  }
  selected.value = Array.from(new Set(selected.value.concat(visibleFields.value.map((field) => field.name))));
}
function removeSelected() {
  if (!selected.value.length) return;
  emit("remove-many", selected.value.slice());
  selected.value = [];
}
function removeOne(name) {
  selected.value = selected.value.filter((item) => item !== name);
  emit("remove", name);
}
watch(() => props.open, (open) => { if (open) selected.value = []; });
</script>

<template>
  <Drawer :open="open" wide title="标准字段库" @close="emit('close')">
    <div class="sfl">
      <div class="sfl-head">
        <div>
          <b>产品标准字段</b>
          <span class="sfl-meta">{{ fields.length }} 个字段 · {{ groups.length }} 个分组 · 人工 {{ counts.manual }} · 默认值 {{ counts.defaults }} · 已绑定标准 {{ counts.bound }} · 未绑定 {{ counts.unbound }}</span>
        </div>
        <span class="spacer"></span>
        <input v-model="query" class="sfl-search" type="search" placeholder="搜索编码 / 中英文名 / 说明 / 字典 / 数据标准" />
        <button type="button" class="btn sm" :disabled="readOnly" @click="emit('create')">＋ 新建字段</button>
      </div>

      <div class="sfl-toolbar">
        <select v-model="groupFilter">
          <option value="">全部字段分组</option>
          <option v-for="group in groups" :key="group.id || group.code" :value="group.id || group.code">{{ group.label || group.name }}</option>
        </select>
        <span class="spacer"></span>
        <button type="button" class="btn xs" :disabled="readOnly" @click="emit('manage-groups')">分组管理</button>
        <button type="button" class="btn xs" :disabled="readOnly" @click="emit('manage-dictionaries')">码值字典</button>
        <button type="button" class="btn xs" :disabled="readOnly" @click="emit('import')">批量导入</button>
        <button type="button" class="btn xs" @click="emit('export')">导出字段</button>
        <template v-if="selected.length">
          <span class="sfl-dim">已选 {{ selected.length }}</span>
          <button type="button" class="btn xs danger" :disabled="readOnly || saving" @click="removeSelected">批量删除</button>
        </template>
        <button type="button" class="btn sm primary" :disabled="saving || readOnly" @click="emit('save')">
          {{ saving ? "保存中" : "保存并同步映射" }}
        </button>
      </div>

      <div class="sfl-table-wrap">
        <table class="sfl-table">
          <thead>
            <tr>
              <th class="sfl-check"><input type="checkbox" :checked="allVisibleSelected" :disabled="readOnly || !visibleFields.length" title="全选当前结果" @change="toggleSelectAll" /></th>
              <th>字段</th>
              <th>数据标准</th>
              <th>分组</th>
              <th>类型 / 输入</th>
              <th>字典</th>
              <th>状态</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="field in visibleFields" :key="field.name">
              <td class="sfl-check"><input type="checkbox" :checked="selectedSet.has(field.name)" :disabled="readOnly" @change="toggleSelect(field.name)" /></td>
              <td class="sfl-field-cell">
                <div><span class="mono">{{ field.name }}</span><span v-if="field.required" class="sfl-req">必填</span></div>
                <div class="sfl-label">{{ field.label }}</div>
                <div class="sfl-desc" :title="field.description">{{ field.labelEn || field.label_en || "英文名待补" }} · {{ field.description || "—" }}</div>
              </td>
              <td class="sfl-nowrap">
                <template v-if="field.standard_code">
                  <span class="sfl-tag blue" :title="standardLabel(field.standard_code)">{{ field.standard_code }}</span>
                  <div class="sfl-desc">{{ standardLabel(field.standard_code) }}</div>
                </template>
                <span v-else class="sfl-tag amber">未绑定</span>
              </td>
              <td class="sfl-nowrap">{{ groupLabel(field.group) }}</td>
              <td class="sfl-nowrap">
                <span class="sfl-tag">{{ field.type }}</span>
                <span class="sfl-tag" :class="(field.input_mode || (field.type === 'constant' ? 'default' : 'manual')) === 'default' ? 'blue' : 'green'">
                  {{ (field.input_mode || (field.type === "constant" ? "default" : "manual")) === "default" ? "默认值" : "人工输入" }}
                </span>
              </td>
              <td>
                <span v-if="field.dictionary" class="sfl-tag blue">{{ dictionaryLabel(field.dictionary) }}</span>
                <span v-else class="sfl-dim">—</span>
              </td>
              <td><span class="sfl-tag" :class="field.status === 'DISABLED' ? 'muted' : 'green'">{{ field.status === "DISABLED" ? "停用" : "启用" }}</span></td>
              <td class="sfl-actions">
                <button type="button" class="btn xs" @click="emit('edit', field)">编辑</button>
                <button type="button" class="btn xs" @click="emit('copy', field)">复制</button>
                <button type="button" class="btn xs danger" :disabled="readOnly || saving" @click="removeOne(field.name)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!visibleFields.length" class="sfl-empty">没有匹配的标准字段。</p>
      </div>
    </div>
  </Drawer>
</template>

<style scoped>
.sfl { display: flex; flex-direction: column; gap: 10px; min-height: 0; }
.sfl-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sfl-head b { font-size: 14px; color: #0f172a; }
.sfl-meta { margin-left: 6px; color: #94a3b8; font-size: 10.5px; }
.sfl-head .spacer { flex: 1; }
.sfl-search { width: 280px; height: 28px; padding: 0 8px; border: 1px solid #e2e8f0; border-radius: 6px; font: inherit; font-size: 11px; }
.sfl-toolbar { display: flex; align-items: center; gap: 5px; padding: 7px 0; border-top: 1px solid #eef2f0; border-bottom: 1px solid #eef2f0; flex-wrap: wrap; }
.sfl-toolbar select { height: 27px; padding: 0 7px; border: 1px solid #e2e8f0; border-radius: 6px; background: #fff; font-size: 11px; }
.sfl-toolbar .spacer { flex: 1; }
.sfl-table-wrap { min-height: 0; overflow: auto; border: 1px solid #eef2f0; border-radius: 8px; }
.sfl-table { width: 100%; border-collapse: collapse; font-size: 11px; table-layout: fixed; }
.sfl-table th { position: sticky; top: 0; z-index: 1; padding: 7px 6px; border-bottom: 1px solid #e5e9e7; background: #f8faf9; color: #64748b; font-size: 10px; text-align: left; }
.sfl-table td { padding: 7px 6px; border-bottom: 1px solid #f1f5f4; color: #334155; vertical-align: top; overflow: hidden; text-overflow: ellipsis; }
.sfl-table tr:last-child td { border-bottom: 0; }
.sfl-table .mono { font-size: 10.5px; color: #0f172a; }
.sfl-table th:nth-child(1) { width: 4%; }
.sfl-table th:nth-child(2) { width: 23%; }
.sfl-table th:nth-child(3) { width: 15%; }
.sfl-table th:nth-child(4) { width: 10%; }
.sfl-table th:nth-child(5) { width: 12%; }
.sfl-table th:nth-child(6) { width: 9%; }
.sfl-table th:nth-child(7) { width: 7%; }
.sfl-table th:nth-child(8) { width: 20%; }
.sfl-check { width: 28px; text-align: center; }
.sfl-check input { cursor: pointer; }
.sfl-check input:disabled { cursor: not-allowed; }
.sfl-field-cell { min-width: 0; }
.sfl-label { margin-top: 1px; color: #334155; font-weight: 600; }
.sfl-req { margin-left: 5px; color: #b91c1c; font-size: 9px; }
.sfl-nowrap { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sfl-desc { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: #94a3b8; font-size: 9.5px; }
.sfl-tag { display: inline-block; padding: 0 5px; border-radius: 4px; background: #f1f5f9; color: #64748b; font-size: 9.5px; line-height: 17px; }
.sfl-tag.green { background: #ebf5f1; color: #0f5132; }
.sfl-tag.blue { background: #eff6ff; color: #1d4ed8; }
.sfl-tag.amber { background: #fffbeb; color: #b45309; }
.sfl-tag.muted { color: #94a3b8; }
.sfl-warn { color: #b54708; }
.sfl-dim { color: #94a3b8; }
.sfl-actions { white-space: nowrap; }
.sfl-actions .btn.xs { padding: 1px 4px; font-size: 9.5px; margin-right: 1px; }
.sfl-empty { padding: 18px; color: #94a3b8; font-size: 11px; }
@media (max-width: 900px) {
  .sfl-search { width: 180px; }
}
</style>

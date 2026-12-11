<script setup>
import { ref } from "vue";
import { fetchItems, saveItem } from "@/api/sample";
import AsyncView from "@/components/AsyncView.vue";
import { fillForm, finishSave, useAgentForm } from "@/composables/useAgentForm";

const form = ref(null);
const error = ref("");
const saving = ref(false);
const view = ref(null);
const rows = ref([]);
const load = async () => {
  const list = await fetchItems();
  rows.value = list;
  return list;
};

function blank(row) {
  return {
    creating: false,
    id: row && row.id ? row.id : "",
    name: row && row.name ? row.name : "",
    note: row && row.note ? row.note : ""
  };
}

function edit(row) {
  error.value = "";
  form.value = blank(row);
}

useAgentForm(() => ({
  forms: [{
    id: "item",
    title: "示例记录",
    fields: [
      { key: "id", label: "编号" },
      { key: "name", label: "名称" },
      { key: "note", label: "备注" }
    ],
    apply(values) {
      error.value = "";
      const base = form.value || (rows.value[0] ? blank(rows.value[0]) : blank(values));
      form.value = fillForm(base, values);
    },
    save: finishSave(() => save(), error)
  }]
}));

async function save() {
  error.value = "";
  if (!form.value || !form.value.id) {
    error.value = "没有选中记录";
    return false;
  }
  saving.value = true;
  try {
    await saveItem(form.value.id, { name: form.value.name, note: form.value.note });
    form.value = null;
    if (view.value) await view.value.reload();
  } catch (err) {
    error.value = err.message;
    return false;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <AsyncView ref="view" :load="load">
    <template #default="{ data }">
      <p v-if="error" class="notice danger">{{ error }}</p>
      <div class="panel">
        <div class="panel-head">
          <h2>示例记录</h2>
          <span>对话可以改名称和备注，确认保存后写回接口。</span>
        </div>
        <div class="panel-body tight">
          <table class="tbl">
            <thead>
              <tr>
                <th>编号</th>
                <th>名称</th>
                <th>备注</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in data" :key="row.id">
                <td>{{ row.id }}</td>
                <td>{{ row.name }}</td>
                <td>{{ row.note }}</td>
                <td><button type="button" class="btn ghost xs" @click="edit(row)">编辑</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div v-if="form" class="panel">
        <div class="panel-head">
          <h2>编辑 {{ form.id }}</h2>
        </div>
        <div class="panel-body">
          <label class="field">名称
            <input v-model="form.name" type="text" />
          </label>
          <label class="field">备注
            <input v-model="form.note" type="text" />
          </label>
          <div class="btn-group">
            <button type="button" class="btn" :disabled="saving" @click="form = null">取消</button>
            <button type="button" class="btn primary" :disabled="saving" @click="save">{{ saving ? "正在保存" : "保存" }}</button>
          </div>
        </div>
      </div>
    </template>
  </AsyncView>
</template>

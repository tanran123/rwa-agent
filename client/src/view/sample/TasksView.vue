<script setup>
import { ref } from "vue";
import { createTask, fetchTasks } from "@/api/sample";
import AsyncView from "@/components/AsyncView.vue";
import { fillForm, finishSave, useAgentForm } from "@/composables/useAgentForm";

const form = ref(null);
const error = ref("");
const saving = ref(false);
const view = ref(null);
const load = () => fetchTasks();

function blank() {
  return { creating: true, name: "", sourcePath: "" };
}

function create() {
  error.value = "";
  form.value = blank();
}

useAgentForm(() => ({
  forms: [{
    id: "task",
    title: "新建任务",
    fields: [
      { key: "name", label: "名称" },
      { key: "sourcePath", label: "源文件路径" }
    ],
    apply(values) {
      error.value = "";
      form.value = fillForm(form.value || blank(), values);
    },
    save: finishSave(() => save(), error)
  }]
}));

async function save() {
  error.value = "";
  if (!form.value || !String(form.value.name || "").trim()) {
    error.value = "名称必填";
    return false;
  }
  saving.value = true;
  try {
    await createTask({ name: form.value.name, sourcePath: form.value.sourcePath });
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
          <h2>任务</h2>
          <span>这里只建任务记录。真正计算走右下角对话，确认后跑 example 步。</span>
          <button type="button" class="btn primary xs" @click="create">新建</button>
        </div>
        <div class="panel-body tight">
          <table class="tbl">
            <thead>
              <tr>
                <th>编号</th>
                <th>名称</th>
                <th>源文件</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in data" :key="row.id">
                <td>{{ row.id }}</td>
                <td>{{ row.name }}</td>
                <td>{{ row.sourcePath }}</td>
                <td>{{ row.status }}</td>
              </tr>
              <tr v-if="!data.length">
                <td colspan="4">还没有任务</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <div v-if="form" class="panel">
        <div class="panel-head">
          <h2>新建任务</h2>
        </div>
        <div class="panel-body">
          <label class="field">名称
            <input v-model="form.name" type="text" />
          </label>
          <label class="field">源文件路径
            <input v-model="form.sourcePath" type="text" placeholder="本机已有文件，计算时对话会再用一次" />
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

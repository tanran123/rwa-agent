<script setup>
import { computed, ref, watch } from "vue";
import { useRoute, useRouter } from "vue-router";
import { createOrg, deleteOrg, deleteOrgs, fetchOrgs, fetchRuleVersions, saveOrg } from "@/api/rule";
import { useContext } from "@/composables/useContext";
import { runBatch, useBatchNote, usePick } from "@/composables/usePick";
import AsyncView from "@/components/AsyncView.vue";
import RuleForm from "@/components/RuleForm.vue";
import { fillForm, finishSave, useAgentForm } from "@/composables/useAgentForm";
import { askConfirm } from "@/utils/confirm";

const { session, loadBootstrap } = useContext();
const route = useRoute();
const router = useRouter();
const form = ref(null);
const error = ref("");
const saving = ref(false);
const view = ref(null);
const original = ref(null);
const pick = usePick();
const batch = useBatchNote();
const region = ref(String(route.query.jurisdiction || session.jurisdiction || "").toUpperCase());
const search = ref("");
const load = async () => {
  const [orgs, versions] = await Promise.all([fetchOrgs(""), fetchRuleVersions()]);
  return { orgs, versions };
};

function regionRows(data) {
  const list = (data && data.orgs) || [];
  return region.value ? list.filter((row) => row.jurisdiction === region.value) : list;
}

function regionCount(data, code) {
  return ((data && data.orgs) || []).filter((row) => row.jurisdiction === code).length;
}

function versionCount(data, org) {
  return ((data && data.versions) || []).filter((row) => row.institution === org.name).length;
}

function shownOrgs(data) {
  const key = search.value.trim().toLowerCase();
  const list = regionRows(data);
  if (!key) return list;
  return list.filter((row) => [row.id, row.name, jurLabel(row.jurisdiction)].join(" ").toLowerCase().indexOf(key) >= 0);
}

const jurLabel = (code) => (session.jurisdictions.find((item) => item.code === code) || {}).label || code;
const orderedJurisdictions = computed(() => {
  const list = (session.jurisdictions || []).slice();
  const index = list.findIndex((item) => item.code === region.value);
  if (index > 0) list.unshift(list.splice(index, 1)[0]);
  return list;
});

function blank() {
  return {
    creating: true,
    id: "",
    name: "",
    jurisdiction: region.value || session.jurisdiction || (session.jurisdictions[0] ? session.jurisdictions[0].code : "")
  };
}

function create() {
  error.value = "";
  original.value = null;
  form.value = blank();
}

function edit(row) {
  error.value = "";
  original.value = row;
  form.value = { ...row, creating: false };
}

function closeForm() {
  form.value = null;
  original.value = null;
}

function changeRegion(code) {
  const next = String(code || "").toUpperCase();
  if (next === region.value) return;
  region.value = next;
  pick.clear();
  batch.clear();
  const query = { ...route.query };
  if (next) query.jurisdiction = next;
  else delete query.jurisdiction;
  router.replace({ query });
}

watch(() => route.query.jurisdiction, (code) => {
  if (route.path !== "/orgs") return;
  if (code === undefined) {
    region.value = "";
    pick.clear();
    return;
  }
  const next = String(code || "").toUpperCase();
  if (!next || next === region.value) return;
  region.value = next;
  pick.clear();
});

function payload(row) {
  return { id: row.id, name: row.name, jurisdiction: row.jurisdiction };
}

useAgentForm(() => ({
  forms: [{
    id: "org",
    title: "机构",
    fields: [
      { key: "id", label: "编号" },
      { key: "name", label: "名称" },
      { key: "jurisdiction", label: "地区", options: session.jurisdictions.map((item) => item.code) }
    ],
    apply(values) {
      error.value = "";
      form.value = fillForm(blank(), values);
    },
    save: finishSave(() => save(), error)
  }]
}));

async function refresh() {
  await loadBootstrap();
  if (view.value) await view.value.reload();
}

async function save() {
  error.value = "";
  saving.value = true;
  try {
    const body = payload(form.value);
    if (form.value.creating) await createOrg(body);
    else await saveOrg(form.value.id, body);
    closeForm();
    await loadBootstrap();
    const org = session.orgs.find((item) => item.id === body.id);
    if (org && org.jurisdiction !== region.value) {
      region.value = org.jurisdiction;
      router.replace({ query: { ...route.query, jurisdiction: org.jurisdiction } });
    }
    if (view.value) await view.value.reload();
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const source = original.value || form.value;
  if (!source) return;
  const yes = await askConfirm("删除机构「" + source.name + "」。被规则版本或计量批次引用的机构删不掉。", {
    title: "删除机构",
    confirmText: "删除",
    danger: true
  });
  if (!yes) return;
  error.value = "";
  saving.value = true;
  try {
    await deleteOrg(source.id);
    closeForm();
    await refresh();
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}

async function removeSelected(rows) {
  const result = await runBatch(pick, rows, "id", deleteOrgs, batch, form, (row) => row.id);
  if (result) await refresh();
}
</script>

<template>
  <p v-if="error" class="notice danger">{{ error }}</p>
  <p v-if="batch.state.text" class="notice" :class="batch.state.kind">{{ batch.state.text }}</p>

  <AsyncView ref="view" :load="load">
    <template #default="{ data }">
      <header class="dl-page-head">
        <div>
          <h1>机构管理</h1>
          <p>机构和监管版本的适用机构共用这份名单。按地区筛选查看，非当前地区的机构也可直接维护。</p>
          <div class="dl-underline" aria-hidden="true"></div>
        </div>
        <div class="dl-head-actions">
          <button type="button" class="btn dl-danger-outline" :disabled="!pick.visibleIds(shownOrgs(data)).length" @click="removeSelected(shownOrgs(data))">
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 4.5h10M6 4.5V3.4c0-.5.4-.9.9-.9h2.2c.5 0 .9.4.9.9v1.1M4.5 4.5l.6 8c0 .6.5 1 1 1h4.8c.5 0 1-.4 1-1l.6-8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
            删除所选
          </button>
          <button type="button" class="btn primary dl-cta" @click="create">＋ 新建机构</button>
        </div>
      </header>

      <div class="dl-filterbar">
        <div class="dl-seg" role="group" aria-label="按地区筛选">
          <button
            v-for="item in orderedJurisdictions"
            :key="item.code"
            type="button"
            :class="{ on: region === item.code }"
            @click="changeRegion(item.code)"
          >{{ item.label }} <b>{{ regionCount(data, item.code) }}</b></button>
          <button type="button" :class="{ on: !region }" @click="changeRegion('')">全部地区 <b>{{ data.orgs.length }}</b></button>
        </div>
        <span class="dl-summary">共 {{ regionRows(data).length }} 个机构</span>
        <span class="spacer"></span>
        <label class="dl-search">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.6" stroke="currentColor" stroke-width="1.5"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          <input v-model="search" type="search" placeholder="搜索机构编号或名称" aria-label="搜索机构" />
        </label>
      </div>

      <div class="dl-table-wrap">
        <table class="dl-table narrow">
          <thead>
            <tr>
              <th class="pick" scope="col"><input type="checkbox" :checked="pick.allOn(shownOrgs(data))" aria-label="全选" @change="pick.toggleAll(shownOrgs(data))" /></th>
              <th scope="col">编号</th>
              <th scope="col">名称</th>
              <th scope="col">地区</th>
              <th scope="col">适用规则版本</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!shownOrgs(data).length">
              <td colspan="5" class="dl-empty">
                <template v-if="search">没有匹配「{{ search }}」的机构。<button type="button" class="dl-link" @click="search = ''">清除搜索</button></template>
                <template v-else>这个地区还没有机构。点「新建机构」添加，机构编号全局唯一、名称同地区唯一。</template>
              </td>
            </tr>
            <tr v-for="row in shownOrgs(data)" :key="row.id" class="clickable" @click="edit(row)">
              <td class="pick" @click.stop><input type="checkbox" :checked="pick.on(row.id)" :aria-label="'选择 ' + row.name" @change="pick.toggle(row.id)" /></td>
              <td><span class="dl-code">{{ row.id }}</span></td>
              <td>{{ row.name }}</td>
              <td>{{ jurLabel(row.jurisdiction) }}</td>
              <td>{{ versionCount(data, row) }} 个版本</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="dl-scroll-hint">左右滑动查看完整列</p>
    </template>
  </AsyncView>
  <RuleForm
    :open="!!form"
    :title="form ? (form.creating ? '新建机构' : (original ? original.name : form.name)) : ''"
    :error="error"
    :saving="saving"
    :creating="!!(form && form.creating)"
    @close="closeForm"
    @save="save"
    @remove="remove"
  >
    <template v-if="form">
      <label class="field">编号
        <input v-model="form.id" type="text" :disabled="!form.creating" />
      </label>
      <label class="field">名称
        <input v-model="form.name" type="text" />
        <span v-if="!form.creating && original && form.name !== original.name" class="hint">修改尚未保存；删除按原机构「{{ original.name }}」处理。</span>
      </label>
      <label class="field">地区
        <select v-model="form.jurisdiction">
          <option v-for="item in session.jurisdictions" :key="item.code" :value="item.code">{{ item.label }}</option>
        </select>
      </label>
    </template>
  </RuleForm>
</template>

<script setup>
import { ref } from "vue";
import { useRouter } from "vue-router";
import { createRuleVersion, deleteRuleVersion, fetchRuleVersions, saveRuleVersion } from "@/api/rule";
import { useContext } from "@/composables/useContext";
import { useBatchNote } from "@/composables/usePick";
import AsyncView from "@/components/AsyncView.vue";
import RuleForm from "@/components/RuleForm.vue";
import { fillForm, finishSave, useAgentForm } from "@/composables/useAgentForm";
import { askConfirm } from "@/utils/confirm";
import { configStatusLabel, effectiveConfigStatus } from "@/utils/versionText";

const { session } = useContext();
const router = useRouter();
const q = ref("");
const form = ref(null);
const error = ref("");
const saving = ref(false);
const busyRow = ref("");
const view = ref(null);
const region = ref("");
const batch = useBatchNote();
const load = () => fetchRuleVersions();
const labels = { draft: "草稿", published: "已发布", superseded: "已被取代", disabled: "已停用" };

function todayKey() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
}

const asOf = todayKey();

/** published 且有生效日期时才判断时效；草稿、停用不参与。日期是 YYYY-MM-DD，可直接比较。 */
function effectiveState(row) {
  if (!row || row.status !== "published" || !row.effectiveFrom) return "";
  const today = todayKey();
  if (row.effectiveFrom > today) return "future";
  if (row.effectiveTo && row.effectiveTo < today) return "ended";
  return "current";
}

function effectiveLabel(row) {
  const state = effectiveState(row);
  if (state === "current") return "现行";
  if (state === "future") return "未生效";
  if (state === "ended") return "已到期";
  return "";
}

function periodText(row) {
  if (!row.effectiveFrom) {
    return row.effectiveTo ? "至 " + row.effectiveTo : "未设生效日期";
  }
  return row.effectiveFrom + (row.effectiveTo ? " 至 " + row.effectiveTo : " 起");
}

/** 维护人列只显示姓名，完整角色放 title。 */
function personOf(author) {
  const text = String(author || "");
  const cut = text.lastIndexOf("·");
  return cut >= 0 ? text.slice(cut + 1).trim() : text;
}

function byRegion(rows) {
  const list = rows || [];
  return region.value ? list.filter((row) => row.jurisdiction === region.value) : list;
}

function regionCount(rows, code) {
  return (rows || []).filter((row) => row.jurisdiction === code).length;
}

function summary(rows) {
  const list = byRegion(rows);
  return {
    published: list.filter((row) => row.status === "published").length,
    draft: list.filter((row) => row.status === "draft").length,
    total: list.length
  };
}

function shown(rows) {
  const list = byRegion(rows);
  const key = q.value.trim().toLowerCase();
  if (!key) return list;
  return list.filter((row) => {
    const hay = [row.version, row.name, row.author, row.institution, jurisdictionLabel(row.jurisdiction)];
    return hay.join(" ").toLowerCase().indexOf(key) >= 0;
  });
}

function rowKey(event, row) {
  if (event.target !== event.currentTarget) return;
  openWorkbench(row);
}

function jurisdictionLabel(code) {
  return (session.jurisdictions.find((item) => item.code === code) || {}).label || code || "—";
}

function institutionOf(code) {
  const current = session.orgs.find((item) => item.id === session.orgId && item.jurisdiction === code);
  if (current) return current.name;
  const first = session.orgs.find((item) => item.jurisdiction === code);
  return first ? first.name : "";
}

function institutionOptions() {
  if (!form.value) return [];
  const names = session.orgs
    .filter((item) => item.jurisdiction === form.value.jurisdiction)
    .map((item) => item.name);
  if (form.value.institution && names.indexOf(form.value.institution) < 0) names.unshift(form.value.institution);
  return names;
}

function alignInstitution() {
  if (!form.value) return;
  const names = session.orgs
    .filter((item) => item.jurisdiction === form.value.jurisdiction)
    .map((item) => item.name);
  if (names.length && names.indexOf(form.value.institution) < 0) form.value.institution = names[0];
}

function blank() {
  const jurisdiction = session.jurisdiction || "HK";
  return {
    creating: true,
    id: "",
    jurisdiction,
    version: "",
    name: "",
    ruleType: "",
    effectiveFrom: "",
    effectiveTo: "",
    status: "draft",
    institution: institutionOf(jurisdiction),
    rulesetFile: "",
    publishedAt: "",
    author: "",
    changelog: ""
  };
}

function create() {
  error.value = "";
  form.value = null;
  router.push({ name: "version-new-workbench" });
}

useAgentForm(() => ({
  forms: [{
    id: "version",
    title: "监管规则配置",
    fields: [
      { key: "id", label: "编号" },
      { key: "jurisdiction", label: "地区", options: session.jurisdictions.map((item) => item.code) },
      { key: "version", label: "版本编号" },
      { key: "name", label: "规则名称" },
      { key: "ruleType", label: "规则类型" },
      { key: "status", label: "状态", options: Object.keys(labels) },
      { key: "effectiveFrom", label: "生效日期" },
      { key: "effectiveTo", label: "失效日期" },
      { key: "institution", label: "适用机构", options: session.orgs.filter((item) => item.jurisdiction === session.jurisdiction).map((item) => item.name) },
      { key: "rulesetFile", label: "规则文件" },
      { key: "publishedAt", label: "发布时间" },
      { key: "author", label: "维护人" },
      { key: "changelog", label: "变更说明" }
    ],
    apply(values) {
      error.value = "";
      form.value = fillForm(blank(), values);
    },
    save: finishSave(() => save(), error)
  }]
}));

function payload(row) {
  return {
    id: row.id,
    jurisdiction: row.jurisdiction,
    version: row.version,
    name: row.name,
    ruleType: row.ruleType,
    effectiveFrom: row.effectiveFrom || null,
    effectiveTo: row.effectiveTo || null,
    status: row.status,
    institution: row.institution,
    rulesetFile: row.rulesetFile,
    publishedAt: row.publishedAt,
    author: row.author,
    changelog: row.changelog
  };
}

async function refresh() {
  if (view.value) await view.value.reload();
}

async function save() {
  error.value = "";
  saving.value = true;
  try {
    const body = payload(form.value);
    const saved = form.value.creating
      ? await createRuleVersion(body)
      : await saveRuleVersion(form.value.id, body);
    form.value = null;
    await refresh();
    if (saved && saved.id) openWorkbench(saved);
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}

async function remove() {
  const yes = await askConfirm("删除版本「" + form.value.version + "」。被产品、EAD、专属规则或计量批次引用的版本删不掉。", {
    title: "删除版本",
    confirmText: "删除",
    danger: true
  });
  if (!yes) return;
  error.value = "";
  saving.value = true;
  try {
    await deleteRuleVersion(form.value.id);
    form.value = null;
    await refresh();
  } catch (err) {
    error.value = err.message;
  } finally {
    saving.value = false;
  }
}

function openWorkbench(row) {
  if (!row) return;
  session.versionId = row.id;
  session.jurisdiction = row.jurisdiction;
  router.push({ name: "version-workbench", params: { id: row.id } });
}

async function toggleStatus(row) {
  if (busyRow.value) return;
  const disabling = row.status !== "disabled";
  const message = disabling
    ? (row.status === "published"
      ? "停用「" + row.version + "」会同时撤回发布快照，这一版不能再用于新建任务；已创建的任务仍按原发布快照复现。"
      : "停用「" + row.version + "」后，这一版不能再用于新建任务。")
    : "启用「" + row.version + "」后恢复为草稿，可继续编辑，校验通过后再发布。";
  const yes = await askConfirm(
    message,
    { title: disabling ? "停用版本" : "启用版本", confirmText: disabling ? "停用" : "启用", danger: disabling }
  );
  if (!yes) return;
  error.value = "";
  busyRow.value = row.id;
  try {
    await saveRuleVersion(row.id, { ...payload(row), status: disabling ? "disabled" : "draft" });
    await refresh();
  } catch (err) {
    error.value = err.message;
  } finally {
    busyRow.value = "";
  }
}

async function removeRow(row) {
  if (busyRow.value) return;
  const yes = await askConfirm("删除版本「" + row.version + "」。被规则文档、EAD、专属规则、快照、任务或计量批次引用的版本删不掉。", {
    title: "删除版本",
    confirmText: "删除",
    danger: true
  });
  if (!yes) return;
  error.value = "";
  busyRow.value = row.id;
  try {
    await deleteRuleVersion(row.id);
    await refresh();
  } catch (err) {
    error.value = err.message;
  } finally {
    busyRow.value = "";
  }
}
</script>

<template>
  <p v-if="error" class="notice danger">{{ error }}</p>
  <p v-if="batch.state.text" class="notice" :class="batch.state.kind">{{ batch.state.text }}</p>

  <header class="dl-page-head">
    <div>
      <h1>银行 Bank Return 监管规则配置管理</h1>
      <p>统一维护各监管辖区的资本充足率与流动性规则版本，同一版本内集中配置并发布生效。</p>
      <div class="dl-underline" aria-hidden="true"></div>
    </div>
    <button type="button" class="btn primary dl-cta" @click="create">＋ 新建规则版本</button>
  </header>

  <AsyncView ref="view" :load="load">
    <template #default="{ data }">
      <div class="dl-filterbar">
        <div class="dl-seg" role="group" aria-label="按地区筛选">
          <button type="button" :class="{ on: !region }" @click="region = ''">全部地区 <b>{{ data.length }}</b></button>
          <button
            v-for="item in session.jurisdictions"
            :key="item.code"
            type="button"
            :class="{ on: region === item.code }"
            @click="region = item.code"
          >{{ item.label }} <b>{{ regionCount(data, item.code) }}</b></button>
        </div>
        <span class="dl-summary">
          已发布 {{ summary(data).published }} · 草稿 {{ summary(data).draft }} · 总计 {{ summary(data).total }} 版
          <span class="dl-asof">按 {{ asOf }} 判断</span>
        </span>
        <span class="spacer"></span>
        <label class="dl-search">
          <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.6" stroke="currentColor" stroke-width="1.5"/><path d="m10.5 10.5 3 3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>
          <input v-model="q" type="search" placeholder="搜索版本编号、规则名称或机构" aria-label="搜索版本" />
        </label>
      </div>

      <div class="dl-table-wrap">
        <table class="dl-table">
          <colgroup>
            <col style="width: 6%" />
            <col style="width: 10%" />
            <col style="width: 23%" />
            <col style="width: 17%" />
            <col style="width: 12%" />
            <col style="width: 8%" />
            <col style="width: 6%" />
            <col style="width: 8%" />
            <col style="width: 10%" />
          </colgroup>
          <thead>
            <tr>
              <th scope="col">地区</th>
              <th scope="col">版本编号</th>
              <th scope="col">规则名称</th>
              <th scope="col">生效日期</th>
              <th scope="col">适用机构</th>
              <th scope="col">状态</th>
              <th scope="col">配置状态</th>
              <th scope="col">维护人</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-if="!shown(data).length">
              <td colspan="9" class="dl-empty">
                <template v-if="q || region">
                  没有符合筛选条件的版本。
                  <button type="button" class="dl-link" @click="q = ''; region = ''">清除筛选</button>
                </template>
                <template v-else>还没有规则版本。新建一版，先从地区和生效日期开始。</template>
              </td>
            </tr>
            <tr
              v-for="row in shown(data)"
              :key="row.id"
              class="clickable"
              tabindex="0"
              @click="openWorkbench(row)"
              @keydown.enter.prevent="rowKey($event, row)"
              @keydown.space.prevent="rowKey($event, row)"
            >
              <td>{{ jurisdictionLabel(row.jurisdiction) }}</td>
              <td><span class="dl-code">{{ row.version }}</span></td>
              <td class="dl-namecell">
                <strong class="dl-name">{{ row.name }}</strong>
                <span class="dl-meta">{{ row.id }} · 修订 {{ row.revision || 1 }}</span>
              </td>
              <td>{{ periodText(row) }}</td>
              <td :title="row.institution">{{ row.institution }}</td>
              <td>
                <span class="dl-status" :class="{ ok: row.status === 'published' }">
                  <svg v-if="row.status === 'published'" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.4"/><path d="m5.3 8.1 1.8 1.8 3.7-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  {{ labels[row.status] || row.status }}
                </span>
                <span v-if="effectiveLabel(row)" class="dl-eff" :class="effectiveState(row)">{{ effectiveLabel(row) }}</span>
              </td>
              <td>{{ configStatusLabel(effectiveConfigStatus(row)) }}</td>
              <td :title="row.author">{{ personOf(row.author) }}</td>
              <td class="dl-ops" @click.stop>
                <button type="button" class="dl-link" @click="openWorkbench(row)">维护</button>
                <button type="button" class="dl-link muted" :disabled="busyRow === row.id" @click="toggleStatus(row)">{{ row.status === "disabled" ? "启用" : "停用" }}</button>
                <button type="button" class="dl-link muted" :disabled="busyRow === row.id" @click="removeRow(row)">删除</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="dl-scroll-hint">左右滑动查看完整列</p>
    </template>
  </AsyncView>
  <RuleForm
    :open="!!form"
    :title="form && form.creating ? '新建版本' : '编辑版本'"
    :error="error"
    :saving="saving"
    :creating="!!(form && form.creating)"
    @close="form = null"
    @save="save"
    @remove="remove"
  >
    <template v-if="form">
      <label class="field">编号
        <input v-model="form.id" type="text" :disabled="!form.creating" />
      </label>
      <label class="field">地区
        <select v-model="form.jurisdiction" @change="alignInstitution">
          <option v-for="item in session.jurisdictions" :key="item.code" :value="item.code">{{ item.label }}</option>
        </select>
      </label>
      <label class="field">版本编号
        <input v-model="form.version" type="text" />
      </label>
      <label class="field">规则名称
        <input v-model="form.name" type="text" />
      </label>
      <label class="field">规则类型
        <input v-model="form.ruleType" type="text" />
      </label>
      <label class="field">状态
        <select v-model="form.status">
          <option v-for="(label, key) in labels" :key="key" :value="key">{{ label }}</option>
        </select>
      </label>
      <label class="field">生效日期
        <input v-model="form.effectiveFrom" type="date" />
      </label>
      <label class="field">失效日期
        <input v-model="form.effectiveTo" type="date" />
      </label>
      <label class="field">适用机构
        <select v-model="form.institution">
          <option v-for="name in institutionOptions()" :key="name" :value="name">{{ name }}</option>
        </select>
        <span class="hint">与左上角机构同一份名单。没有要选的，先到「机构」里添加。</span>
      </label>
      <label class="field">规则文件
        <input v-model="form.rulesetFile" type="text" />
      </label>
      <label class="field">发布时间
        <input v-model="form.publishedAt" type="text" />
      </label>
      <label class="field">维护人
        <input v-model="form.author" type="text" />
      </label>
      <label class="field full">变更说明
        <textarea v-model="form.changelog"></textarea>
      </label>
    </template>
  </RuleForm>
</template>

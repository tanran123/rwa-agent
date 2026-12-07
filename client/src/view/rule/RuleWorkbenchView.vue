<script setup>
import { computed, ref } from "vue";
import { useRoute, useRouter } from "vue-router";
import {
  createRuleVersion, fetchRuleVersionOverview, publishRuleVersion,
  saveRuleVersion, validateRuleVersion, withdrawRuleVersion
} from "@/api/rule";
import { useContext } from "@/composables/useContext";
import AsyncView from "@/components/AsyncView.vue";
import VersionInfoForm from "@/components/VersionInfoForm.vue";
import VersionModules from "@/components/VersionModules.vue";
import { askConfirm } from "@/utils/confirm";
import { configStatusLabel, effectiveConfigStatus } from "@/utils/versionText";

const route = useRoute();
const router = useRouter();
const { session, loadBootstrap } = useContext();
const view = ref(null);
const error = ref("");
const message = ref("");
const busy = ref(false);
const creating = ref(false);
const editing = ref(false);
const isNew = computed(() => route.name === "version-new-workbench" || route.params.id === "new");
const form = ref(blankForm());
const formError = ref("");
const saving = ref(false);
const validation = ref(null);
const validationAt = ref("");
const detailOpen = ref(false);
const statusLabels = { draft: "草稿", published: "已发布", superseded: "已被取代", disabled: "已停用" };

function periodText(version) {
  if (!version) return "—";
  if (!version.effectiveFrom) return version.effectiveTo ? "至 " + version.effectiveTo : "未设生效日期";
  return version.effectiveFrom + (version.effectiveTo ? " 至 " + version.effectiveTo : " 起");
}

function jurisdictionLabel(code) {
  return (session.jurisdictions.find((item) => item.code === code) || {}).label || code || "—";
}

function blankForm() {
  return {
    id: "",
    jurisdiction: session.jurisdiction || "HK",
    version: "",
    name: "",
    ruleType: "",
    effectiveFrom: "",
    effectiveTo: "",
    status: "draft",
    institution: "",
    rulesetFile: "",
    publishedAt: "",
    author: "",
    changelog: ""
  };
}

function stamp() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return String(d.getFullYear()) + pad(d.getMonth() + 1) + pad(d.getDate()) + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
}

function payload(row) {
  const code = row.jurisdiction || "";
  return {
    id: row.id || "rv-" + code.toLowerCase() + "-" + stamp(),
    jurisdiction: code,
    version: row.version || "",
    name: row.name,
    ruleType: row.ruleType || "",
    effectiveFrom: row.effectiveFrom || null,
    effectiveTo: row.effectiveTo || null,
    status: row.status,
    institution: row.institution || "",
    rulesetFile: row.rulesetFile || "",
    publishedAt: row.publishedAt || "",
    author: row.author || "",
    changelog: row.changelog || ""
  };
}

function startEdit(row) {
  if (!row || (row.status !== "draft" && row.status !== "disabled")) return;
  error.value = "";
  formError.value = "";
  form.value = {
    ...row,
    effectiveFrom: row.effectiveFrom || "",
    effectiveTo: row.effectiveTo || "",
    creating: false
  };
  editing.value = true;
}

function cancelForm() {
  formError.value = "";
  if (isNew.value) {
    router.push("/versions");
    return;
  }
  editing.value = false;
}

async function saveForm(status) {
  if (saving.value || !form.value) return;
  formError.value = "";
  if (!form.value.jurisdiction) {
    formError.value = "地区不能为空";
    return;
  }
  if (!String(form.value.name || "").trim()) {
    formError.value = "规则名称不能为空";
    return;
  }
  if (isNew.value) form.value.status = status || "draft";
  saving.value = true;
  try {
    if (isNew.value) {
      const saved = await createRuleVersion(payload(form.value));
      session.jurisdiction = saved.jurisdiction;
      session.versionId = saved.id;
      await loadBootstrap();
      session.jurisdiction = saved.jurisdiction;
      session.versionId = saved.id;
      router.replace({ name: "version-workbench", params: { id: saved.id } });
    } else {
      const saved = await saveRuleVersion(form.value.id, payload(form.value));
      await loadBootstrap();
      session.jurisdiction = saved.jurisdiction;
      session.versionId = saved.id;
      editing.value = false;
      if (view.value) await view.value.reload();
    }
  } catch (err) {
    formError.value = err.message;
  } finally {
    saving.value = false;
  }
}

async function load() {
  if (isNew.value) return null;
  const overview = await fetchRuleVersionOverview(route.params.id);
  validation.value = overview.validation;
  return overview;
}

function scopeTo(row) {
  session.jurisdiction = row.jurisdiction;
  session.versionId = row.id;
}

function openConfig(row, path) {
  scopeTo(row);
  if (path === "/exposure-config") {
    router.push({ path: path, query: { jurisdiction: row.jurisdiction, version: row.version } });
    return;
  }
  router.push(path);
}

function openModule(row, path) {
  if (!row) return;
  openConfig(row, path);
}

async function reload() {
  if (view.value) await view.value.reload();
}

/** 发布/撤回接口已经返回最新概览；先写入页面，避免等待二次加载时状态还是旧的。 */
function applyOverview(next) {
  if (!next || !next.version) return;
  if (next.validation) validation.value = next.validation;
  if (view.value && typeof view.value.setData === "function") view.value.setData(next);
}

async function runValidate() {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  message.value = "";
  try {
    validation.value = await validateRuleVersion(route.params.id);
    validationAt.value = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    message.value = validation.value.ok ? "校验通过" : "校验发现 " + validation.value.errors.length + " 个阻断问题";
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}

async function runWithdraw() {
  const yes = await askConfirm("撤回发布后当前版本恢复可编辑，新任务暂停创建；已有任务仍按原发布快照复现。", {
    title: "撤回发布", confirmText: "撤回发布", danger: true
  });
  if (!yes) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await withdrawRuleVersion(route.params.id);
    editing.value = false;
    applyOverview(result);
    await loadBootstrap();
    message.value = "已撤回发布，当前版本恢复可编辑";
    await reload();
    applyOverview(result);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}

async function runPublish() {
  const yes = await askConfirm("发布后当前版本只读，并生成正式配置快照。", {
    title: "发布版本", confirmText: "发布"
  });
  if (!yes) return;
  busy.value = true;
  error.value = "";
  try {
    const result = await publishRuleVersion(route.params.id);
    editing.value = false;
    applyOverview(result);
    await loadBootstrap();
    message.value = "已发布，正式配置快照已生成";
    await reload();
    applyOverview(result);
  } catch (err) {
    error.value = err.message;
  } finally {
    busy.value = false;
  }
}





</script>

<template>
  <div class="wb-page">
    <p v-if="error" class="notice danger">{{ error }}</p>
    <p v-if="message" class="notice info">{{ message }}</p>

    <template v-if="isNew">
      <p class="notice info">
        先录入版本核心信息。保存后进入监管规则维护工作台，再配置资本充足率和流动性的各项参数。
      </p>
      <VersionInfoForm
        :form="form"
        :error="formError"
        :saving="saving"
        creating
        @save="saveForm"
        @cancel="cancelForm"
      />
      <VersionModules disabled />
    </template>

    <template v-else>
      <AsyncView ref="view" :load="load">
        <template #default="{ data }">
          <template v-if="data">
            <div class="wb-pathbar">
              <div class="wb-crumb">
                <button type="button" @click="router.push('/versions')">监管规则配置管理</button>
                <span class="sep">/</span>
                <span class="current">监管规则维护工作台</span>
              </div>
              <div class="wb-pathmeta">
                <span>{{ data.version.version }}</span>
                <span class="sep">·</span>
                <span>{{ data.version.institution || "—" }}</span>
                <span class="sep">·</span>
                <span class="wb-pathstatus" :class="{ ok: data.version.status === 'published' }">
                  <i aria-hidden="true"></i>
                  {{ statusLabels[data.version.status] || data.version.status }}{{ data.version.status === "published" ? "只读" : "" }}
                </span>
              </div>
            </div>

            <header class="wb-head">
              <div class="wb-head-main">
                <h1>监管规则维护工作台</h1>
                <span class="wb-chip">{{ data.version.version }}</span>
                <span class="wb-rule">{{ data.version.name }}</span>
              </div>
              <div class="wb-head-actions">
                <button type="button" class="btn sm" :aria-expanded="detailOpen" @click="detailOpen = !detailOpen">
                  展开详细
                  <svg class="wb-chev" :class="{ open: detailOpen }" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
                </button>
                <button
                  v-if="data.version.status === 'draft' || data.version.status === 'disabled'"
                  type="button"
                  class="btn sm"
                  @click="startEdit(data.version)"
                >
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M11.3 2.7a1.4 1.4 0 0 1 2 2L6 12l-2.6.6L4 10z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>
                  编辑版本信息
                </button>
                <button type="button" class="btn sm ghost" @click="router.push('/versions')">返回版本列表</button>
              </div>
            </header>
            <p class="wb-subtitle">资本充足率和流动性两大监管支柱模块统一在同一版本内维护、校验与发布快照。</p>

            <div v-if="detailOpen" class="wb-detail">
              <div><span>司法管辖区</span><b>{{ jurisdictionLabel(data.version.jurisdiction) }}</b></div>
              <div><span>生效日期</span><b>{{ periodText(data.version) }}</b></div>
              <div><span>规则文件</span><b class="wb-mono">{{ data.version.rulesetFile || "—" }}</b></div>
              <div><span>维护人</span><b>{{ data.version.author || "—" }}</b></div>
              <div><span>发布时间</span><b>{{ data.version.publishedAt || "—" }}</b></div>
              <div><span>变更说明</span><b>{{ data.version.changelog || "—" }}</b></div>
            </div>

            <VersionInfoForm
              v-if="editing"
              :form="form"
              :error="formError"
              :saving="saving"
              @save="saveForm"
              @cancel="cancelForm"
            />

            <section class="panel wb-gov">
              <div class="panel-head">
                <h3>版本治理</h3>
                <span class="wb-gov-meta">完整度 {{ data.validation.completeness || 0 }}%</span>
                <span class="wb-gov-meta">配置修订 {{ data.revision }}</span>
                <span v-if="validation && validation.ok" class="wb-gov-ok">
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="6.4" stroke="currentColor" stroke-width="1.4"/><path d="m5.3 8.1 1.8 1.8 3.7-4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  校验通过 · 实时校验
                </span>
                <span v-else-if="validation" class="wb-gov-bad">存在 {{ (validation.errors || []).length }} 个阻断问题</span>
                <span class="spacer"></span>
                <button type="button" class="btn sm" :disabled="busy" title="按当前配置实时校验，不写入版本记录" @click="runValidate">
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.5-3.6M13 2.8V6h-3.2" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  重新校验
                </button>
                <button v-if="data.version.status === 'draft'" type="button" class="btn sm primary" :disabled="busy" title="发布后版本只读并生成正式配置快照" @click="runPublish">发布</button>
                <button v-if="data.version.status === 'published'" type="button" class="btn sm wb-withdraw" :disabled="busy" @click="runWithdraw">
                  <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3 2.5 6.5 6 10M2.5 6.5H10a3.5 3.5 0 0 1 0 7H8" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
                  撤回发布（进入编辑）
                </button>
              </div>
              <div class="panel-body">
                <div class="wb-gov-grid">
                  <div>
                    <span>配置状态</span>
                    <b>{{ configStatusLabel(effectiveConfigStatus(data.version)) }}<em v-if="data.version.status === 'published'">（只读保护）</em></b>
                  </div>
                  <div><span>版本修订号</span><b>v{{ data.version.revision }}</b></div>
                  <div><span>发布快照</span><b class="wb-mono">{{ data.version.publishedSnapshotId || "—" }}</b></div>
                  <div><span>适用机构 · 生效日期</span><b>{{ data.version.institution || "—" }} {{ periodText(data.version) }}</b></div>
                </div>

                <div v-if="validation && validation.errors && validation.errors.length" class="wb-issues">
                  <div class="wb-issues-head">阻断问题</div>
                  <ul>
                    <li v-for="text in validation.errors.slice(0, 8)" :key="text">{{ text }}</li>
                  </ul>
                  <p v-if="validation.errors.length > 8" class="wb-issues-more">另有 {{ validation.errors.length - 8 }} 条未展开。</p>
                  <details v-if="validation.warnings && validation.warnings.length">
                    <summary>另有 {{ validation.warnings.length }} 条提示</summary>
                    <ul>
                      <li v-for="text in validation.warnings.slice(0, 5)" :key="text">{{ text }}</li>
                    </ul>
                  </details>
                </div>
                <p v-if="validationAt" class="wb-gov-time">校验于 {{ validationAt }}</p>
              </div>
            </section>

            <VersionModules
              :version="data.version.version"
              :modules="data.modules"
              :published="data.version.status === 'published'"
              @open="openModule(data.version, $event)"
            />
          </template>
        </template>
      </AsyncView>
    </template>
  </div>
</template>

<style scoped>
.wb-page { --wb-line: #e8e8e8; --wb-red: #a11a2c; }

/* 浅色路径条 */
.wb-pathbar {
  display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap;
  margin: -24px -32px 18px; padding: 0 32px; min-height: 42px;
  background: #f7f7f7; color: #555; border-bottom: 1px solid #e6e6e6;
}
.wb-crumb { display: flex; align-items: center; gap: 9px; font-size: 12.5px; color: #666; }
.wb-crumb button { border: 0; background: none; padding: 0; font: inherit; color: var(--dl-green-ink); cursor: pointer; }
.wb-crumb button:hover { color: #1a1a1a; text-decoration: underline; }
.wb-crumb .sep { color: #b5b5b5; }
.wb-crumb .current { color: #1a1a1a; font-weight: 600; }
.wb-pathmeta { display: flex; align-items: center; gap: 9px; font-size: 12px; color: #666; }
.wb-pathmeta .sep { color: #b5b5b5; }
.wb-pathstatus { display: inline-flex; align-items: center; gap: 6px; }
.wb-pathstatus i { width: 7px; height: 7px; border-radius: 50%; background: #b5b5b5; }
.wb-pathstatus.ok { color: var(--dl-green-ink); font-weight: 600; }
.wb-pathstatus.ok i { background: var(--dl-green); }

/* 标题 */
.wb-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 16px; flex-wrap: wrap; padding: 2px 2px 0;
}
.wb-head-main { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; min-width: 0; }
.wb-head h1 { margin: 0; font-size: 25px; font-weight: 700; letter-spacing: -.02em; color: #1a1a1a; }
.wb-chip {
  display: inline-flex; align-items: center; height: 24px; padding: 0 9px;
  border-radius: 2px; background: var(--dl-green-soft); color: var(--dl-green-ink);
  font-size: 12px; font-weight: 700;
}
.wb-rule { font-size: 15px; font-weight: 600; color: #1a1a1a; }
.wb-head-actions { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.wb-head-actions .btn svg { width: 14px; height: 14px; margin-right: 5px; }
.wb-chev { transition: transform .15s ease; }
.wb-chev.open { transform: rotate(180deg); }
.wb-subtitle { margin: 8px 2px 18px; font-size: 13px; line-height: 1.6; color: #666; }

.wb-detail {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1px;
  margin-bottom: 16px; background: var(--wb-line); border: 1px solid var(--wb-line);
}
.wb-detail > div { background: #fff; padding: 11px 14px; min-width: 0; }
.wb-detail span { display: block; font-size: 11px; color: #888; }
.wb-detail b { display: block; margin-top: 4px; font-size: 12.5px; font-weight: 600; color: #1a1a1a; overflow: hidden; text-overflow: ellipsis; }
.wb-detail > div:last-child { grid-column: 1 / -1; }

/* 版本治理 */
.wb-gov { margin-bottom: 16px; }
.wb-gov .panel-head { gap: 14px; flex-wrap: wrap; }
.wb-gov-meta { font-size: 12px; color: #555; padding-left: 14px; border-left: 1px solid #e0e0e0; }
.wb-gov-ok {
  display: inline-flex; align-items: center; gap: 5px; padding-left: 14px;
  border-left: 1px solid #e0e0e0; font-size: 12px; font-weight: 600; color: var(--dl-green-ink);
}
.wb-gov-ok svg { width: 14px; height: 14px; }
.wb-gov-bad { padding-left: 14px; border-left: 1px solid #e0e0e0; font-size: 12px; font-weight: 600; color: var(--wb-red); }
.wb-withdraw { color: #8a5a00; border-color: #e0c17a; background: #fff8e8; }
.wb-withdraw:hover { background: #fff3d6; border-color: #d4ae5c; color: #8a5a00; }
.wb-withdraw svg { width: 14px; height: 14px; margin-right: 5px; }

.wb-gov-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); }
.wb-gov-grid > div { padding: 4px 18px 4px 0; margin-right: 18px; border-right: 1px solid #e6e6e6; min-width: 0; }
.wb-gov-grid > div:last-child { border-right: 0; margin-right: 0; padding-right: 0; }
.wb-gov-grid span { display: block; font-size: 11.5px; color: #777; }
.wb-gov-grid b { display: block; margin-top: 6px; font-size: 13.5px; font-weight: 600; color: #1a1a1a; }
.wb-gov-grid em { font-style: normal; font-size: 11.5px; font-weight: 400; color: #888; }
.wb-mono { font-family: var(--mono); font-size: 11.5px; }

.wb-issues { margin-top: 18px; padding-top: 14px; border-top: 1px solid #ececec; }
.wb-issues-head { font-size: 12px; font-weight: 700; color: var(--wb-red); margin-bottom: 8px; }
.wb-issues ul { margin: 0; padding: 0; list-style: none; display: grid; gap: 6px; }
.wb-issues li {
  position: relative; padding-left: 12px;
  font-size: 12.5px; line-height: 1.6; color: #333;
}
.wb-issues li::before { content: ""; position: absolute; left: 0; top: 7px; width: 2px; height: 11px; background: var(--wb-red); }
.wb-issues-more { margin: 8px 0 0; font-size: 12px; color: #777; }
.wb-issues details { margin-top: 10px; }
.wb-issues summary { cursor: pointer; font-size: 12px; color: #666; }
.wb-issues details ul { margin-top: 8px; }
.wb-gov-time { margin: 10px 0 0; font-size: 11.5px; color: #888; }

@media (max-width: 760px) {
  .wb-pathbar { margin: -18px -16px 16px; padding: 0 16px; }
  .wb-head h1 { font-size: 21px; }
  .wb-gov-grid { grid-template-columns: 1fr 1fr; gap: 14px 0; }
  .wb-gov-grid > div { border-right: 0; margin-right: 0; padding-right: 0; }
  .wb-detail { grid-template-columns: 1fr 1fr; }
}
@media (prefers-reduced-motion: reduce) {
  .wb-chev { transition: none; }
}
</style>

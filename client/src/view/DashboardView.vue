<script setup>
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { fetchDashboard } from "@/api/dashboard";
import { useContext } from "@/composables/useContext";
import AsyncView from "@/components/AsyncView.vue";

const router = useRouter();
const { session, currentVersion } = useContext();
const view = ref(null);

const configEntries = [
  { no: "1", name: "监管规则版本", path: "/versions", desc: "版本信息、监管条款库、发布与配置快照。资本充足率和流动性的配置都挂在某一版下面。", meta: "先选版本" },
  { no: "2", name: "产品标准字段", path: "/product-config", desc: "产品注册、标准字段和字段映射，决定每条规则读取哪些字段。", meta: "规则输入" },
  { no: "3", name: "敞口划分", path: "/exposure-config", desc: "规则全景、分类矩阵和 JSON 配置：暴露分类、风险权重、参数表和监管名单。", meta: "分类与权重" },
  { no: "4", name: "EAD 计算规则", path: "/ead", desc: "按产品配置表内或表外 EAD 公式，同一产品二者互斥。", meta: "逐产品配置" },
  { no: "5", name: "信用风险缓释", path: "/crm-config", desc: "按产品绑定缓释字段，并维护合格缓释物字典。", meta: "缓释认定" },
  { no: "6", name: "流动性产品管理", path: "/liquidity-config", desc: "当前 LCR 规则版本下的产品、标准字段、规则包和清单参数。", meta: "LCR 配置" }
];

const calcEntries = [
  { no: "1", name: "任务工作台", path: "/tasks", desc: "按季度查看主任务，统计资本充足率和流动性子任务的数量与进度。", meta: "全部任务" },
  { no: "2", name: "新建主任务", path: "/tasks/new", desc: "选择季度、监管版本和机构，检查规则配置后创建主任务和初始子任务。", meta: "创建入口" },
  { no: "3", name: "计量批次管理", path: "/batches", desc: "每次计量生成的批次固定当时的规则版本，历史批次不随规则改动。", meta: "批次留痕" }
];

const versionLabels = { draft: "草稿", published: "已发布", superseded: "已被取代", disabled: "已停用" };
const taskStatus = {
  draft: { label: "待开始", tone: "muted" },
  doing: { label: "进行中", tone: "warn" },
  done: { label: "已完成", tone: "ok" }
};

const jurLabel = computed(() => {
  const hit = session.jurisdictions.find((item) => item.code === session.jurisdiction);
  return hit ? hit.label : session.jurisdiction;
});

const currentStatus = computed(() => {
  const version = currentVersion.value;
  if (!version) return "";
  return versionLabels[version.status] || version.status;
});

const tasks = computed(() => {
  const rows = view.value && view.value.tasks ? view.value.tasks : [];
  return rows.filter((task) => task.jurisdiction === session.jurisdiction);
});

const taskStats = computed(() => {
  const list = tasks.value;
  const subs = list.reduce((all, task) => all.concat(task.subs || []), []);
  const capital = subs.filter((sub) => sub.module !== "liquidity");
  const liquidity = subs.filter((sub) => sub.module === "liquidity");
  const archived = capital.filter((sub) => sub.status === "archived" || sub.status === "done");
  return {
    total: list.length,
    doing: list.filter((task) => task.status === "doing").length,
    done: list.filter((task) => task.status === "done").length,
    subs: subs.length,
    capital: capital.length,
    archived: archived.length,
    liquidity: liquidity.length,
    recent: list.slice(0, 6)
  };
});

const latestBatch = computed(() => {
  const rows = view.value && view.value.batches ? view.value.batches : [];
  const mine = rows.filter((row) => row.jurisdiction === session.jurisdiction);
  return mine[0] || null;
});

function go(path) {
  router.push(path);
}

async function load() {
  const data = await fetchDashboard();
  view.value = data;
  return data;
}
</script>

<template>
  <AsyncView :load="load">
    <template #default="{ data }">
      <section class="dash-hero">
        <div class="dash-hero-id">
          <span class="dash-hero-label">当前监管版本</span>
          <strong class="dash-hero-code">{{ (currentVersion || {}).version || "—" }}</strong>
          <span class="dash-hero-state">{{ jurLabel }}<template v-if="currentStatus">，{{ currentStatus }}</template></span>
        </div>
        <div class="dash-hero-facts">
          <span>规则节点 <b>{{ data.nodeCount }}</b>（{{ data.topRules }} 个顶层分类）</span>
          <span>标准字段 <b>{{ data.fieldCount }}</b></span>
          <span>主任务 <b>{{ taskStats.total }}</b>（进行中 {{ taskStats.doing }}，已完成 {{ taskStats.done }}）</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h3>一、监管要求配置</h3>
          <span class="sub">先配齐并发布一个监管版本，计量才有依据</span>
          <span class="spacer"></span>
          <button type="button" class="btn sm" @click="go('/versions')">进入规则配置</button>
        </div>
        <div class="panel-body">
          <p class="dash-lead">按 1 到 6 的顺序配置，越靠前越基础。同一版本可以反复改草稿；校验通过并发布后版本只读，任务计算只认已发布的配置快照。</p>
          <div v-if="!currentVersion" class="notice warn">
            <span class="ni">!</span>
            <span>当前还没有可用的监管规则版本。先新建一版并配齐规则，才能创建任务。</span>
          </div>
          <div v-else-if="currentVersion.status !== 'published'" class="notice warn">
            <span class="ni">!</span>
            <span>当前版本 {{ currentVersion.version }} 还是{{ currentStatus }}：校验并发布后，任务工作台才能创建主任务。</span>
          </div>
          <div class="grid c3 entry-grid">
            <button v-for="entry in configEntries" :key="entry.path" type="button" class="entry-card" @click="go(entry.path)">
              <span class="entry-top">
                <span class="entry-no">{{ entry.no }}</span>
                <span class="entry-name">{{ entry.name }}</span>
                <span class="entry-chev" aria-hidden="true">›</span>
              </span>
              <span class="entry-desc">{{ entry.desc }}</span>
              <span class="entry-meta">{{ entry.meta }}</span>
            </button>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <h3>二、任务计算</h3>
          <span class="sub">
            按季度建主任务，再把底稿跑成批次。<template v-if="latestBatch">最近批次 {{ latestBatch.name }}。</template>
          </span>
          <span class="spacer"></span>
          <button type="button" class="btn sm primary" @click="go('/tasks/new')">新建主任务</button>
        </div>
        <div class="panel-body">
          <p class="dash-lead">任务创建时固定监管版本和机构，之后只改名称和基准日。资本充足率子任务进入计量向导，流动性子任务打开 LCR 任务，完成的批次自动归档回对应子任务。</p>
          <div class="dash-facts">
            <span>主任务 <b>{{ taskStats.total }}</b></span>
            <span>子任务 <b>{{ taskStats.subs }}</b></span>
            <span>资本充足率已归档 <b>{{ taskStats.archived }}/{{ taskStats.capital }}</b></span>
            <span>流动性子任务 <b>{{ taskStats.liquidity }}</b></span>
          </div>
          <div class="grid c3 entry-grid">
            <button v-for="entry in calcEntries" :key="entry.path" type="button" class="entry-card" @click="go(entry.path)">
              <span class="entry-top">
                <span class="entry-name">{{ entry.name }}</span>
                <span class="entry-chev" aria-hidden="true">›</span>
              </span>
              <span class="entry-desc">{{ entry.desc }}</span>
              <span class="entry-meta">{{ entry.meta }}</span>
            </button>
          </div>
        </div>
      </section>

      <section class="panel" style="margin-bottom: 0">
        <div class="panel-head">
          <h3>最近任务</h3>
          <span v-if="taskStats.recent.length" class="sub">按更新时间列出最近 {{ taskStats.recent.length }} 个主任务</span>
          <span v-else class="sub">还没有主任务</span>
          <span class="spacer"></span>
          <button type="button" class="btn sm ghost" @click="go('/tasks')">全部任务</button>
        </div>
        <div class="panel-body tight">
          <table v-if="taskStats.recent.length" class="tbl compact">
            <thead>
              <tr><th>任务名称</th><th>基准日</th><th>版本</th><th>机构</th><th class="num">资本充足率</th><th class="num">流动性</th><th>状态</th><th>更新时间</th></tr>
            </thead>
            <tbody>
              <tr v-for="task in taskStats.recent" :key="task.id" class="clickable" @click="go('/tasks/' + task.id)">
                <td>{{ task.name }}</td>
                <td>{{ task.baseDate }}</td>
                <td class="pg-code-sm">{{ task.version }}</td>
                <td>{{ task.institution }}</td>
                <td class="num">{{ task.archivedCount }}/{{ task.capitalCount }}</td>
                <td class="num">{{ task.liquidityCount || "—" }}</td>
                <td>
                  <span class="tag" :class="(taskStatus[task.status] || {}).tone">{{ (taskStatus[task.status] || {}).label || task.status }}</span>
                </td>
                <td class="dim">{{ task.updatedAt }}</td>
              </tr>
            </tbody>
          </table>
          <div v-else class="empty">
            <div class="ei">◎</div>
            <div>还没有主任务。先完成监管要求配置并发布，再按季度新建主任务。</div>
            <div class="btn-group" style="justify-content: center; margin-top: 12px">
              <button type="button" class="btn sm primary" @click="go('/tasks/new')">新建主任务</button>
            </div>
          </div>
        </div>
      </section>
    </template>
  </AsyncView>
</template>

<style scoped>
.dash-hero {
  margin-bottom: 16px; padding: 19px 22px;
  background: #fff; border: 1px solid #e8edf4; border-radius: 14px;
}
.dash-hero-id { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
.dash-hero-label { font-size: 11.5px; color: var(--muted); }
.dash-hero-code {
  font-family: var(--pg-serif); font-size: 24px; font-weight: 400;
  letter-spacing: .01em; line-height: 1.15; color: #14201b;
}
.dash-hero-state { font-size: 12.5px; color: var(--muted); }
.dash-hero-facts {
  display: flex; flex-wrap: wrap; gap: 6px 18px;
  margin-top: 12px; padding-top: 11px; border-top: 1px solid var(--pg-line);
  font-size: 12.5px; color: #475569;
}
.dash-hero-facts span + span { padding-left: 18px; border-left: 1px solid var(--border); }
.dash-hero-facts b { font-weight: 650; color: var(--text); font-variant-numeric: tabular-nums; }

#auditBody .dash-lead {
  margin: 0 0 12px;
  max-width: 860px;
  font-size: 12.5px;
  color: var(--muted);
  line-height: 1.7;
}
.dash-facts {
  display: flex; flex-wrap: wrap; gap: 6px 18px;
  padding: 10px 14px; margin-bottom: 14px;
  background: #f8fafc; border: 1px solid var(--border); border-radius: 10px;
  font-size: 12.5px; color: #475569;
}
.dash-facts span + span { padding-left: 18px; border-left: 1px solid var(--border); }
.dash-facts b { font-weight: 650; color: var(--text); font-variant-numeric: tabular-nums; }

.panel-body .notice { margin-bottom: 14px; }
.entry-grid { margin-top: 4px; }
.entry-card {
  display: flex; flex-direction: column; gap: 8px;
  width: 100%; padding: 14px 16px;
  text-align: left; font: inherit; color: inherit;
  background: #fff; border: 1px solid var(--border); border-radius: 10px;
  cursor: pointer; transition: border-color .12s, background .12s;
}
.entry-card:hover { border-color: #bcd8cc; background: #f8fbf9; }
.entry-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.entry-top { display: flex; align-items: baseline; gap: 10px; }
.entry-no {
  min-width: 14px;
  font-family: var(--pg-serif); font-size: 15px; color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.entry-name { font-size: 13.5px; font-weight: 650; }
.entry-chev { margin-left: auto; font-size: 16px; line-height: 1; color: #94a3b8; }
.entry-card:hover .entry-chev { color: var(--accent); }
.entry-desc { font-size: 12px; color: var(--muted); line-height: 1.6; }
.entry-meta { margin-top: auto; font-size: 11px; color: #94a3b8; }

@media (max-width: 1100px) {
  #auditBody .entry-grid.entry-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 760px) {
  #auditBody .entry-grid.entry-grid { grid-template-columns: 1fr; }
  .dash-hero { padding: 16px; }
  .dash-hero-code { font-size: 20px; }
  .dash-hero-facts span + span, .dash-facts span + span {
    padding-left: 0; border-left: 0;
  }
}
</style>

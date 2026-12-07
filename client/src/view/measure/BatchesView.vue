<script setup>
import { useRouter } from "vue-router";
import { fetchBatches } from "@/api/batch";
import { useContext } from "@/composables/useContext";
import AsyncView from "@/components/AsyncView.vue";

const router = useRouter();
const { session, scopeVersion } = useContext();
const load = async () => {
  const rows = await fetchBatches();
  return rows.filter((row) => row.jurisdiction === session.jurisdiction && row.version === scopeVersion.value);
};
</script>

<template>
  <AsyncView :load="load">
    <template #default="{ data }">
      <div class="panel">
        <div class="panel-head">
          <h3>计量批次</h3>
          <span class="sub">{{ data.length }} 个</span>
          <span class="spacer"></span>
          <button type="button" class="btn sm" @click="router.push('/wizard')">发起计量</button>
        </div>
        <div class="panel-body tight">
          <table class="tbl compact">
            <thead><tr><th>批次名称</th><th>机构</th><th>版本</th><th>基准日</th><th>导入</th><th>成功</th><th>异常</th><th>EAD</th><th>RWA</th><th>状态</th></tr></thead>
            <tbody>
              <tr v-if="!data.length">
                <td colspan="10" class="pg-empty">当前版本还没有计量批次。发起一次计量后，批次会归档到这里。</td>
              </tr>
              <tr v-for="row in data" :key="row.id" class="clickable" @click="router.push('/results?batch=' + row.id)">
                <td>{{ row.name }}</td>
                <td>{{ row.institution }}</td>
                <td class="pg-code-sm">{{ row.version }}</td>
                <td>{{ row.baseDate }}</td>
                <td class="num">{{ row.imported }}</td>
                <td class="num">{{ row.success }}</td>
                <td class="num">{{ row.exception }}</td>
                <td class="num">{{ row.ead ? Number(row.ead).toLocaleString("zh-CN") : "—" }}</td>
                <td class="num">{{ row.rwa ? Number(row.rwa).toLocaleString("zh-CN") : "—" }}</td>
                <td><span class="tag" :class="row.status === 'completed' ? 'ok' : row.status === 'failed' ? 'danger' : 'muted'">{{ row.status === "completed" ? "已完成" : row.status === "failed" ? "存在异常" : row.status === "running" ? "进行中" : row.status }}</span></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </template>
  </AsyncView>
</template>

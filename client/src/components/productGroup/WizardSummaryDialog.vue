<script setup>
defineProps({
  open: { type: Boolean, default: false },
  family: { type: String, default: "" },
  version: { type: String, default: "" },
  groups: { type: Array, default: () => [] },
  totals: { type: Object, default: () => ({}) },
  confirmedCount: { type: Number, default: 0 },
  totalFields: { type: Number, default: 0 },
  ungenerated: { type: Number, default: 0 },
  readOnly: { type: Boolean, default: false },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["close", "save", "jump", "export-json"]);
</script>

<template>
  <div v-if="open" class="wzd-backdrop" @click.self="emit('close')">
    <div class="wzd" role="dialog" aria-modal="true" aria-label="全局配置汇总">
      <header class="wzd-head">
        <div>
          <h3>全局配置汇总 · {{ family }} / {{ version }}</h3>
          <p>已确认 {{ confirmedCount }} / {{ groups.length }} 组 · 共 {{ totalFields }} 个监管字段</p>
        </div>
        <button type="button" class="wzd-close" aria-label="关闭" @click="emit('close')">×</button>
      </header>

      <div class="wzd-tiles">
        <div class="wzd-tile"><b>{{ totals.reuse || 0 }}</b><span>复用字段</span></div>
        <div class="wzd-tile"><b>{{ totals.create || 0 }}</b><span>新建字段</span></div>
        <div class="wzd-tile"><b>{{ totals.default || 0 }}</b><span>固定默认值</span></div>
        <div class="wzd-tile"><b>{{ totals.system || 0 }}</b><span>系统计算</span></div>
        <div class="wzd-tile"><b>{{ totals.dictionaries || 0 }}</b><span>绑定字典</span></div>
        <div class="wzd-tile warn"><b>{{ totals.manual || 0 }}</b><span>待人工核定</span></div>
      </div>

      <p v-if="ungenerated" class="wzd-note">尚有 {{ ungenerated }} 个分组未生成配置建议。现在仍可以保存当前草稿进度，稍后继续完善。</p>

      <div class="wzd-sec">各分组完成情况</div>
      <div class="wzd-table-box">
        <table class="wzd-table">
          <thead><tr><th>分组</th><th>状态</th><th>策略分布</th><th>操作</th></tr></thead>
          <tbody>
            <tr v-for="group in groups" :key="group.id">
              <td>
                <span class="wzd-no">{{ String(group.index + 1).padStart(2, "0") }}</span>
                <b>{{ group.label }}</b>
              </td>
              <td><span class="wzd-status" :class="group.statusTone">{{ group.statusText }}</span></td>
              <td class="wzd-dist">
                <span v-for="item in group.distribution" :key="item.label">{{ item.label }} {{ item.value }}</span>
                <span v-if="!group.distribution.length" class="dim">—</span>
              </td>
              <td><button type="button" class="wzd-link" @click="emit('jump', group.index)">前往查看</button></td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer class="wzd-foot">
        <button type="button" class="wzd-json" @click="emit('export-json')">导出 JSON 配置</button>
        <span class="spacer"></span>
        <button type="button" class="wz-btn" @click="emit('close')">取消</button>
        <button type="button" class="wz-btn primary" :disabled="readOnly || saving" @click="emit('save')">
          {{ saving ? "保存中…" : "确认保存全部配置" }}
        </button>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.wzd-backdrop { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(15,23,42,.34); }
.wzd { width: min(920px, 100%); max-height: 86vh; display: flex; flex-direction: column; border-radius: 14px; background: #fff; box-shadow: 0 24px 60px rgba(15,23,42,.24); overflow: hidden; }
.wzd-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 18px 22px 12px; border-bottom: 1px solid #eef2f0; }
.wzd-head h3 { margin: 0; color: #0f172a; font-size: 16px; }
.wzd-head p { margin: 4px 0 0; color: #64748b; font-size: 11px; }
.wzd-close { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: #94a3b8; font-size: 20px; cursor: pointer; }
.wzd-close:hover { background: #f1f5f9; color: #0f172a; }
.wzd-tiles { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); gap: 8px; padding: 14px 22px 6px; }
.wzd-tile { display: flex; flex-direction: column; align-items: center; gap: 1px; padding: 10px 4px; border-radius: 8px; background: #f8faf9; }
.wzd-tile b { color: #0f172a; font-family: var(--mono); font-size: 18px; }
.wzd-tile span { color: #64748b; font-size: 9.5px; }
.wzd-tile.warn b { color: #b54708; }
.wzd-note { margin: 6px 22px 0; padding: 8px 10px; border-radius: 6px; background: #fffbeb; color: #92400e; font-size: 10.5px; line-height: 1.55; }
.wzd-sec { padding: 14px 22px 6px; color: #334155; font-size: 11.5px; font-weight: 600; }
.wzd-table-box { flex: 1; min-height: 0; overflow: auto; margin: 0 22px; border: 1px solid #eef2f0; border-radius: 8px; }
.wzd-table { width: 100%; border-collapse: collapse; font-size: 11px; }
.wzd-table th { position: sticky; top: 0; padding: 7px 10px; border-bottom: 1px solid #e5e9e7; background: #f8faf9; color: #64748b; font-size: 9.5px; text-align: left; }
.wzd-table td { padding: 8px 10px; border-bottom: 1px solid #f1f5f4; color: #334155; vertical-align: top; }
.wzd-table tr:last-child td { border-bottom: 0; }
.wzd-no { margin-right: 6px; color: #94a3b8; font-family: var(--mono); font-size: 9.5px; }
.wzd-table b { font-weight: 600; }
.wzd-status { padding: 0 6px; border-radius: 4px; font-size: 9.5px; line-height: 18px; white-space: nowrap; }
.wzd-status.pending { background: #f1f5f9; color: #64748b; }
.wzd-status.ready { background: #eff6ff; color: #1d4ed8; }
.wzd-status.manual { background: #fffbeb; color: #b54708; }
.wzd-status.confirmed { background: #ebf5f1; color: #0f5132; }
.wzd-status.skipped { background: #f1f5f9; color: #94a3b8; }
.wzd-dist { color: #64748b; font-size: 10px; }
.wzd-dist span { margin-right: 8px; }
.wzd-link { border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.wzd-link:hover { text-decoration: underline; }
.wzd-foot { display: flex; align-items: center; gap: 8px; padding: 12px 22px; border-top: 1px solid #eef2f0; }
.wzd-foot .spacer { flex: 1; }
.wzd-json { border: 0; background: transparent; color: #64748b; font-size: 10.5px; cursor: pointer; padding: 0; }
.wzd-json:hover { color: #0f5132; text-decoration: underline; }
.dim { color: #94a3b8; }
@media (max-width: 820px) {
  .wzd-tiles { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
</style>

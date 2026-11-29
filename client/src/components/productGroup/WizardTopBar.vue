<script setup>
defineProps({
  family: { type: String, default: "" },
  version: { type: String, default: "" },
  groupLabel: { type: String, default: "" },
  groupId: { type: String, default: "" },
  confirmedCount: { type: Number, default: 0 },
  totalGroups: { type: Number, default: 0 },
  issueCount: { type: Number, default: 0 },
  showSidebar: { type: Boolean, default: true },
  showAssistant: { type: Boolean, default: true },
  dirty: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  saving: { type: Boolean, default: false }
});
const emit = defineEmits(["toggle-sidebar", "toggle-assistant", "open-summary", "save-all", "close"]);
</script>

<template>
  <header class="wzt">
    <div class="wzt-crumb">
      <span class="wzt-brand">分组生成向导</span>
      <span class="wzt-slash">/</span>
      <span>{{ family || "产品族" }} · {{ version || "监管版本" }}</span>
      <template v-if="groupLabel">
        <span class="wzt-slash">/</span>
        <b>{{ groupLabel }}</b>
      </template>
    </div>

    <nav class="wzt-nav" aria-label="向导视图">
      <button type="button" :class="{ on: showSidebar }" @click="emit('toggle-sidebar')">
        <span class="wzt-ico">▤</span> 分组计划
        <span class="wzt-num">{{ confirmedCount }}/{{ totalGroups }}</span>
      </button>
      <button type="button" :class="{ on: showAssistant }" @click="emit('toggle-assistant')">
        <span class="wzt-ico">✦</span> 智能助手
        <span v-if="issueCount" class="wzt-badge">{{ issueCount }}</span>
      </button>
      <button type="button" @click="emit('open-summary')">
        <span class="wzt-ico">▦</span> 配置汇总
      </button>
    </nav>

    <div class="wzt-actions">
      <span v-if="dirty" class="wzt-dirty">有未保存修改</span>
      <button type="button" class="wz-btn primary" :disabled="readOnly || saving" @click="emit('save-all')">
        {{ saving ? "保存中…" : "保存全部" }}
      </button>
      <button type="button" class="wzt-close" aria-label="关闭向导" @click="emit('close')">×</button>
    </div>
  </header>
</template>

<style scoped>
.wzt { flex: 0 0 auto; display: flex; align-items: center; gap: 18px; height: 52px; padding: 0 18px; background: #fff; border-bottom: 1px solid #e5e9e7; }
.wzt-crumb { display: flex; align-items: center; gap: 8px; min-width: 0; color: #64748b; font-size: 12px; white-space: nowrap; overflow: hidden; }
.wzt-brand { color: #0f5132; font-weight: 700; }
.wzt-slash { color: #cbd5e1; }
.wzt-crumb b { color: #1e293b; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
.wzt-gid { color: #94a3b8; font-size: 9.5px; }
.wzt-nav { display: flex; align-items: center; gap: 2px; margin-left: auto; }
.wzt-nav button { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 11px; border: 0; border-bottom: 2px solid transparent; background: transparent; color: #64748b; font-size: 12px; cursor: pointer; }
.wzt-nav button:hover { color: #0f5132; background: #f6f8f7; }
.wzt-nav button.on { color: #0f5132; border-bottom-color: #0f5132; font-weight: 600; }
.wzt-ico { font-size: 12px; }
.wzt-num { color: #94a3b8; font-size: 10px; }
.wzt-badge { min-width: 16px; height: 16px; padding: 0 4px; border-radius: 999px; background: #ffe4e6; color: #be123c; font-size: 9px; line-height: 16px; text-align: center; }
.wzt-actions { display: flex; align-items: center; gap: 8px; }
.wzt-dirty { color: #b54708; font-size: 10px; }
.wzt-close { width: 28px; height: 28px; border: 0; border-radius: 6px; background: transparent; color: #94a3b8; font-size: 20px; line-height: 1; cursor: pointer; }
.wzt-close:hover { background: #f1f5f9; color: #0f172a; }
@media (max-width: 980px) {
  .wzt { gap: 10px; padding: 0 12px; }
  .wzt-crumb { max-width: 40%; }
  .wzt-gid { display: none; }
}
@media (max-width: 720px) {
  .wzt { flex-wrap: wrap; height: auto; padding: 8px 10px; gap: 6px; }
  .wzt-crumb { max-width: 100%; width: 100%; }
  .wzt-nav { order: 3; width: 100%; justify-content: flex-start; overflow-x: auto; }
  .wzt-nav button { padding: 0 7px; }
  .wzt-actions { margin-left: auto; }
}
</style>

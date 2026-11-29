<script setup>
import { computed } from "vue";
import { decisionLabel, decisionTone } from "./workbench";

const props = defineProps({
  row: { type: Object, required: true },
  readOnly: { type: Boolean, default: false }
});
const emit = defineEmits(["update", "revert", "ask-assistant"]);

const type = computed(() => props.row.decisionType || "manual");
const supportsStandard = computed(() => type.value === "reuse" || type.value === "create");
const valueOptions = computed(() => (props.row.enumValues || []).slice(0, 12));

function patch(change) {
  if (props.readOnly) return;
  emit("update", props.row.targetField, change);
}
function setDefault(value) {
  patch({ defaultValue: value });
}
</script>

<template>
  <div class="wzr">
    <div class="wzr-left">
      <div class="wzr-block">
        <div class="wzr-label">决策依据</div>
        <p class="wzr-text">{{ row.rationale || "当前上下文没有提供决策依据。" }}</p>
      </div>
      <div v-if="row.enumValues && row.enumValues.length" class="wzr-block">
        <div class="wzr-label">监管值域 ({{ row.enumValues.length }})</div>
        <div class="wzr-values">
          <code v-for="(value, index) in row.enumValues" :key="value">{{ value }}<span v-if="index < row.enumValues.length - 1" class="wzr-sep">/</span></code>
        </div>
      </div>
      <div class="wzr-block">
        <div class="wzr-label">关联计量规则 ({{ (row.rules || []).length }})</div>
        <ul v-if="(row.rules || []).length" class="wzr-rules">
          <li v-for="rule in row.rules" :key="rule.code + rule.description">
            <code>{{ rule.code }}</code>
            <span class="wzr-sep">·</span>
            <span>{{ rule.description || rule.whenText || rule.category }}</span>
          </li>
        </ul>
        <p v-else class="wzr-dim">当前上下文没有记录直接引用的规则。</p>
      </div>
    </div>

    <div class="wzr-right">
      <div class="wzr-head">
        <span>在线配置映射参数</span>
        <div class="wzr-head-actions">
          <button v-if="row.edited && !readOnly" type="button" class="wzr-link" @click="emit('revert', row.targetField)">恢复建议</button>
          <button type="button" class="wzr-link" @click="emit('ask-assistant', row.targetField)">✦ 让助手优化此字段</button>
        </div>
      </div>

      <div v-if="!readOnly" class="wzr-editor">
        <template v-if="supportsStandard">
          <label class="wzr-field">
            <span>目标标准字段代码</span>
            <input :value="row.standardField ? row.standardField.name : ''" placeholder="如 LOAN_PURPOSE" @change="patch({ standardFieldName: $event.target.value.trim() })">
          </label>
          <label class="wzr-field">
            <span>关联枚举字典（可选）</span>
            <input :value="row.dictionary ? row.dictionary.dict_code : ''" placeholder="如 DICT_LOAN_PURPOSE" @change="patch({ dictionaryCode: $event.target.value.trim() })">
          </label>
          <label class="wzr-field">
            <span>源值为空时默认值（可选）</span>
            <input :value="row.defaultValue || ''" placeholder="如 false" @change="patch({ defaultValue: $event.target.value.trim() })">
          </label>
        </template>

        <template v-else-if="type === 'default'">
          <div class="wzr-field full">
            <span>固定默认值</span>
            <div class="wzr-chips">
              <button
                v-for="value in valueOptions"
                :key="value"
                type="button"
                class="wzr-chip"
                :class="{ on: row.defaultValue === value }"
                @click="setDefault(value)"
              >{{ value }}</button>
            </div>
            <input :value="row.defaultValue" placeholder="输入固定值" @change="patch({ defaultValue: $event.target.value })">
          </div>
        </template>

        <div v-else class="wzr-note">
          <template v-if="type === 'system'">系统计算字段由引擎派生，不建立产品映射。</template>
          <template v-else-if="type === 'skip'">本组不为该字段创建任何配置，应用时只记录确认状态。</template>
          <template v-else>标记为待人工，不会写入草稿；可在右侧助手里继续讨论处理方式。</template>
        </div>

        <label class="wzr-field full">
          <span>口径备注（用于审计留痕）</span>
          <input :value="row.rationale" placeholder="说明这次处理的依据" @change="patch({ note: $event.target.value })">
        </label>
      </div>

      <div v-else class="wzr-readonly">
        <span class="wzr-tag" :class="decisionTone(type)">{{ decisionLabel(type) }}</span>
        <span v-if="supportsStandard && row.standardField" class="mono">{{ row.standardField.name }}</span>
        <span v-if="type === 'default'" class="mono">默认值 {{ row.defaultValue || "（空）" }}</span>
        <span class="wzr-dim">当前版本已发布，只读。</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wzr { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; padding: 14px 16px; background: #f9fbfa; border-top: 1px solid #eef2f0; }
.wzr-left { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.wzr-right { min-width: 0; padding-left: 22px; border-left: 1px solid #e5e9e7; }
.wzr-block { min-width: 0; }
.wzr-label { margin-bottom: 5px; color: #64748b; font-size: 10.5px; font-weight: 600; }
.wzr-text { margin: 0; color: #334155; font-size: 11.5px; line-height: 1.65; }
.wzr-values { display: flex; flex-wrap: wrap; gap: 2px 6px; color: #334155; font-size: 11px; }
.wzr-values code { font-family: var(--mono); }
.wzr-sep { margin-left: 6px; color: #cbd5e1; }
.wzr-rules { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; color: #334155; font-size: 11px; }
.wzr-rules li { display: flex; align-items: baseline; gap: 5px; flex-wrap: wrap; }
.wzr-rules code { color: #0369a1; font-family: var(--mono); font-size: 10.5px; }
.wzr-dim { color: #94a3b8; font-size: 10.5px; }
.wzr-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.wzr-head > span { color: #64748b; font-size: 10.5px; font-weight: 600; }
.wzr-head-actions { display: flex; align-items: center; gap: 10px; }
.wzr-link { border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.wzr-link:hover { text-decoration: underline; }
.wzr-editor { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 10px; }
.wzr-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.wzr-field.full { grid-column: 1 / -1; }
.wzr-field > span { color: #64748b; font-size: 10px; }
.wzr-field input { width: 100%; height: 28px; padding: 0 8px; border: 1px solid #e2e8f0; border-radius: 5px; background: #fff; color: #334155; font-size: 11px; font-family: var(--mono); }
.wzr-field input:focus { outline: 2px solid #cbe2d7; outline-offset: -1px; }
.wzr-chips { display: flex; flex-wrap: wrap; gap: 4px; margin-bottom: 4px; }
.wzr-chip { height: 22px; padding: 0 7px; border: 1px solid #e2e8f0; border-radius: 4px; background: #fff; color: #64748b; font-family: var(--mono); font-size: 10px; cursor: pointer; }
.wzr-chip:hover { border-color: #cbe2d7; color: #0f5132; }
.wzr-chip.on { border-color: #0f5132; background: #edf6f0; color: #0f5132; }
.wzr-note { grid-column: 1 / -1; padding: 7px 9px; border-radius: 5px; background: #f1f5f9; color: #64748b; font-size: 10.5px; line-height: 1.55; }
.wzr-readonly { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; color: #334155; font-size: 11px; }
.wzr-tag { padding: 0 6px; border-radius: 4px; font-size: 10px; line-height: 18px; }
.wzr-tag.reuse { background: #ebf5f1; color: #0f5132; }
.wzr-tag.create { background: #eff6ff; color: #1d4ed8; }
.wzr-tag.default { background: #fffbeb; color: #b54708; }
.wzr-tag.system { background: #f5f3ff; color: #6d28d9; }
.wzr-tag.skip { background: #f1f5f9; color: #64748b; }
.wzr-tag.manual { background: #ffe4e6; color: #be123c; }
@media (max-width: 900px) {
  .wzr { grid-template-columns: minmax(0, 1fr); }
  .wzr-right { padding-left: 0; border-left: 0; padding-top: 10px; border-top: 1px dashed #e2e8f0; }
  .wzr-editor { grid-template-columns: minmax(0, 1fr); }
}
</style>

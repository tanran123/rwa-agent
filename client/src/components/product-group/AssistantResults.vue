<script setup>
import { computed, ref } from "vue";
import AssistantProposalDiff from "@/components/mapping/AssistantProposalDiff.vue";

const props = defineProps({
  rows: { type: Array, default: () => [] },
  proposal: { type: Object, default: null },
  draftMappings: { type: Array, default: () => [] },
  dataStandards: { type: Array, default: () => [] },
  readOnly: { type: Boolean, default: false }
});
const emit = defineEmits(["action", "open-summary", "locate"]);

const sectionOpen = ref(true);
const expandedAll = ref(false);
const expandedRow = ref("");

const visibleRows = computed(() => (expandedAll.value ? props.rows : props.rows.slice(0, 6)));
const modelNotes = computed(() => {
  const proposal = props.proposal || {};
  return []
    .concat(Array.isArray(proposal.warnings) ? proposal.warnings : [])
    .concat(Array.isArray(proposal.suggestions) ? proposal.suggestions : [])
    .filter(Boolean)
    .slice(0, 8);
});

function toggle(target) {
  expandedRow.value = expandedRow.value === target ? "" : target;
}

function standardText(row) {
  if (row.decisionType === "default") return "不新建也不引用标准字段";
  if (row.decisionType === "system") return "系统计算，不建标准字段";
  if (row.decisionType === "skip") return "本组不处理";
  if (row.decisionType === "manual") return "尚未确定";
  if (!row.standardFieldLabel) return "—";
  return row.standardFieldLabel + (row.standard && row.standard !== "—" ? " · " + row.standard : "");
}

function mappingText(row) {
  if (row.decisionType === "default") return "写入固定默认值映射（" + (row.standard || "（空）") + "）";
  if (row.decisionType === "system") return "系统派生";
  if (row.decisionType === "skip") return "本组不创建映射";
  if (row.decisionType === "manual") return "待人工处理";
  if (row.mappingDetail && row.mappingDetail !== "直接复制") return row.mappingDetail;
  return "直接映射";
}

function standardOf(code) {
  if (!code) return null;
  return (props.dataStandards || []).find((item) => item && item.standard_code === code) || null;
}

function targetStandard(row) {
  const evidence = row.evidence || {};
  if (evidence.target && evidence.target.standardCode) return standardOf(evidence.target.standardCode);
  return standardOf(row.evidence && row.evidence.targetStandardCode);
}

function chosenStandard(row) {
  const evidence = row.evidence || {};
  const code = (evidence.chosen && evidence.chosen.standardCode) || row.standardCode;
  return standardOf(code);
}

function compatLabel(row) {
  const compatibility = row.compatibility;
  if (!compatibility) return null;
  const type = compatibility.type || "";
  if (type === "incompatible") return { key: "danger", label: "类型不兼容" };
  if (type === "conditional") return { key: "warn", label: "需要转换" };
  if (type === "ok") return { key: "ok", label: "类型兼容" };
  return null;
}

function confidenceText(row) {
  const value = Number(row.confidence) || 0;
  return Math.round(value * 100);
}
</script>

<template>
  <section class="pgrl">
    <div class="pgrl-head">
      <button type="button" class="pgrl-chev" :class="{ open: sectionOpen }" :aria-expanded="sectionOpen" aria-label="展开或收起配置分析结果" @click="sectionOpen = !sectionOpen">›</button>
      <button type="button" class="pgrl-title" @click="sectionOpen = !sectionOpen">
        <b>配置分析结果</b>
        <span>{{ rows.length }} 项</span>
      </button>
      <span class="spacer"></span>
      <button type="button" class="pgrl-link" @click="emit('open-summary')">配置影响</button>
    </div>

    <div v-if="sectionOpen" class="pgrl-list">
      <div
        v-for="row in visibleRows"
        :key="row.targetField"
        class="pgrl-row"
        :class="{ open: expandedRow === row.targetField }"
        role="button"
        tabindex="0"
        @click="toggle(row.targetField)"
        @keydown.enter.prevent="toggle(row.targetField)"
        @keydown.space.prevent="toggle(row.targetField)"
      >
        <div class="pgrl-line">
          <span class="pgrl-rowchev">{{ expandedRow === row.targetField ? "▾" : "›" }}</span>
          <span class="mono pgrl-field">{{ row.targetField }}</span>
          <span class="pgrl-right">
            <span class="pgrl-decision" :class="row.tone">{{ row.decisionLabel }}</span>
            <span class="pgrl-dot">·</span>
            <span class="mono pgrl-value">{{ row.standard }}</span>
          </span>
        </div>

        <div v-if="expandedRow === row.targetField" class="pgrl-detail" @click.stop>
          <div class="pgrl-detail-head">
            <span>{{ row.targetLabel }}</span>
            <span>模型自评 {{ confidenceText(row) }}%</span>
          </div>
          <p class="pgrl-reason">{{ row.reason || "当前上下文没有提供决策依据。" }}</p>
          <div v-if="row.ruleReason" class="pgrl-meta">关联规则：{{ row.ruleReason }}</div>
          <div class="pgrl-meta">· 标准字段：{{ standardText(row) }}</div>
          <div class="pgrl-meta">· 映射：{{ mappingText(row) }}</div>
          <div v-if="row.dictionary" class="pgrl-meta">· 字典：{{ row.dictionary }}</div>
          <div v-if="row.evidence && row.evidence.target" class="pgrl-meta">
            · 目标字段：{{ row.evidence.target.type || "—" }}
            <template v-if="row.evidence.target.required"> · 必填</template>
            <template v-if="row.evidence.target.standardCode"> · 标准 {{ row.evidence.target.standardCode }}</template>
          </div>
          <div v-if="targetStandard(row) || chosenStandard(row)" class="pgrl-meta">
            · 数据标准：
            目标 {{ targetStandard(row) ? targetStandard(row).standard_code + " · " + targetStandard(row).value_type : "未绑定" }}
            <template v-if="chosenStandard(row)"> → 源 {{ chosenStandard(row).standard_code + " · " + chosenStandard(row).value_type }}</template>
          </div>
          <div v-if="compatLabel(row)" class="pgrl-meta">
            <span class="mpd-compat" :class="compatLabel(row).key">{{ compatLabel(row).label }}</span>
          </div>
          <div v-if="row.validationMessages && row.validationMessages.length" class="pgrl-validation">
            <div v-for="(message, index) in row.validationMessages" :key="index" class="pgrl-meta danger">· {{ message }}</div>
          </div>
          <div v-if="row.blocked" class="pgrl-blocked">该建议存在阻断问题，不能直接采纳。请先修复标准、类型或字典冲突。</div>
          <div v-if="row.alternatives && row.alternatives.length" class="pgrl-alts">
            <div class="pgrl-alt-head">候选标准字段</div>
            <div v-for="alt in row.alternatives" :key="alt.name" class="pgrl-alt-row">
              <span class="mono">{{ alt.name }}</span>
              <span>{{ alt.label || "" }}</span>
              <span>{{ alt.compatible ? "类型兼容" : "需转换" }}</span>
              <span class="dim">{{ alt.score || 0 }} 分</span>
            </div>
          </div>
          <div class="pgrl-actions">
            <button type="button" class="pgrl-btn" @click="emit('action', { key: 'locate-field', targetField: row.targetField })">定位中间配置</button>
            <button type="button" class="pgrl-btn" :disabled="readOnly || row.blocked" @click="emit('action', { key: 'adopt-field', targetField: row.targetField })">采纳建议</button>
          </div>
        </div>
      </div>

      <p v-if="!rows.length" class="pgrl-empty">尚未生成配置建议。</p>
      <div v-if="modelNotes.length" class="pgrl-model-notes">
        <div class="pgrl-alt-head">模型提示</div>
        <div v-for="(note, index) in modelNotes" :key="index" class="pgrl-meta">· {{ note }}</div>
      </div>
      <AssistantProposalDiff
        v-if="proposal"
        :proposal="proposal"
        :draft-mappings="draftMappings"
        @locate="emit('locate', $event)"
      />
      <button v-if="rows.length > 6" type="button" class="pgrl-more" @click="expandedAll = !expandedAll">
        {{ expandedAll ? "收起" : "展开全部 " + rows.length + " 项" }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.pgrl { flex: 0 0 auto; padding: 12px 16px 8px; border-bottom: 1px solid #e5e9e7; background: #fff; }
.pgrl-head { display: flex; align-items: center; gap: 6px; }
.pgrl-head .spacer { flex: 1; }
.pgrl-chev { width: 16px; height: 16px; border: 0; background: transparent; color: #94a3b8; font-size: 15px; line-height: 1; cursor: pointer; transition: transform .15s; transform: rotate(0deg); }
.pgrl-chev.open { transform: rotate(90deg); }
.pgrl-title { display: flex; align-items: baseline; gap: 7px; padding: 0; border: 0; background: transparent; cursor: pointer; text-align: left; }
.pgrl-title b { color: #0f172a; font-size: 12px; font-weight: 700; }
.pgrl-title span { color: #94a3b8; font-family: var(--mono); font-size: 10px; }
.pgrl-link { border: 0; background: transparent; color: #0f5132; font-size: 10.5px; cursor: pointer; padding: 0; white-space: nowrap; }
.pgrl-link:hover { text-decoration: underline; }
.pgrl-list { display: flex; flex-direction: column; margin-top: 2px; }
.pgrl-row { padding: 7px 0; border-top: 1px solid #f1f5f4; cursor: pointer; }
.pgrl-row:first-child { border-top: 0; }
.pgrl-row:hover .pgrl-line { background: #f8faf9; }
.pgrl-line { display: flex; align-items: center; gap: 5px; min-width: 0; padding: 1px 2px; border-radius: 4px; line-height: 18px; }
.pgrl-rowchev { flex: 0 0 12px; color: #94a3b8; font-size: 13px; text-align: center; }
.pgrl-field { flex: 0 1 auto; min-width: 0; color: #0f172a; font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgrl-right { flex: 0 0 auto; display: flex; align-items: baseline; gap: 4px; margin-left: auto; min-width: 0; }
.pgrl-decision { font-size: 10px; font-weight: 600; white-space: nowrap; }
.pgrl-decision.reuse { color: #0f5132; }
.pgrl-decision.create { color: #1d4ed8; }
.pgrl-decision.default { color: #b54708; }
.pgrl-decision.system { color: #6d28d9; }
.pgrl-decision.skip { color: #64748b; }
.pgrl-decision.manual { color: #be123c; }
.pgrl-dot { color: #cbd5e1; }
.pgrl-value { max-width: 150px; color: #94a3b8; font-size: 9.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.pgrl-detail { margin: 5px 0 2px 17px; padding-top: 6px; border-top: 1px dashed #e5e9e7; color: #475569; font-size: 10px; line-height: 1.6; cursor: default; }
.pgrl-detail-head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; color: #64748b; font-size: 9.5px; }
.pgrl-reason { margin: 3px 0 4px; color: #475569; font-size: 10.5px; line-height: 1.6; }
.pgrl-meta { color: #64748b; font-size: 9.5px; line-height: 1.7; word-break: break-word; }
.pgrl-meta.danger { color: #be123c; }
.pgrl-validation { margin-top: 2px; }
.pgrl-model-notes { margin-top: 5px; padding: 4px 6px; border: 1px solid #fde68a; border-radius: 5px; background: #fffdf5; }
.pgrl-blocked { margin-top: 4px; padding: 4px 6px; border-radius: 5px; background: #fff1f2; color: #be123c; font-size: 9.5px; line-height: 1.5; }
.mpd-compat { display: inline-flex; padding: 0 5px; border-radius: 3px; font-size: 8.5px; line-height: 15px; }
.mpd-compat.ok { background: #ebf5f1; color: #14533e; }
.mpd-compat.warn { background: #fffbeb; color: #92400e; }
.mpd-compat.danger { background: #fff1f2; color: #be123c; }
.pgrl-alts { margin-top: 4px; padding: 4px 6px; border: 1px solid #eef2f7; border-radius: 5px; background: #fbfcfe; }
.pgrl-alt-head { color: #94a3b8; font-size: 8.5px; font-weight: 600; }
.pgrl-alt-row { display: grid; grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr) 62px 42px; gap: 4px; padding: 2px 0; border-top: 1px dashed #eef2f7; color: #475569; font-size: 9px; }
.pgrl-alt-row:first-of-type { border-top: 0; }
.pgrl-alt-row .mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.pgrl-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 6px; }
.pgrl-btn { border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.pgrl-btn:hover:not(:disabled) { text-decoration: underline; }
.pgrl-btn:disabled { opacity: .45; cursor: not-allowed; }
.pgrl-empty { padding: 8px 0; color: #94a3b8; font-size: 10.5px; }
.pgrl-more { align-self: flex-start; margin-top: 6px; border: 0; background: transparent; color: #0f5132; font-size: 10px; cursor: pointer; padding: 0; }
.pgrl-more:hover { text-decoration: underline; }
</style>

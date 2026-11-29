<script setup>
import { ref } from "vue";
import { askConfirm } from "@/utils/confirm";

const props = defineProps({
  selectedCount: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  hasProposal: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  readOnly: { type: Boolean, default: false },
  blocked: { type: Boolean, default: false },
  blockedCount: { type: Number, default: 0 }
});
const emit = defineEmits(["select-all", "clear", "batch", "regenerate", "regenerate-fresh", "skip", "confirm"]);

const batchOpen = ref(false);
const moreOpen = ref(false);

function batch(key) {
  batchOpen.value = false;
  emit("batch", key);
}

async function freshRegenerate() {
  moreOpen.value = false;
  const yes = await askConfirm(
    "清空勾选重生成会清空本组的决策、标准字段、字典和映射选择，并清除已确认状态。",
    { title: "清空勾选重生成", confirmText: "清空并重生成", danger: true }
  );
  if (yes) emit("regenerate-fresh");
}
</script>

<template>
  <footer class="wzf">
    <div class="wzf-left">
      <span class="wzf-selected">已选 <b>{{ selectedCount }}</b> / {{ total }} 个字段</span>
      <span class="wzf-divider">|</span>
      <button type="button" class="wzf-text" :disabled="readOnly || !hasProposal" @click="emit('select-all')">全选</button>
      <button type="button" class="wzf-text" :disabled="readOnly || !hasProposal" @click="emit('clear')">清空</button>
      <div class="wzf-menu">
        <button type="button" class="wzf-text" :disabled="readOnly || !hasProposal" @click="batchOpen = !batchOpen">批量修改策略 ▾</button>
        <div v-if="batchOpen" class="wzf-pop" @click="batchOpen = false">
          <button type="button" @click.stop="batch('required')">全选必填字段</button>
          <button type="button" @click.stop="batch('reuse')">全部设为复用</button>
          <button type="button" @click.stop="batch('default')">全部设为默认值</button>
          <button type="button" @click.stop="batch('skip')">全部设为跳过</button>
          <button type="button" @click.stop="batch('manual')">全部设为待人工</button>
        </div>
      </div>
    </div>

    <div class="wzf-right">
      <span v-if="blocked" class="wzf-blocked">冲突 {{ blockedCount }} 项</span>
      <button type="button" class="wzf-btn" :disabled="readOnly || !hasProposal || loading" @click="emit('regenerate')">♻ 重新生成</button>
      <div class="wzf-menu">
        <button type="button" class="wzf-btn" :disabled="readOnly || !hasProposal || loading" @click="moreOpen = !moreOpen">更多 ▾</button>
        <div v-if="moreOpen" class="wzf-pop right" @click="moreOpen = false">
          <button type="button" :disabled="readOnly || loading" @click.stop="freshRegenerate">清空勾选重生成</button>
        </div>
      </div>
      <button type="button" class="wzf-btn" :disabled="readOnly || loading" @click="emit('skip')">▷ 跳过本组</button>
      <button
        type="button"
        class="wz-btn primary wzf-confirm"
        :disabled="readOnly || loading || blocked || !hasProposal || !selectedCount"
        :title="blocked ? '存在冲突，请先在右侧助手按建议调整' : '应用本组并进入下一组'"
        @click="emit('confirm')"
      >✓ 确认本组并继续 →</button>
    </div>
  </footer>
</template>

<style scoped>
.wzf { flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 48px; padding: 7px 14px; border-top: 1px solid #e5e9e7; background: #fff; flex-wrap: wrap; }
.wzf-left, .wzf-right { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.wzf-selected { color: #64748b; font-size: 10.5px; }
.wzf-selected b { color: #0f172a; font-family: var(--mono); }
.wzf-divider { color: #e2e8f0; }
.wzf-text { height: 24px; padding: 0 5px; border: 0; border-radius: 4px; background: transparent; color: #64748b; font-size: 10.5px; cursor: pointer; }
.wzf-text:hover:not(:disabled) { background: #f1f5f4; color: #0f5132; }
.wzf-text:disabled { opacity: .4; cursor: not-allowed; }
.wzf-menu { position: relative; }
.wzf-pop { position: absolute; bottom: calc(100% + 5px); left: 0; z-index: 20; min-width: 150px; padding: 4px; border: 1px solid #e2e8f0; border-radius: 7px; background: #fff; box-shadow: 0 8px 20px rgba(15,23,42,.12); }
.wzf-pop.right { left: auto; right: 0; }
.wzf-pop button { display: block; width: 100%; padding: 6px 8px; border: 0; border-radius: 5px; background: transparent; color: #475569; font-size: 10.5px; text-align: left; cursor: pointer; }
.wzf-pop button:hover { background: #edf6f0; color: #0f5132; }
.wzf-btn { height: 28px; padding: 0 9px; border: 1px solid #e2e8f0; border-radius: 6px; background: #fff; color: #475569; font-size: 10.5px; cursor: pointer; }
.wzf-btn:hover:not(:disabled) { border-color: #cbe2d7; color: #0f5132; }
.wzf-btn:disabled { opacity: .45; cursor: not-allowed; }
.wzf-confirm { height: 30px; padding: 0 12px; font-size: 11px; }
.wzf-blocked { color: #be123c; font-size: 10px; }
@media (max-width: 720px) {
  .wzf { align-items: stretch; flex-direction: column; }
  .wzf-right { justify-content: flex-end; }
}
</style>

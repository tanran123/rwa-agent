<script setup>
import { computed } from "vue";
import { CAPITAL_LINKS, LIQUIDITY_LINKS } from "@/utils/ruleLinks";

const props = defineProps({
  disabled: { type: Boolean, default: false },
  exposureCount: { type: Number, default: 1 },
  modules: { type: Array, default: () => [] },
  published: { type: Boolean, default: false },
  version: { type: String, default: "" }
});

defineEmits(["open"]);

const PATH = {
  documents: "/exposure-config",
  products: "/product-config",
  ead: "/ead",
  crm: "/crm-config",
  clauses: "/clauses",
  liquidity: "/liquidity-config"
};

const TONE = { ok: "green", warning: "amber", error: "red" };
const LABEL = { ok: "已配置", warning: "待完善", error: "有阻断" };
const DESC = {
  documents: "监管敞口划分规则集与风险权重计算决策树配置",
  products: "产品族注册、标准字段定义与监管目标字段映射关系",
  ead: "表内余额、表外信用转换系数（CCF）与减值准备扣减公式",
  crm: "合格抵质押品折扣系数、保证替代与币种期限错配调整",
  clauses: "监管条款原文、适用范围与规则引用关系",
  liquidity: "LCR / NSFR 合格优质流动性资产清单、折算率与现金流流出参数"
};

const capital = computed(() => {
  if (!props.modules.length) return CAPITAL_LINKS;
  return props.modules
    .filter((item) => item.key !== "liquidity")
    .map((item) => ({
      key: item.key,
      label: item.label,
      path: PATH[item.key] || "/exposure-config",
      desc: item.errors[0] || item.warnings[0] || "",
      module: item
    }));
});

const liquidity = computed(() => {
  // CAR 版本也要保留流动性入口；只有 LCR 版本才用 overview 返回的流动性模块状态。
  if (!props.modules.length || !props.modules.some((item) => item.key === "liquidity")) return LIQUIDITY_LINKS;
  return props.modules
    .filter((item) => item.key === "liquidity")
    .map((item) => ({
      key: item.key,
      label: item.label,
      path: PATH[item.key] || "/liquidity-config",
      desc: item.errors[0] || item.warnings[0] || "",
      module: item
    }));
});

function descOf(link) {
  return DESC[link.key] || link.desc || "";
}

function statsText(link) {
  const item = link.module;
  if (!item) return "";
  return "对象 " + item.count + " · 阻断 " + item.errors.length + " · 提示 " + item.warnings.length;
}
</script>

<template>
  <div class="wb-modules">
    <section class="panel">
      <div class="panel-head">
        <h3>资本充足率</h3>
        <span class="sub">配置参数</span>
        <span class="spacer"></span>
        <span class="wb-mod-sum"><template v-if="published">已发布只读 · </template>共 {{ capital.length }} 项</span>
      </div>
      <div class="panel-body">
        <div class="wb-module-list">
          <button
            v-for="(link, index) in capital"
            :key="link.path"
            type="button"
            class="wb-module-item"
            :disabled="disabled"
            @click="$emit('open', link.path)"
          >
            <span class="wb-mod-no">{{ index + 1 }}</span>
            <span class="wb-mod-main">
              <span class="wb-mod-title">
                {{ link.label }}
                <span v-if="link.module" class="wb-mod-stats">{{ statsText(link) }}</span>
              </span>
              <span class="wb-mod-desc">{{ descOf(link) }}</span>
            </span>
            <span class="wb-mod-go">
              <span v-if="link.module" class="wb-mod-status" :class="link.module.status">{{ LABEL[link.module.status] }}</span>
              <span v-if="!disabled" class="wb-mod-open">配置 →</span>
            </span>
          </button>
        </div>
        <p v-if="disabled" class="notice wb-mod-note">保存版本后即可进入这些配置。</p>
        <p v-else-if="!exposureCount && !modules.length" class="notice warn wb-mod-note">
          这一版还没有风险暴露分类规则，点上面的「暴露分类规则」会先复制一份再进入。
        </p>
      </div>
    </section>

    <div class="wb-side">
      <section class="panel">
        <div class="panel-head">
          <h3>流动性</h3>
          <span class="sub">LCR / NSFR 配置</span>
          <span class="spacer"></span>
          <span class="wb-mod-sum"><template v-if="published">已发布只读 · </template>共 {{ liquidity.length }} 项</span>
        </div>
        <div class="panel-body">
          <div class="wb-module-list">
            <button
              v-for="(link, index) in liquidity"
              :key="link.path"
              type="button"
              class="wb-module-item"
              :disabled="disabled"
              @click="$emit('open', link.path)"
            >
              <span class="wb-mod-no">{{ index + 1 }}</span>
              <span class="wb-mod-main">
                <span class="wb-mod-title">
                  {{ link.label }}
                  <span v-if="link.module" class="wb-mod-stats">{{ statsText(link) }}</span>
                </span>
                <span class="wb-mod-desc">{{ descOf(link) }}</span>
              </span>
              <span class="wb-mod-go">
                <span v-if="link.module" class="wb-mod-status" :class="link.module.status">{{ LABEL[link.module.status] }}</span>
                <span v-if="!disabled" class="wb-mod-open">配置 →</span>
              </span>
            </button>
          </div>
          <p v-if="disabled" class="notice wb-mod-note">保存版本后即可进入这些配置。</p>
          <p v-else-if="!modules.length" class="notice wb-mod-note">
            流动性产品、标准字段、参数表和监管名单都在「流动性产品管理」里按这一版维护。
          </p>
        </div>
      </section>

      <section class="panel wb-shortcuts">
        <div class="panel-head">
          <h3>常用配置快捷入口</h3>
          <span class="spacer"></span>
          <span class="sub">{{ version }}</span>
        </div>
        <div class="panel-body">
          <button type="button" class="wb-shortcut" @click="$emit('open', '/product-config')">
            <span>
              <b>产品标准字段与映射</b>
              <em>产品族注册、标准字段与规则输入字段映射</em>
            </span>
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8h9M9.5 5 13 8l-3.5 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
          <button type="button" class="wb-shortcut" @click="$emit('open', '/exposure-config')">
            <span>
              <b>产品规则全景预览与权重表</b>
              <em>分类、权重与参数名单</em>
            </span>
            <svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 8h9M9.5 5 13 8l-3.5 3" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.wb-modules {
  display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(0, 1fr);
  gap: 16px; align-items: start;
}
.wb-side { display: grid; gap: 16px; }
.wb-module-list { display: grid; gap: 8px; }

.wb-module-item {
  display: grid; grid-template-columns: 26px minmax(0, 1fr) auto;
  gap: 12px; align-items: start; width: 100%;
  padding: 14px 16px; text-align: left; font: inherit; color: inherit;
  background: #fff; border: 1px solid #e0e0e0; border-radius: 4px;
  cursor: pointer; transition: border-color .15s, background .15s;
}
.wb-module-item:hover { border-color: var(--dl-green); background: #fbfdf7; }
.wb-module-item:focus-visible { outline: 2px solid var(--dl-green); outline-offset: 1px; }
.wb-module-item:disabled { cursor: not-allowed; opacity: .55; background: #fafafa; }
.wb-module-item:disabled:hover { border-color: #e0e0e0; background: #fafafa; }

.wb-mod-no {
  width: 24px; height: 24px; display: grid; place-items: center;
  border-radius: 2px; background: var(--dl-green-soft); color: var(--dl-green-ink);
  font-size: 12px; font-weight: 700;
}
.wb-mod-main { min-width: 0; }
.wb-mod-title { display: block; font-size: 13.5px; font-weight: 600; color: #1a1a1a; }
.wb-mod-stats { margin-left: 10px; font-size: 11.5px; font-weight: 400; color: #777; }
.wb-mod-desc { display: block; margin-top: 4px; font-size: 12px; line-height: 1.55; color: #666; }

.wb-mod-go { display: flex; align-items: center; gap: 12px; white-space: nowrap; font-size: 12.5px; }
.wb-mod-status { color: #777; }
.wb-mod-status.ok { color: var(--dl-green-ink); }
.wb-mod-status.warning { color: #8a5a00; }
.wb-mod-status.error { color: #a11a2c; }
.wb-mod-open { color: var(--dl-green-ink); font-weight: 600; }
.wb-mod-sum { font-size: 11.5px; color: #888; }
.wb-mod-note { margin: 12px 0 0; }

.wb-shortcut {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  width: 100%; padding: 12px 14px; text-align: left; font: inherit;
  background: #fff; border: 1px solid #e0e0e0; border-radius: 3px; cursor: pointer;
}
.wb-shortcut + .wb-shortcut { margin-top: 8px; }
.wb-shortcut:hover { border-color: var(--dl-green); background: #fbfdf7; }
.wb-shortcut:focus-visible { outline: 2px solid var(--dl-green); outline-offset: 1px; }
.wb-shortcut b { display: block; font-size: 12.5px; font-weight: 600; color: #1a1a1a; }
.wb-shortcut em { display: block; margin-top: 3px; font-style: normal; font-size: 11px; color: #777; }
.wb-shortcut svg { width: 16px; height: 16px; color: #999; flex: 0 0 auto; }

@media (max-width: 1100px) {
  .wb-modules { grid-template-columns: 1fr; }
}
@media (max-width: 640px) {
  .wb-module-item { grid-template-columns: 26px minmax(0, 1fr); }
  .wb-mod-go { grid-column: 2; justify-content: flex-end; margin-top: 2px; }
}
@media (prefers-reduced-motion: reduce) {
  .wb-module-item { transition: none; }
}
</style>

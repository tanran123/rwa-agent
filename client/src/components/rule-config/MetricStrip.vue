<script setup>
defineProps({
  items: { type: Array, default: () => [] }
});
</script>

<template>
  <div class="rc-metrics">
    <div
      v-for="item in items"
      :key="item.key || item.label"
      class="rc-metric"
      :class="item.tone ? 'rc-metric-' + item.tone : ''"
    >
      <span class="rc-metric-label">{{ item.label }}</span>
      <b class="rc-metric-value">{{ item.value }}</b>
      <span v-if="item.sub" class="rc-metric-sub">{{ item.sub }}</span>
    </div>
  </div>
</template>

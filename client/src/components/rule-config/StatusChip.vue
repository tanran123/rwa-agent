<script setup>
defineProps({
  label: { type: String, default: "" },
  tone: { type: String, default: "muted" },
  count: { type: [Number, String], default: null },
  dot: { type: Boolean, default: true }
});
</script>

<template>
  <span class="rc-chip" :class="'rc-chip-' + tone">
    <i v-if="dot" class="rc-chip-dot" aria-hidden="true"></i>
    <span><slot>{{ label }}</slot></span>
    <b v-if="count != null && count !== ''">{{ count }}</b>
  </span>
</template>

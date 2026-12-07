<script setup>
defineProps({
  compact: { type: Boolean, default: false }
});
</script>

<template>
  <div class="rc-shell" :class="{ 'rc-shell-compact': compact }">
    <div v-if="$slots.context" class="rc-context"><slot name="context" /></div>
    <div v-if="$slots.toolbar" class="rc-shell-toolbar"><slot name="toolbar" /></div>
    <div class="rc-shell-main"><slot /></div>
  </div>
</template>

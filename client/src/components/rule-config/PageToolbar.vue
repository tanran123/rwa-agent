<script setup>
defineProps({
  sticky: { type: Boolean, default: false }
});
</script>

<template>
  <div class="rc-toolbar" :class="{ 'rc-toolbar-sticky': sticky }">
    <div class="rc-toolbar-left"><slot name="left" /></div>
    <span class="spacer"></span>
    <div class="rc-toolbar-right"><slot name="right" /></div>
  </div>
</template>

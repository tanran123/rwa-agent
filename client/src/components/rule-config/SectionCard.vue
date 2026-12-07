<script setup>
defineProps({
  title: { type: String, default: "" },
  sub: { type: String, default: "" },
  tone: { type: String, default: "" }
});
</script>

<template>
  <section class="rc-card" :class="tone ? 'rc-card-' + tone : ''">
    <header v-if="title || $slots.actions" class="rc-card-head">
      <div class="rc-card-title">
        <h3>{{ title }}</h3>
        <span v-if="sub" class="rc-card-sub">{{ sub }}</span>
      </div>
      <span class="spacer"></span>
      <div v-if="$slots.actions" class="rc-card-actions"><slot name="actions" /></div>
    </header>
    <div class="rc-card-body"><slot /></div>
  </section>
</template>

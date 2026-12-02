<script setup>
defineProps({ dark: Boolean }) // dark: the page is dark now, so the icon is the sun that switches back
</script>

<template>
  <svg class="theme-icon" viewBox="0 0 24 24" aria-hidden="true">
    <g v-if="dark" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
      <circle cx="12" cy="12" r="4" fill="currentColor" />
      <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8" />
    </g>
    <path v-else d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11Z" fill="currentColor" />
  </svg>
</template>

<style scoped>
.theme-icon { width: 1.3em; height: 1.3em; flex: none; }
</style>

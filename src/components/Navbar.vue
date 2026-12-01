<script setup>
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import links from '../nav.js'

const route = useRoute()
const dark = ref(document.documentElement.dataset.theme === 'dark')

function toggleTheme() {
  dark.value = !dark.value
  const theme = dark.value ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  try { localStorage.theme = theme } catch {}
}
</script>

<template>
  <nav class="nav container" aria-label="Main">
    <RouterLink v-for="link in links.filter((l) => l.id !== route.name)" :key="link.id" :to="link.to" class="chip">{{ link.label }}</RouterLink>
    <button class="chip theme" type="button" :aria-label="dark ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
      {{ dark ? '☀' : '☾' }}
    </button>
  </nav>
</template>

<style scoped>
/* every link is a solid pill, so it reads the same over any photo or pattern, in both themes */
.nav { display: flex; align-items: center; gap: 10px; padding-top: 16px; }
.chip { background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
.theme { justify-content: center; min-width: 44px; margin-left: auto; padding-inline: 0; }

@media (max-width: 640px) {
  .nav { gap: 8px; }
  .chip { min-height: 44px; padding: 4px 14px; font-size: 1.15rem; }
}
</style>

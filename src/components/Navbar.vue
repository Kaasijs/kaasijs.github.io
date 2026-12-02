<script setup>
import { ref } from 'vue'
import { useRoute } from 'vue-router'
import { signInUrl, signOut, viewer } from '../photoStore.js'
import links from '../nav.js'
import DiscordIcon from './DiscordIcon.vue'

const route = useRoute()
const dark = ref(document.documentElement.dataset.theme === 'dark')

function toggleTheme() {
  dark.value = !dark.value
  const theme = dark.value ? 'dark' : 'light'
  document.documentElement.dataset.theme = theme
  try { localStorage.theme = theme } catch {}
}

// the address to come back to is worked out when you click, not when the bar was drawn
const signIn = () => location.assign(signInUrl())
</script>

<template>
  <nav class="nav container" aria-label="Main">
    <RouterLink v-for="link in links.filter((l) => l.id !== route.name)" :key="link.id" :to="link.to" class="chip">{{ link.label }}</RouterLink>
    <div class="side">
      <!-- the account chips wait until the photo server has said who is looking: signed out (null) or signed in (an object) -->
      <RouterLink v-if="viewer?.admin && route.name !== 'edit'" to="/edit" class="chip">edit</RouterLink>
      <button v-if="viewer" class="chip" type="button" @click="signOut">sign out</button>
      <a v-else-if="viewer === null" class="chip" :href="signInUrl()" @click.prevent="signIn"><DiscordIcon />sign in</a>
      <button class="chip theme" type="button" :aria-label="dark ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
        {{ dark ? '☀' : '☾' }}
      </button>
    </div>
  </nav>
</template>

<style scoped>
/* every link is a solid pill, so it reads the same over any photo or pattern, in both themes */
.nav { display: flex; align-items: center; gap: 10px; padding-top: 16px; }
.side { display: flex; align-items: center; gap: 10px; margin-left: auto; }
.chip { background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
.theme { justify-content: center; min-width: 44px; padding-inline: 0; }

@media (max-width: 640px) {
  .nav { flex-wrap: wrap; gap: 8px; } /* a phone has no room for everything on one row */
  .side { gap: 8px; }
  .chip { min-height: 44px; padding: 4px 14px; font-size: 1.15rem; }
}
</style>

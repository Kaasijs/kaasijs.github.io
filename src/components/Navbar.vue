<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { signInUrl, signOut, viewer } from '../photoStore.js'
import links, { adminLinks } from '../nav.js'
import DiscordIcon from './DiscordIcon.vue'
import ProfilePic from './ProfilePic.vue'
import ThemeIcon from './ThemeIcon.vue'

const route = useRoute()
const dark = ref(document.documentElement.dataset.theme === 'dark')
const open = ref(false) // the menu on a phone
const accountOpen = ref(false) // the small menu under the profile picture
const account = ref(null)
const inAdmin = computed(() => route.path.startsWith('/admin'))
const shown = computed(() => (inAdmin.value ? adminLinks.filter((link) => (link.id === 'admin-people' ? viewer.value?.admin : link.id === 'admin-card' ? viewer.value?.person : true)) : links)) // all of them, always: the one for this page is only grayed, so nothing moves
watch(() => route.fullPath, () => { open.value = false; accountOpen.value = false })

// the account menu closes on a click anywhere else and on Escape
const away = (e) => { if (accountOpen.value && !account.value?.contains(e.target)) accountOpen.value = false }
const escape = (e) => { if (e.key === 'Escape') accountOpen.value = false }
onMounted(() => { addEventListener('click', away); addEventListener('keydown', escape) })
onBeforeUnmount(() => { removeEventListener('click', away); removeEventListener('keydown', escape) })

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
  <nav class="nav container" :class="{ wide: inAdmin }" aria-label="Main">
    <button class="chip menu" type="button" aria-controls="menu" :aria-expanded="open" aria-label="Menu" @click="open = !open">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16" /></svg>
    </button>
    <div id="menu" class="links" :class="{ open }" @click="open = false">
      <template v-for="link in shown" :key="link.id">
        <span v-if="link.id === route.name" class="chip current" aria-current="page">{{ link.label }}</span>
        <RouterLink v-else :to="link.to" class="chip">{{ link.label }}</RouterLink>
      </template>
      <div class="side">
        <!-- the account chips wait until the photo server has said who is looking: signed out (null) or signed in (an object) -->
        <a v-if="viewer === null" class="chip" :href="signInUrl()" @click.prevent="signIn"><DiscordIcon />sign in</a>
      </div>
    </div>
    <!-- admins and people from the registry: one chip that takes you into the admin area or back out of it, always in the same place -->
    <RouterLink v-if="viewer?.admin || viewer?.person" :to="inAdmin ? '/' : viewer.admin ? '/admin/gallery' : '/admin/card'" class="chip mode">{{ inAdmin ? 'exit admin' : 'admin' }}</RouterLink>
    <!-- signed in: just your picture, and the account menu opens from it -->
    <div v-if="viewer" ref="account" class="account">
      <button class="chip avatar" type="button" aria-haspopup="menu" :aria-expanded="accountOpen" :aria-label="`Account of ${viewer.name}`" @click="accountOpen = !accountOpen">
        <ProfilePic :name="viewer.person || viewer.name" />
      </button>
      <div v-if="accountOpen" class="account-menu" role="menu">
        <p>signed in as <b>{{ viewer.name }}</b></p>
        <RouterLink v-if="viewer.person" class="chip" role="menuitem" :to="`/card/${encodeURIComponent(viewer.person)}`">card</RouterLink>
        <button class="chip" type="button" role="menuitem" @click="signOut">sign out</button>
      </div>
    </div>
    <button class="chip theme" type="button" :aria-label="dark ? 'Switch to light mode' : 'Switch to dark mode'" @click="toggleTheme">
      <ThemeIcon :dark="dark" />
    </button>
  </nav>
</template>

<style scoped>
/* every link is a solid pill, so it reads the same over any photo or pattern, in both themes */
.nav { display: flex; align-items: center; gap: 10px; padding-top: 16px; }
.links { display: flex; flex: 1; align-items: center; gap: 10px; }
.side { display: flex; align-items: center; gap: 10px; margin-left: auto; }
.chip { background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
.mode { background: var(--ink); color: var(--bg); }
.current { opacity: 0.45; filter: grayscale(1); box-shadow: none; pointer-events: none; } /* where you are: there, but out of the way */
.theme, .menu { justify-content: center; min-width: 44px; min-height: 44px; padding-inline: 0; }
.avatar { padding: 0; }
.account { position: relative; }
.account-menu { position: absolute; top: calc(100% + 10px); right: 0; z-index: 11; display: grid; gap: 8px; min-width: 200px; padding: 14px; border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
.account-menu p { margin: 0 0 2px; color: var(--ink-soft); font-size: 1.15rem; overflow-wrap: anywhere; }
.account-menu b { color: var(--ink); }
.account-menu .chip { justify-content: center; background: var(--pink-soft); box-shadow: none; }
.menu { display: none; }
.menu svg { width: 24px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; }

@media (max-width: 640px) {
  .menu { display: inline-flex; margin-right: auto; } /* the menu button on the left, your picture and the theme toggle together on the right */
  /* everything but the menu button and the theme toggle folds into a panel under the bar */
  .links { display: none; position: absolute; top: 68px; left: 0; right: 0; flex-direction: column; align-items: stretch; padding: 12px; border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
  .links.open { display: flex; }
  .side { flex-direction: column; align-items: stretch; margin-left: 0; }
  .links .chip { justify-content: center; min-height: 44px; background: var(--pink-soft); box-shadow: none; font-size: 1.15rem; }
}
</style>

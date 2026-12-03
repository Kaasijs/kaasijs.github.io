<script setup>
import { onMounted, ref } from 'vue'
import * as api from '../../api.js'
import { setViewer, signOut } from '../../photoStore.js'
import DiscordIcon from '../DiscordIcon.vue'

// The frame of every admin page: who may look. The page's own content (the slot) only shows for an admin (or, on the pages that say
// `members`, a person from the registry), and `ready` fires when it may start loading its data. Everything is enforced by the server too: this only shows what an admin may do.
const props = defineProps({ members: Boolean })
const emit = defineEmits(['ready'])

const state = ref('loading') // loading, offline, signedOut, noAccess or ready
const who = ref('')

async function boot() {
  state.value = 'loading'
  try {
    const me = await api.me()
    who.value = me.name ?? ''
    setViewer(me.signedIn ? { name: me.name, person: me.person, admin: me.admin } : null) // the navbar shows sign in or sign out from this
    state.value = !me.signedIn ? 'signedOut' : me.admin || (props.members && me.person) ? 'ready' : 'noAccess'
  } catch {
    state.value = 'offline'
    return
  }
  if (state.value === 'ready') emit('ready')
}
onMounted(boot)
</script>

<template>
  <main class="container wide edit">
    <p v-if="state === 'loading'" class="note">loading…</p>

    <section v-else-if="state === 'offline'" class="card message">
      <p>The photo server cannot be reached right now.</p>
      <button class="chip on" type="button" @click="boot">try again</button>
    </section>

    <section v-else-if="state === 'signedOut'" class="card message">
      <p>Sign in with Discord to edit photos.</p>
      <a class="chip on" :href="api.signInUrl()"><DiscordIcon />sign in with Discord</a>
    </section>

    <section v-else-if="state === 'noAccess'" class="card message">
      <p>You are signed in as {{ who }}, but {{ members ? 'only people on the site' : 'only admins' }} can edit here.</p>
      <button class="chip on" type="button" @click="signOut">sign out</button>
    </section>

    <slot v-else />
  </main>
</template>

<style>
/* the form controls of the whole editor, so the pieces share one look: pills, the pink field colour, a visible focus */
.edit input[type='text'], .edit input[type='url'], .edit input[type='search'], .edit input[type='datetime-local'], .edit select, .edit textarea {
  min-width: 0;
  padding: 8px 16px;
  border: 0;
  border-radius: var(--radius-pill);
  background: var(--pink-soft);
  color: var(--ink);
}
.edit select, .edit textarea { font: inherit; } /* base.css only passes the font on to buttons and inputs */
.edit textarea { width: 100%; border-radius: 18px; resize: vertical; }
.edit ::placeholder { color: var(--ink-soft); opacity: 1; }
.edit input:focus-visible, .edit select:focus-visible, .edit textarea:focus-visible, .edit button:focus-visible, .edit a:focus-visible { outline: 3px solid var(--blue); outline-offset: 2px; }
.edit :disabled { cursor: not-allowed; }
</style>

<style scoped>
.edit { padding: var(--nav-space) 0 80px; }
.note { color: var(--ink-soft); }

.message { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.message:hover { transform: none; }
.message p { margin: 0; font-size: 1.6rem; }
.message .chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.message .chip.on { background: var(--ink); color: var(--bg); }
</style>

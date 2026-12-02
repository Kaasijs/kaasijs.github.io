<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as api from '../api.js'
import DiscordIcon from '../components/DiscordIcon.vue'
import BulkBar from '../components/edit/BulkBar.vue'
import PeopleTab from '../components/edit/PeopleTab.vue'
import PhotoPicker from '../components/edit/PhotoPicker.vue'
import { useLibrary } from '../components/edit/useLibrary.js'
import { setViewer, signOut } from '../photoStore.js'

// The admin editor. Everything here is enforced by the server too: this page only shows what an admin may do.
const state = ref('loading') // loading, offline, signedOut, noAccess or ready
const who = ref('')
const tab = ref('photos')
const people = ref([])
const scan = ref(null)
const { items, known, total, next, loading, error, filters, selected, load, toggle, selectShown, clear, patch } = useLibrary()

const peopleNames = computed(() => people.value.map((person) => person.name))
const selectedIds = computed(() => [...selected.value])
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let alive = true
let timer
onBeforeUnmount(() => { alive = false; clearTimeout(timer) })

async function loadPeople() {
  try { people.value = (await api.admin.people()).people } catch { /* the list just stays as it was */ }
}

// ---- scanning the box for new or changed photos ----------------------------------------------------------------------------------
const scanText = computed(() => {
  const s = scan.value
  if (!s) return ''
  if (s.state === 'running') return `scanning ${s.done} of ${s.total}…`
  if (s.state === 'offline') {
    const why = s.problems?.find((p) => p.hint)?.hint // the server says what is wrong when it knows, a key file ssh refuses for example
    return `the last scan could not reach the Storage Box${why ? `: ${why}` : ''}`
  }
  return s.errors + s.skipped ? `last scan: ${s.errors} unreadable, ${s.skipped} skipped` : ''
})
const scanTitle = computed(() => (scan.value?.problems ?? []).map((p) => [p.name ?? p.id, p.hint ?? p.reason ?? p.code].filter(Boolean).join(': ')).join('\n'))
let watching = false
async function followScan() {
  if (watching) return
  watching = true
  try {
    while (alive && scan.value?.state === 'running') {
      await sleep(1500)
      scan.value = await api.admin.scanStatus()
    }
  } catch { /* the next rescan tries again */ } finally {
    watching = false
  }
  if (alive) await Promise.all([load(true), loadPeople()]) // what the scan found
}
async function rescan() {
  try { scan.value = await api.admin.scan() } catch { return }
  followScan()
}

// ---- starting up and signing out --------------------------------------------------------------------------------------------------
async function boot() {
  state.value = 'loading'
  try {
    const me = await api.me()
    who.value = me.name ?? ''
    setViewer(me.signedIn ? { name: me.name, admin: me.admin } : null) // the navbar shows sign in or sign out from this
    state.value = !me.signedIn ? 'signedOut' : me.admin ? 'ready' : 'noAccess'
  } catch {
    state.value = 'offline'
    return
  }
  if (state.value !== 'ready') return
  await Promise.all([load(true), loadPeople(), api.admin.scanStatus().then((s) => { scan.value = s }, () => {})])
  followScan()
}
onMounted(boot)

// filters reload the list from the top, a moment after you stop typing
watch(() => [filters.q, filters.person, filters.private, filters.incomplete], () => {
  if (state.value !== 'ready') return
  clearTimeout(timer)
  timer = setTimeout(() => load(true), 250)
})

function onApplied(results) {
  patch(results)
  if (results.some((r) => r.changes.some((c) => c.field === 'people'))) loadPeople() // there may be new names to suggest
}
</script>

<template>
  <main class="container edit">
    <h1>edit photos</h1>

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
      <p>You are signed in as {{ who }}, but only admins can edit photos.</p>
      <button class="chip on" type="button" @click="signOut">sign out</button>
    </section>

    <template v-else>
      <div class="bar">
        <nav class="tabs" aria-label="Editor sections">
          <button class="chip" :class="{ on: tab === 'photos' }" type="button" :aria-current="tab === 'photos' || null" @click="tab = 'photos'">photos</button>
          <button class="chip" :class="{ on: tab === 'people' }" type="button" :aria-current="tab === 'people' || null" @click="tab = 'people'">people</button>
        </nav>
        <span class="spacer" />
        <span class="scan" :title="scanTitle" aria-live="polite">{{ scanText }}</span>
        <button class="chip" type="button" :disabled="scan?.state === 'running'" @click="rescan">rescan</button>
      </div>

      <div v-if="tab === 'photos'" class="workspace" :class="{ split: selected.size }">
        <div class="photos">
          <PhotoPicker
            v-model:filters="filters"
            :items="items"
            :selected="selected"
            :total="total"
            :has-more="next !== null"
            :loading="loading"
            :error="error"
            :people="peopleNames"
            @toggle="toggle"
            @select-shown="selectShown"
            @clear="clear"
            @more="load(false)"
          />
        </div>
        <BulkBar v-if="selected.size" :ids="selectedIds" :records="known" :people="peopleNames" @applied="onApplied" @clear="clear" />
      </div>
      <PeopleTab v-else :people="people" @saved="loadPeople" />
    </template>
  </main>
</template>

<style>
/* the form controls of the whole editor, so the pieces share one look: pills, the pink field colour, a visible focus */
.edit input[type='text'], .edit input[type='search'], .edit input[type='datetime-local'], .edit select, .edit textarea {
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
h1 { margin-bottom: 24px; font-size: clamp(3.2rem, 7vw, 5rem); }
.note { color: var(--ink-soft); }

.message { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.message:hover { transform: none; }
.message p { margin: 0; font-size: 1.6rem; }

/* with a selection the grid makes room for the edit panel beside it (below a certain width the panel sits under the grid instead) */
.workspace.split { display: grid; grid-template-columns: minmax(0, 1fr) 400px; gap: 24px; align-items: start; }
@media (max-width: 1000px) {
  .workspace.split { display: block; }
}

.bar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 24px; }
.tabs { display: flex; gap: 10px; }
.bar .chip, .message .chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.bar .chip.on, .message .chip.on { background: var(--ink); color: var(--bg); }
.spacer { flex: 1; }
.scan { color: var(--ink-soft); }
.chip:disabled { opacity: 0.45; transform: none; }
</style>

<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { complete, load, photos, problem, status } from '../photoStore.js'
import usePhoto from '../usePhoto.js'
import SiteFooter from '../components/SiteFooter.vue'
import PhotoGrid from '../components/PhotoGrid.vue'
import PhotoDetails from '../components/PhotoDetails.vue'

load() // every photo this visitor may see; they arrive from the photo server after the page is up

// The search lives in the URL (?q=mochi), so a search is a link you can share. It finds people by name too.
const route = useRoute()
const router = useRouter()
const query = computed(() => String(route.query.q ?? ''))

const text = ref(query.value) // what is typed in the search box
watch(query, (q) => { text.value = q })
const search = () => router.push({ query: { q: text.value.trim() || undefined, sort: route.query.sort } })

// The order: newest first (as the server sends them), oldest first, or by title. It lives in the URL too (?sort=oldest).
const SORTS = { newest: 'newest first', oldest: 'oldest first', title: 'title A to Z', 'title-desc': 'title Z to A' }
const sort = computed(() => (route.query.sort in SORTS ? route.query.sort : 'newest'))
const setSort = (e) => router.push({ query: { q: query.value || undefined, sort: e.target.value === 'newest' ? undefined : e.target.value } })
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }) // "photo 2" before "photo 10"
const byDate = (a, b) => (a.taken === '') - (b.taken === '') || a.taken.localeCompare(b.taken) || a.id.localeCompare(b.id) // undated last
const ORDERS = {
  newest: null,
  oldest: byDate,
  title: (a, b) => collator.compare(a.title, b.title) || a.id.localeCompare(b.id),
  'title-desc': (a, b) => collator.compare(b.title, a.title) || a.id.localeCompare(b.id),
}

// every word of the search must match one of the photo's fields
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  const found = photos.value.filter((p) => {
    const haystack = [p.title, p.description, p.location, p.event, p.camera, p.photographer, p.month, ...p.people, ...p.tags].join(' ').toLowerCase()
    return words.every((w) => haystack.includes(w))
  })
  return ORDERS[sort.value] ? found.sort(ORDERS[sort.value]) : found
})

const { open, show, close } = usePhoto(photos)
</script>

<template>
  <main class="container">
    <form class="search" role="search" @submit.prevent="search">
      <input v-model="text" type="search" placeholder="search photos…" aria-label="Search people, places and cameras" />
      <button class="chip on" type="submit">search</button>
      <select :value="sort" aria-label="Sort" @change="setSort">
        <option v-for="(label, value) in SORTS" :key="value" :value="value">{{ label }}</option>
      </select>
    </form>

    <PhotoGrid v-if="complete" :photos="shown" :flat="sort === 'title' || sort === 'title-desc'" @open="show" />
    <section v-else-if="status === 'offline'" class="card offline" role="status">
      <p>{{ problem === 'starting' ? 'The photo server is still starting up.' : 'The photos are offline right now.' }}</p>
      <button class="chip on" type="button" @click="load()">try again</button>
    </section>
    <p v-else class="wait" role="status">loading photos…</p>
  </main>

  <PhotoDetails :photo="open" :list="shown" @show="show" @close="close" />
  <SiteFooter />
</template>

<style scoped>
main { padding: var(--nav-space) 0 0; }

.search { display: flex; gap: 10px; margin-bottom: 40px; }
.search input[type='search'] { flex: 1; min-width: 0; padding: 10px 20px; border: 0; border-radius: var(--radius-pill); background: var(--surface); box-shadow: var(--shadow); }
.search input::placeholder { color: var(--ink-soft); opacity: 1; }
.search .chip { padding: 10px 22px; }
.search select { padding: 10px 18px; border: 0; border-radius: var(--radius-pill); background: var(--surface); color: var(--ink); box-shadow: var(--shadow); font: inherit; }

.wait { margin: 0; color: var(--ink-soft); font-size: 1.6rem; }
.offline { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.offline:hover { transform: none; } /* a message box, not something to pick up */
.offline p { margin: 0; font-size: 1.6rem; }
</style>

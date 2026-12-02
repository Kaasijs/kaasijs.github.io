<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import profiles from 'virtual:profiles'
import { complete, load, people, photos, problem, status } from '../photoStore.js'
import usePhoto from '../usePhoto.js'
import SiteFooter from '../components/SiteFooter.vue'
import PhotoGrid from '../components/PhotoGrid.vue'
import PhotoDetails from '../components/PhotoDetails.vue'

load() // every photo this visitor may see; they arrive from the photo server after the page is up

// Filters live in the URL (?q=mochi&person=Luna), so a search is a link you can share.
const route = useRoute()
const router = useRouter()
const query = computed(() => String(route.query.q ?? ''))
const person = computed(() => String(route.query.person ?? ''))

const text = ref(query.value) // what is typed in the search box
watch(query, (q) => { text.value = q })
const search = () => router.push({ query: { q: text.value.trim() || undefined, person: person.value || undefined } })

// every word of the search must match one of the photo's fields
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  const who = person.value.toLowerCase()
  return photos.value.filter((p) => {
    const haystack = [p.title, p.description, p.location, p.event, p.camera, p.photographer, p.month, ...p.people, ...p.tags].join(' ').toLowerCase()
    return (!who || p.people.some((name) => name.toLowerCase() === who)) && words.every((w) => haystack.includes(w))
  })
})

// A profile picture is a static file in public/profiles; people without one get their initial.
const picture = (name) => {
  const slug = name.toLowerCase().replace(/\s+/g, '-')
  const file = ['webp', 'png'].map((ext) => `${slug}.${ext}`).find((f) => profiles.includes(f))
  return file ? `/profiles/${file}` : ''
}

const { open, show, close } = usePhoto(photos)
</script>

<template>
  <main class="container">
    <h1>photos</h1>

    <form class="search" role="search" @submit.prevent="search">
      <input v-model="text" type="search" placeholder="search photos…" aria-label="Search people, places and cameras" />
      <button class="chip on" type="submit">search</button>
    </form>

    <nav v-if="status === 'ready'" class="people" aria-label="Filter by person">
      <RouterLink class="chip" :class="{ on: !person }" :aria-current="!person || null" :to="{ path: '/gallery' }">everyone</RouterLink>
      <RouterLink
        v-for="p in people"
        :key="p.name"
        class="chip person"
        :class="{ on: person === p.name }"
        :aria-current="person === p.name || null"
        :to="{ path: '/gallery', query: { person: p.name } }"
      >
        <span class="pic">{{ [...p.name][0] }}<img v-if="picture(p.name)" :src="picture(p.name)" alt="" /></span>
        {{ p.name }}
      </RouterLink>
    </nav>

    <PhotoGrid v-if="complete" :photos="shown" @open="show" />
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
h1 { margin-bottom: 24px; font-size: clamp(3.2rem, 7vw, 5rem); }

.search { display: flex; gap: 10px; margin-bottom: 20px; }
.search input[type='search'] { flex: 1; min-width: 0; padding: 10px 20px; border: 0; border-radius: var(--radius-pill); background: var(--surface); box-shadow: var(--shadow); }
.search input::placeholder { color: var(--ink-soft); opacity: 1; }
.search .chip { padding: 10px 22px; }

.people { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 40px; }
.people .chip { box-shadow: var(--shadow); } /* without it the pale chips dissolve into the sticker pattern */
.person { padding: 4px 18px 4px 4px; }
.pic { position: relative; display: grid; place-items: center; width: 36px; height: 36px; overflow: hidden; border-radius: 50%; background: var(--blue-soft); color: var(--ink); }
.pic img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }

.wait { margin: 0; color: var(--ink-soft); font-size: 1.6rem; }
.offline { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.offline:hover { transform: none; } /* a message box, not something to pick up */
.offline p { margin: 0; font-size: 1.6rem; }
</style>

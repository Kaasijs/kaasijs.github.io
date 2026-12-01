<script setup>
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import photos from '../photos.json'
import people from '../people.json'
import usePhoto from '../usePhoto.js'
import SiteFooter from '../components/SiteFooter.vue'
import PhotoGrid from '../components/PhotoGrid.vue'
import PhotoDetails from '../components/PhotoDetails.vue'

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
  return photos.filter((p) => {
    const haystack = [p.title, p.location, p.camera, p.photographer, p.month, ...p.people, ...p.tags].join(' ').toLowerCase()
    return (!person.value || p.people.includes(person.value)) && words.every((w) => haystack.includes(w))
  })
})

const { open, show, close } = usePhoto(photos)
</script>

<template>
  <main class="container">
    <h1>photos</h1>

    <form class="search" role="search" @submit.prevent="search">
      <input v-model="text" type="search" placeholder="search photos…" aria-label="Search people, places and cameras" />
      <button class="chip on" type="submit">search</button>
    </form>

    <nav class="people" aria-label="Filter by person">
      <RouterLink class="chip" :class="{ on: !person }" :aria-current="!person || null" :to="{ path: '/gallery' }">everyone</RouterLink>
      <RouterLink
        v-for="p in people"
        :key="p.name"
        class="chip person"
        :class="{ on: person === p.name }"
        :aria-current="person === p.name || null"
        :to="{ path: '/gallery', query: { person: p.name } }"
      >
        <span class="pic">{{ [...p.name][0] }}<img v-if="p.profile" :src="p.profile" alt="" /></span>
        {{ p.name }}
      </RouterLink>
    </nav>

    <PhotoGrid :photos="shown" @open="show" />
  </main>

  <PhotoDetails :photo="open" :list="shown" @show="show" @close="close" />
  <SiteFooter />
</template>

<style scoped>
main { padding: 110px 0 0; }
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
</style>

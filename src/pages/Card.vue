<script setup>
import { ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import * as api from '../api.js'
import { load as loadViewer } from '../photoStore.js'
import CardView from '../components/CardView.vue'
import SiteFooter from '../components/SiteFooter.vue'
import NotFound from './NotFound.vue'

// A person's public card, loaded by name; CardView draws it.

const route = useRoute()
const card = ref(null)
const state = ref('loading') // loading, ready, missing or offline

async function load(name) {
  state.value = 'loading'
  try {
    card.value = (await api.card(name)).card
    state.value = 'ready'
    document.title = `${card.value.name} · Kaasijs`
  } catch (err) {
    state.value = err.status === 404 ? 'missing' : 'offline'
  }
}
loadViewer({ limit: 1 }) // so the navbar knows who is looking
watch(() => route.params.name, load, { immediate: true })
</script>

<template>
  <NotFound v-if="state === 'missing'" />
  <main v-else class="person">
    <p v-if="state === 'loading'" class="note container">loading…</p>
    <section v-else-if="state === 'offline'" class="card message container">
      <p>The photo server cannot be reached right now.</p>
      <button class="chip" type="button" @click="load(route.params.name)">try again</button>
    </section>

    <CardView v-else :card="card" />
  </main>
  <SiteFooter />
</template>

<style scoped>
.person { min-height: 70svh; }
.note, .message { margin-top: var(--nav-space); }
.note { color: var(--ink-soft); }
.message { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.message p { margin: 0; }
.chip { background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
</style>

<script setup>
import { computed, defineAsyncComponent, h, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import * as api from '../api.js'
import { load as loadViewer } from '../photoStore.js'
import ProfilePic from '../components/ProfilePic.vue'
import SiteFooter from '../components/SiteFooter.vue'
import SocialLinks from '../components/SocialLinks.vue'
import NotFound from './NotFound.vue'

// A person's public card: picture or 3D avatar, name, tagline, biography and links. Everything is shown as text, never as HTML.
// three.js loads only when there is an avatar to show.
const AvatarViewer = defineAsyncComponent({ loader: () => import('../components/AvatarViewer.vue'), loadingComponent: { render: () => h('div') }, delay: 0 })

const route = useRoute()
const card = ref(null)
const state = ref('loading') // loading, ready, missing or offline
const own = computed(() => card.value?.avatar || '') // the address of their own GLB
const avatar = computed(() => own.value || card.value?.name === 'kaasijs') // kaasijs is the avatar the site already has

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
  <main v-else class="container person">
    <p v-if="state === 'loading'" class="note">loading…</p>
    <section v-else-if="state === 'offline'" class="card message">
      <p>The photo server cannot be reached right now.</p>
      <button class="chip" type="button" @click="load(route.params.name)">try again</button>
    </section>

    <section v-else class="profile" :class="{ with3d: avatar, tinted: card.background }" :style="{ '--tint': card.background }">
      <div v-if="avatar" class="stage"><AvatarViewer :key="own" class="viewer" :src="own" :owner="card.name" /></div>
      <div class="about card">
        <ProfilePic v-if="!avatar" :name="card.name" class="pic" />
        <h1>{{ card.name }}</h1>
        <p v-if="card.tagline" class="tagline">{{ card.tagline }}</p>
        <p v-if="card.bio" class="bio">{{ card.bio }}</p>
        <p v-if="!card.tagline && !card.bio && !card.links.length" class="note">nothing here yet.</p>
      </div>
      <SocialLinks v-if="card.links.length" class="links" :links="card.links" />
    </section>
  </main>
  <SiteFooter />
</template>

<style scoped>
.person { min-height: 70svh; padding: var(--nav-space) 0 60px; }
.note { color: var(--ink-soft); }
.message { display: grid; justify-items: start; gap: 12px; max-width: 520px; padding: 28px 32px; }
.message p { margin: 0; }
.profile { display: grid; gap: 24px; max-width: 760px; margin: 0 auto; }
.profile.with3d { grid-template-columns: minmax(260px, 380px) minmax(0, 1fr); max-width: 1100px; align-items: start; }
.profile.with3d .links { grid-column: 1 / -1; }
.profile.tinted { padding: 24px; border-radius: var(--radius); background: var(--tint); }
.stage { --avatar-x: 0.5; --avatar-crop: 0.3; position: relative; height: min(70svh, 560px); }
.viewer { position: absolute; inset: 0; }
.about { display: grid; justify-items: start; gap: 10px; padding: 28px 32px; }
.about:hover { transform: none; }
.pic { --size: 120px; font-size: 3rem; }
h1 { margin: 0; font-size: 3.2rem; overflow-wrap: anywhere; }
.tagline { margin: 0; color: var(--ink-soft); font-size: 1.7rem; }
.bio { margin: 0; white-space: pre-line; overflow-wrap: anywhere; } /* line breaks stay; it is only ever text */
.chip { background: var(--surface); color: var(--ink); box-shadow: var(--shadow); }
@media (max-width: 760px) {
  .profile.with3d { grid-template-columns: 1fr; }
  .stage { height: 52svh; }
}
</style>

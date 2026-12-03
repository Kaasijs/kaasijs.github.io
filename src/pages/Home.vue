<script setup>
import { computed, defineAsyncComponent, h } from 'vue'
import { siSteam } from 'simple-icons'
import { load, photos } from '../photoStore.js'
import usePhoto from '../usePhoto.js'
import PhotoSlideshow from '../components/PhotoSlideshow.vue'
import SocialLinks from '../components/SocialLinks.vue'
import PhotoDetails from '../components/PhotoDetails.vue'
import SiteFooter from '../components/SiteFooter.vue'

// three.js is the heaviest part of the site, so the avatar loads after the page has already painted.
// Until then an empty box stands in for it, so nothing shifts when it arrives.
const AvatarViewer = defineAsyncComponent({
  loader: () => import('../components/AvatarViewer.vue'),
  loadingComponent: { render: () => h('div') },
  delay: 0,
})

// The favorite photos (or the newest ones when none is marked) play along the top. They arrive from the photo server after the page
// is up; until they do, or when the server cannot be reached, the hero is just the avatar and the intro.
const recent = computed(() => photos.value.slice(0, 10))
load({ limit: 10, favorite: true })

const { open, show, close } = usePhoto(recent)
</script>

<template>
  <header id="top" class="hero">
    <PhotoSlideshow v-if="recent.length" class="strip" :images="recent" @open="show" />
    <AvatarViewer class="hero-avatar" owner="kaasijs" />
    <div class="intro container">
      <h1><img class="logo" src="/assets/logo.webp" alt="Kaasijs" /></h1>
      <p>Developer, artist and a very fluffy pink-and-blue critter.</p>
      <div class="chips">
        <span class="chip">she/her</span>
        <span class="chip">developer</span>
        <span class="chip">artist</span>
      </div>
    </div>
  </header>

  <main>
    <section id="socials" v-reveal class="section container">
      <h2>find me around</h2>
      <SocialLinks />
    </section>

    <section id="projects" v-reveal class="section container">
      <h2>what i'm building</h2>
      <a class="project card" href="https://store.steampowered.com/app/3691440/Friendly_Firewall/" target="_blank" rel="noopener">
        <div class="about">
          <span class="chip on">in development</span>
          <h3>Devils Resort</h3>
          <p>A roguelike multiplayer game...</p>
        </div>
        <span class="chip on steam"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="siSteam.path" /></svg> View on Steam</span>
      </a>
    </section>
  </main>

  <PhotoDetails :photo="open" :list="recent" @show="show" @close="close" />

  <SiteFooter />
</template>

<style scoped>
.hero { position: relative; display: flex; align-items: center; min-height: 100svh; overflow: clip; }
/* the photos fade out into the page background itself, and fade in when they arrive */
.strip { mask-image: linear-gradient(#000 75%, transparent); animation: appear 0.8s both; }
/* the avatar fills the hero; --avatar-x is where its body sits across it, and clicks pass through to the photos */
.hero-avatar { --avatar-x: 0.76; --avatar-crop: 0.55; position: absolute; inset: 0; z-index: 1; pointer-events: none; }

/* the intro is only text and a logo, so clicks and hovers pass through it to the photos behind */
.intro { position: relative; z-index: 2; padding-bottom: 6svh; color: var(--on-photo); pointer-events: none; }
.logo { width: min(600px, 40vw); filter: drop-shadow(6px 6px 0 var(--outline)); animation: pop 0.9s var(--ease); }
.intro p { max-width: 460px; margin: 8px 0 18px; font-size: 1.6rem; text-shadow: var(--text-shadow); }
.chips { display: flex; flex-wrap: wrap; gap: 8px; }
.chips .chip:nth-child(2) { background: var(--blue-soft); }

.project { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px; padding: 32px; background: linear-gradient(120deg, var(--blue-soft), var(--pink-soft)); }
.about { display: grid; justify-items: start; gap: 8px; }
.project h3 { font-size: 2.3rem; }
.project p { margin: 0; color: var(--ink-soft); }
.steam svg { width: 24px; fill: currentColor; }

@keyframes pop { from { transform: translateY(30px) scale(0.9); } }
@keyframes appear { from { opacity: 0; } }

@media (max-width: 760px) {
  /* the avatar fills the hero as on a desktop; the logo, text and chips sit centred on top of it, low enough to leave the face free */
  .hero { justify-content: center; align-items: flex-end; }
  .hero-avatar { --avatar-x: 0.5; --avatar-crop: 0.3; }
  .intro { display: grid; justify-items: center; padding-bottom: 28px; text-align: center; }
  .logo { width: min(420px, 80vw); }
  .intro p { font-size: 1.35rem; }
  .chips { justify-content: center; }
}
</style>

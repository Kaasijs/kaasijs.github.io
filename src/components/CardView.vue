<script setup>
import { computed, defineAsyncComponent, h, onBeforeUnmount, watchEffect } from 'vue'
import { cardImage } from '../api.js'
import { LOOK } from '../platformLook.js'
import ProfilePic from './ProfilePic.vue'
import SocialLinks from './SocialLinks.vue'

// A person's card as the public sees it: the name on the left and a big avatar on the right, then the blocks the person chose in
// the order they chose them (biography, socials, pricesheet; each kind as often as they like, each with an optional heading). Everything is shown as text, never as HTML.
// The card page shows it as it is saved, the editor with what is being typed (preview: petting the avatar then tells nobody).
// three.js loads only when there is an avatar to show.
const AvatarViewer = defineAsyncComponent({ loader: () => import('./AvatarViewer.vue'), loadingComponent: { render: () => h('div') }, delay: 0 })

const props = defineProps({ card: { type: Object, required: true }, preview: Boolean, embedded: Boolean }) // embedded: under something else on a page (the home page), so no room for the navbar above it
const iconOf = (item) => LOOK[item.platform]?.[0]
const own = computed(() => props.card.avatar || '') // the address of their own GLB
const avatar = computed(() => own.value || props.card.name === 'kaasijs') // kaasijs is the avatar the site already has
const filled = (one) => !!(one.text || one.links?.length || one.items?.length) // a block with nothing in it is not shown
// The card's own background is the site's scrolling sticker background with another picture: the same layer, tile size and animation, so
// only the --bg-image variable changes. On the card page that is the whole page; in the editor it is just the preview box.
const picture = computed(() => (props.card.background ? `url("${cardImage(props.card.background)}")` : ''))
const previewStyle = computed(() => ({ '--bg-image': picture.value || undefined }))
watchEffect(() => {
  if (props.preview) return
  if (picture.value) document.documentElement.style.setProperty('--bg-image', picture.value)
  else document.documentElement.style.removeProperty('--bg-image')
})
onBeforeUnmount(() => document.documentElement.style.removeProperty('--bg-image'))
</script>

<template>
  <div class="page" :class="{ preview, embedded, pictured: preview && card.background }" :style="preview ? previewStyle : undefined">
    <div class="wrap">
      <header class="top">
        <div class="who">
          <h1>{{ card.name }}</h1>
          <p v-if="card.tagline" class="tagline">{{ card.tagline }}</p>
        </div>
        <div class="face">
          <AvatarViewer v-if="avatar" :key="own" class="viewer" :src="own" :owner="preview ? '' : card.name" />
          <ProfilePic v-else :name="card.name" class="pic" />
        </div>
      </header>

      <template v-for="(one, i) in card.blocks" :key="i">
        <div v-if="one.type === 'spacer'" class="spacer" :class="one.size" aria-hidden="true"></div>
        <section v-else-if="filled(one)" class="block">
          <h2 v-if="one.type === 'heading'" class="heading">{{ one.text }}</h2>
          <p v-else-if="one.type === 'text'" class="text">{{ one.text }}</p>
          <div v-else-if="one.type === 'bio'" class="bio card">{{ one.text }}</div>
          <SocialLinks v-else-if="one.type === 'socials'" :links="one.links" />
          <div v-else-if="one.type === 'projects'" class="projects">
            <a v-for="(item, n) in one.items" :key="n" class="project card" :href="item.url" target="_blank" rel="noopener noreferrer">
              <div class="about">
                <span v-if="item.tag" class="chip on">{{ item.tag }}</span>
                <h3>{{ item.title }}</h3>
                <p v-if="item.text">{{ item.text }}</p>
              </div>
              <span class="chip on button">
                <img v-if="iconOf(item)?.image" :src="iconOf(item).image" alt="" />
                <svg v-else-if="iconOf(item)" viewBox="0 0 24 24" aria-hidden="true"><path :d="iconOf(item).path" /></svg>
                {{ item.label || 'Open' }}
              </span>
            </a>
          </div>
          <div v-else class="prices">
            <article v-for="(item, n) in one.items" :key="n" class="item card">
              <img v-if="item.image" :src="cardImage(item.image)" alt="" loading="lazy" />
              <h3>{{ item.title }}</h3>
              <p v-if="item.price" class="price">{{ item.price }}</p>
            </article>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.page { --top: max(320px, 20svh); padding: var(--nav-space) 0 60px; }
.page.embedded { padding-top: 40px; }
.page.preview { position: relative; isolation: isolate; padding: 16px 0; border-radius: var(--radius); overflow: hidden; background: var(--bg); }
.page.preview::before { content: ''; position: absolute; inset: calc(-1 * var(--tile)) 0 0; z-index: -1; background: var(--bg-image) 0 0 / var(--tile); animation: scroll-bg 25s linear infinite; will-change: transform; } /* the same layer as the page's own background (base.css) */
.wrap { display: grid; gap: 24px; width: min(1100px, 100% - 32px); margin: 0 auto; }

.top { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); align-items: center; height: var(--top); }
.who { display: grid; gap: 8px; justify-items: start; }
h1 { margin: 0; font-size: clamp(3.2rem, 7vw, 6rem); line-height: 1; overflow-wrap: anywhere; }
.tagline { margin: 0; color: var(--ink-soft); font-size: 1.7rem; }
.face { --avatar-x: 0.5; --avatar-crop: 0.55; position: relative; display: grid; place-items: center end; height: 100%; }
.viewer { position: absolute; inset: 0; }
.pic { --size: var(--top); font-size: 6rem; }

.bio { padding: 28px 32px; white-space: pre-line; overflow-wrap: anywhere; } /* line breaks stay; it is only ever text */
.bio:hover { transform: none; }
.projects { display: grid; gap: 16px; }
.project { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 20px; padding: 32px; background: linear-gradient(120deg, var(--blue-soft), var(--pink-soft)); }
.project .about { display: grid; justify-items: start; gap: 8px; }
.project h3 { font-size: 2.3rem; }
.project p { margin: 0; color: var(--ink-soft); }
.button svg, .button img { width: 24px; height: 24px; fill: currentColor; }
.chip.on { background: var(--ink); color: var(--bg); }
.prices { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 16px; }
.item { display: grid; align-content: start; gap: 8px; padding: 12px; }
.item:hover { transform: none; }
.item img { width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: calc(var(--radius) - 4px); }
h3 { margin: 0; font-size: 1.8rem; overflow-wrap: anywhere; }
.block { display: grid; gap: 16px; }
.spacer { height: 32px; }
.spacer.small { height: 12px; }
.spacer.large { height: 72px; }
.text { margin: 0; white-space: pre-line; overflow-wrap: anywhere; } /* plain writing straight on the background */
.heading { margin: 0; font-size: clamp(2.4rem, 4vw, 3.4rem); line-height: 1.1; overflow-wrap: anywhere; }
.price { margin: 0; color: var(--ink-soft); font-size: 1.5rem; }

@media (max-width: 640px) {
  .top { grid-template-columns: 1fr 1fr; }
}
</style>

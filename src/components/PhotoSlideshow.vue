<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import whileVisible from '../whileVisible.js'

const props = defineProps({ images: { type: Array, required: true } })
const emit = defineEmits(['open'])

const SPEED = 30 // px per second
const MOVED = 6 // px of dragging before a press stops being a click

// Repeat the photos so one set is always wider than the screen, then render it twice for a seamless loop.
const set = computed(() => {
  const n = props.images.length
  return Array.from({ length: n && Math.max(6, n) }, (_, i) => props.images[i % n])
})

const root = ref(null)
const track = ref(null)
let x = 0, glide = 0, stop
let held = null // the press in progress: where it started and how far it has moved
let dragged = false

function scroll(dt) {
  if (!props.images.length) return // nothing to move: the photos have not arrived, or none are visible to this visitor
  const half = track.value.scrollWidth / 2
  if (!held) {
    x += SPEED * dt + glide * dt
    glide *= Math.max(0, 1 - dt * 4) // a flick slows down by itself
  }
  x = ((x % half) + half) % half
  track.value.style.transform = `translateX(${-x}px)`
}

// Hold and drag to flick through the photos; a press that hardly moved is a click and opens the photo (see onClick).
function onDown(e) {
  if (e.button > 0) return
  held = { at: e.clientX, moved: 0, last: e.clientX, time: performance.now() }
  dragged = false
  glide = 0
}
function onMove(e) {
  if (!held) return
  const dx = e.clientX - held.last
  held.moved += Math.abs(dx)
  held.last = e.clientX
  if (!dragged && held.moved > MOVED) {
    dragged = true
    root.value.setPointerCapture(e.pointerId) // only now, so a plain click still reaches the tile
  }
  const now = performance.now()
  glide = (-dx / Math.max(1, now - held.time)) * 1000 // px per second the strip was thrown at
  held.time = now
  if (dragged) x -= dx
}
function onUp() {
  if (!held) return
  if (!dragged || performance.now() - held.time > 100) glide = 0 // held still before letting go: no throw
  held = null
  setTimeout(() => { dragged = false }) // after the click that ends a drag, so keyboard clicks work again
}
// a drag ends in a click on the tile under the pointer, which must not open the photo
const onClick = (e, photo) => (dragged ? e.preventDefault() : emit('open', photo))

onMounted(() => { stop = whileVisible(root.value, scroll) })
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div ref="root" class="slideshow" @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp">
    <div ref="track" class="track">
      <!-- the second copy only exists to make the loop seamless, so it stays out of the tab order -->
      <button
        v-for="(photo, i) in [...set, ...set]"
        :key="i"
        class="tile"
        type="button"
        :aria-label="photo.description || 'photo'"
        :aria-hidden="i >= set.length || null"
        :tabindex="i >= set.length ? -1 : 0"
        @click="onClick($event, photo)"
      >
        <img :src="photo.medium" :srcset="`${photo.medium} 1200w, ${photo.large} 2400w`" sizes="(max-width: 700px) 100vw, 40vw" alt="" draggable="false" />
      </button>
    </div>
  </div>
</template>

<style scoped>
.slideshow { position: absolute; inset: 0; overflow: clip; touch-action: pan-y; /* up and down still scroll the page, sideways is the strip's */ cursor: grab; }
.slideshow:active { cursor: grabbing; }
.track { display: flex; height: 100%; will-change: transform; }
.tile { position: relative; flex: none; width: max(100vw / 5.5, 170px); /* ~5½ tall photos across a desktop screen */ height: 100%; padding: 0; background: none; cursor: inherit; transition: width 0.5s cubic-bezier(0.16, 1, 0.3, 1), box-shadow 0.4s; }
/* the hovered photo widens, pushes its neighbours aside and casts a soft shadow over them (the one soft shadow on the site) */
.tile:hover { z-index: 2; width: max(100vw / 3.6, 260px); box-shadow: 0 0 60px 20px color-mix(in srgb, var(--outline) 55%, transparent); }
.tile img { width: 100%; height: 100%; object-fit: cover; transition: filter 0.3s; user-select: none; }
.tile:hover img { filter: brightness(1.12) saturate(1.1); }
</style>

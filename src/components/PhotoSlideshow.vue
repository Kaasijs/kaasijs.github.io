<script setup>
import { ref, computed, onMounted, onBeforeUnmount } from 'vue'
import whileVisible from '../whileVisible.js'

const props = defineProps({ images: { type: Array, required: true } })
const emit = defineEmits(['open'])

const SPEED = 30 // px per second

// Repeat the photos so one set is always wider than the screen, then render it twice for a seamless loop.
const set = computed(() => {
  const n = props.images.length
  return Array.from({ length: n && Math.max(6, n) }, (_, i) => props.images[i % n])
})

const root = ref(null)
const track = ref(null)
let x = 0, kick = 0, stop

function scroll(dt) {
  if (!props.images.length) return // nothing to move: the photos have not arrived, or none are visible to this visitor
  const step = kick * Math.min(1, dt * 5) // ease out the arrow nudges
  kick -= step
  const half = track.value.scrollWidth / 2
  x = (((x + SPEED * dt + step) % half) + half) % half
  track.value.style.transform = `translateX(${-x}px)`
}

const nudge = (dir) => {
  const first = track.value?.firstElementChild
  if (first) kick += dir * first.offsetWidth
}

onMounted(() => { stop = whileVisible(root.value, scroll) })
onBeforeUnmount(() => stop?.())
</script>

<template>
  <div ref="root" class="slideshow">
    <div ref="track" class="track">
      <!-- the second copy only exists to make the loop seamless, so it stays out of the tab order -->
      <button
        v-for="(photo, i) in [...set, ...set]"
        :key="i"
        class="tile"
        type="button"
        :aria-label="photo.title"
        :aria-hidden="i >= set.length || null"
        :tabindex="i >= set.length ? -1 : 0"
        @click="emit('open', photo)"
      >
        <img :src="photo.medium" :srcset="`${photo.medium} 1200w, ${photo.large} 2400w`" sizes="(max-width: 700px) 100vw, 40vw" alt="" draggable="false" />
      </button>
    </div>
    <template v-if="images.length">
      <button class="arrow prev" type="button" aria-label="Previous photo" @click="nudge(-1)">‹</button>
      <button class="arrow next" type="button" aria-label="Next photo" @click="nudge(1)">›</button>
    </template>
  </div>
</template>

<style scoped>
.slideshow { position: absolute; inset: 0; overflow: clip; }
.track { display: flex; height: 100%; will-change: transform; }
.tile { flex: none; width: max(100vw / 5.5, 170px); /* ~5½ tall photos across a desktop screen */ height: 100%; padding: 0; background: none; cursor: zoom-in; transition: width 0.5s cubic-bezier(0.16, 1, 0.3, 1); }
.tile:hover { width: max(100vw / 3.6, 260px); } /* the hovered photo widens and pushes its neighbours aside */
.tile img { width: 100%; height: 100%; object-fit: cover; transition: filter 0.3s; }
.tile:hover img { filter: brightness(1.12) saturate(1.1); }

.arrow {
  --shade: color-mix(in srgb, var(--outline) 50%, transparent);
  position: absolute;
  top: 0;
  bottom: 0;
  z-index: 3;
  width: 8%;
  color: var(--on-photo);
  font-size: 4rem;
  opacity: 0.6; /* always visible, or touch screens never learn the strip can be moved */
  transition: opacity 0.3s;
}
.arrow:hover, .arrow:focus-visible { opacity: 1; }
.prev { left: 0; background: linear-gradient(90deg, var(--shade), transparent); }
.next { right: 0; background: linear-gradient(-90deg, var(--shade), transparent); }
</style>

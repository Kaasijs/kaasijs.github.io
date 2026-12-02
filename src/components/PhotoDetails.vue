<script setup>
import { computed, ref, watchPostEffect } from 'vue'

const props = defineProps({ photo: { type: Object, default: null }, list: { type: Array, default: () => [] } }) // list: the photos to flip through
const emit = defineEmits(['close', 'show'])

// previous / next photo in the list, wrapping round; also on the arrow keys
const step = (dir) => {
  const i = props.list.findIndex((p) => p.id === props.photo?.id)
  if (i >= 0 && props.list.length > 1) emit('show', props.list[(i + dir + props.list.length) % props.list.length])
}
const onKey = (e) => {
  if (e.key === 'ArrowLeft') step(-1)
  else if (e.key === 'ArrowRight') step(1)
}

// A native modal <dialog> traps focus, closes on Escape and makes the page behind it inert.
const dialog = ref(null)
watchPostEffect(() => (props.photo ? dialog.value.showModal() : dialog.value.close()))

const rows = computed(() => {
  const p = props.photo
  return [
    ['People', p.people.join(', ')],
    ['Location', p.location],
    ['Event', p.event],
    ['Date', p.date],
    ['Photographer', p.photographer],
    ['Copyright', p.copyright],
    ['Camera', p.camera],
    ['Lens', p.lens],
    ['Settings', p.settings],
  ].filter(([, v]) => v)
})
</script>

<template>
  <dialog ref="dialog" :aria-label="photo?.title" @close="emit('close')" @click.self="dialog.close()" @keydown="onKey">
    <figure v-if="photo" class="sheet">
      <img :src="photo.large" :srcset="`${photo.medium} 1200w, ${photo.large} 2400w`" sizes="(max-width: 900px) 100vw, 70vw" :alt="photo.description || photo.title" />
      <figcaption>
        <h2>
          {{ photo.title }}
          <span v-if="photo.favorite" class="vis favorite">★ favorite</span>
          <span v-if="photo.private" class="vis private">private</span>
          <span v-else-if="photo.unlisted" class="vis unlisted">unlisted</span>
        </h2>
        <p v-if="photo.description" class="about">{{ photo.description }}</p>
        <dl>
          <template v-for="[label, value] in rows" :key="label">
            <dt>{{ label }}</dt>
            <dd>{{ value }}</dd>
          </template>
        </dl>
      </figcaption>
      <button class="chip close" type="button" aria-label="Close" @click="dialog.close()">×</button>
      <template v-if="list.length > 1">
        <button class="chip flip prev" type="button" aria-label="Previous photo" @click="step(-1)">‹</button>
        <button class="chip flip next" type="button" aria-label="Next photo" @click="step(1)">›</button>
      </template>
    </figure>
  </dialog>
</template>

<style scoped>
dialog { max-width: none; max-height: none; padding: 0; border: 0; overflow: visible; background: none; color: inherit; }
dialog[open] { animation: pop 0.4s var(--ease); }
dialog::backdrop { background: var(--scrim); backdrop-filter: blur(8px); }

.sheet { position: relative; display: flex; max-width: min(1100px, 100vw - 48px); max-height: 90vh; margin: 0; overflow: hidden; border-radius: var(--radius); background: var(--surface); box-shadow: var(--shadow); }
.sheet img { max-width: 60vw; max-height: 90vh; object-fit: contain; background: var(--outline); }
figcaption { width: 340px; padding: 36px 32px; overflow-y: auto; }
h2 { margin-bottom: 20px; font-size: 2.2rem; }
h2 .vis { margin-left: 6px; vertical-align: middle; }
.about { margin: -8px 0 20px; white-space: pre-line; } /* a description may run over several lines */
dl { margin: 0; }
dt { color: var(--ink-soft); font-size: 1rem; }
dd { margin: 0 0 16px; }

.close { position: absolute; top: 12px; right: 12px; justify-content: center; width: 44px; height: 44px; padding: 0; font-size: 1.8rem; line-height: 1; background: var(--danger); color: #fff; }
.close:hover { transform: none; } /* the shared chip lift is left out here */

/* previous / next sit over the photo's own edges, vertically centred on it */
.flip { position: absolute; top: calc(50% - 22px); justify-content: center; width: 44px; height: 44px; padding: 0; font-size: 2rem; line-height: 1; background: none; color: var(--on-photo); text-shadow: var(--text-shadow); opacity: 0.4; transition: opacity 0.2s, transform 0.3s var(--ease); }
.flip:hover, .flip:focus-visible { background: none; opacity: 1; }
.prev { left: 12px; }
.next { right: calc(340px + 12px); }

@keyframes pop { from { opacity: 0; transform: scale(0.9); } }

@media (max-width: 760px) {
  .sheet { flex-direction: column; max-height: 92vh; overflow-y: auto; }
  .sheet img { max-width: 100%; max-height: 55vh; }
  figcaption { width: auto; padding: 24px; }
  .flip { top: calc(27vh - 22px); }
  .next { right: 12px; }
}
</style>

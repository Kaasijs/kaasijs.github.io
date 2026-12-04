<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watchPostEffect } from 'vue'
import { downloadUrl } from '../api.js'
import { cards } from '../photoStore.js'
import ProfilePic from './ProfilePic.vue'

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
watchPostEffect(() => {
  if (props.photo) { follow(); dialog.value.showModal() } else dialog.value.close()
})

// The picture gets the biggest box of its own shape that fits the screen, so any photo on any screen fills the space it can without
// being cut. The details go beside it on a landscape screen, and under it on a portrait one or for a very wide photo.
const ratio = computed(() => (props.photo?.w && props.photo?.h ? props.photo.w / props.photo.h : 1.5))
const portrait = ref(false) // a screen that is taller than it is wide (also asked each time a photo opens, so a resized window is never missed)
const follow = () => { portrait.value = innerWidth <= innerHeight }
onMounted(() => { follow(); addEventListener('resize', follow) })
onBeforeUnmount(() => removeEventListener('resize', follow))
const stacked = computed(() => portrait.value || ratio.value > 1.8)

const hasCard = (name) => cards.value.includes(name.toLowerCase())

const rows = computed(() => {
  const p = props.photo
  return [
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
  <dialog ref="dialog" aria-label="Photo" @close="emit('close')" @click.self="dialog.close()" @keydown="onKey">
    <figure v-if="photo" class="sheet" :class="{ stacked }" :style="{ '--ratio': ratio }">
      <div class="stage">
        <img :src="photo.large" :srcset="`${photo.medium} 1200w, ${photo.large} 2400w`" sizes="(max-width: 900px) 100vw, 70vw" :alt="photo.description || ''" />
        <template v-if="list.length > 1">
          <button class="chip flip prev" type="button" aria-label="Previous photo" @click="step(-1)">‹</button>
          <button class="chip flip next" type="button" aria-label="Next photo" @click="step(1)">›</button>
        </template>
      </div>
      <figcaption>
        <div class="info">
          <a class="chip download" :href="downloadUrl(photo.id)" download>download</a>
          <p v-if="photo.favorite || photo.private || photo.unlisted" class="marks">
            <span v-if="photo.favorite" class="vis favorite">★ favorite</span>
            <span v-if="photo.private" class="vis private">private</span>
            <span v-else-if="photo.unlisted" class="vis unlisted">unlisted</span>
          </p>
          <p v-if="photo.description" class="about">{{ photo.description }}</p>
          <ul v-if="photo.people.length" class="people" aria-label="People in this photo">
            <li v-for="name in photo.people" :key="name">
              <component :is="hasCard(name) ? 'RouterLink' : 'span'" class="person" :class="{ link: hasCard(name) }" v-bind="hasCard(name) ? { to: `/card/${encodeURIComponent(name.toLowerCase())}` } : {}">
                <ProfilePic :name="name" class="face" />
                {{ name }}
              </component>
            </li>
          </ul>
          <dl>
            <template v-for="[label, value] in rows" :key="label">
              <dt>{{ label }}</dt>
              <dd>{{ value }}</dd>
            </template>
          </dl>
        </div>
      </figcaption>
      <button class="chip close" type="button" aria-label="Close" @click="dialog.close()">×</button>
    </figure>
  </dialog>
</template>

<style scoped>
/* the dialog is the whole screen (a 12 px margin all round); the sheet in it takes the size of its content */
dialog { width: 100%; height: 100%; max-width: none; max-height: none; margin: 0; padding: 12px; border: 0; overflow: visible; background: none; color: inherit; }
dialog[open] { display: grid; place-items: center; animation: pop 0.4s var(--ease); }
dialog::backdrop { background: var(--scrim); backdrop-filter: blur(8px); }

.sheet {
  --panel: clamp(220px, 28vw, 360px); /* the details, beside the picture */
  --maxw: calc(100vw - 24px - var(--panel));
  --maxh: calc(100dvh - 24px);
  --size: min(var(--maxw), calc(var(--maxh) * var(--ratio))); /* the picture's width: the biggest that fits */
  position: relative;
  display: flex;
  max-width: 100%;
  margin: 0;
  overflow: hidden;
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: var(--shadow);
}
.stage { position: relative; flex: none; width: var(--size); aspect-ratio: var(--ratio); background: var(--outline); }
.stage img { display: block; width: 100%; height: 100%; object-fit: cover; }

/* beside the picture the details are as tall as the picture and scroll inside it; under it they are as tall as they need, up to a share of the screen */
figcaption { position: relative; flex: none; width: var(--panel); }
.info { position: absolute; inset: 0; padding: 20px 24px; overflow-y: auto; }

.sheet.stacked { --maxw: calc(100vw - 24px); --maxh: calc(100dvh - 24px - var(--info)); --info: 34dvh; flex-direction: column; width: max(var(--size), min(calc(100vw - 24px), 420px)); }
.stacked .stage { align-self: center; }
.stacked figcaption { width: auto; }
.stacked .info { position: static; max-height: var(--info); padding: 14px 20px 18px; }

.download { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); margin-bottom: 12px; }
.marks { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 14px; }
.people { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 16px; padding: 0; list-style: none; }
.person { display: inline-flex; align-items: center; gap: 8px; padding: 4px 14px 4px 4px; border-radius: var(--radius-pill); background: var(--pink-soft); }
.person.link { cursor: pointer; transition: transform 0.3s var(--ease); }
.person.link:hover { transform: translateY(-2px); }
.face { --size: 32px; font-size: 1.3rem; }
.about { margin: -4px 0 16px; white-space: pre-line; } /* a description may run over several lines */
dl { margin: 0; }
dt { color: var(--ink-soft); font-size: 1rem; }
dd { margin: 0 0 14px; overflow-wrap: anywhere; }

.close { position: absolute; top: 10px; right: 10px; z-index: 2; justify-content: center; width: 44px; height: 44px; padding: 0; font-size: 1.8rem; line-height: 1; background: var(--danger); color: #fff; }
.close:hover { transform: none; } /* the shared chip lift is left out here */

/* previous / next sit on the picture's own edges, vertically centred on it */
.flip { position: absolute; top: calc(50% - 22px); justify-content: center; width: 44px; height: 44px; padding: 0; font-size: 2rem; line-height: 1; background: none; color: var(--on-photo); text-shadow: var(--text-shadow); opacity: 0.5; transition: opacity 0.2s, transform 0.3s var(--ease); }
.flip:hover, .flip:focus-visible { background: none; opacity: 1; }
.prev { left: 6px; }
.next { right: 6px; }

@keyframes pop { from { opacity: 0; transform: scale(0.9); } }
</style>

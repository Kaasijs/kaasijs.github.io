<script setup>
import { reactive, ref, watch } from 'vue'
import { PLATFORMS } from '../../../shared/platforms.js'
import * as api from '../../api.js'

// Edits one person's card: tagline, biography and links (the same editor for your own card and, for an admin, anyone's). Only an admin
// adds or removes the 3D avatar. The server checks all of it again.
const props = defineProps({ card: { type: Object, required: true }, admin: Boolean })
const emit = defineEmits(['saved'])

const MAX = { tagline: 80, bio: 600, links: 12, label: 40 }
const WHY = {
  bad_tagline: 'the tagline is too long, or has more than one line',
  bad_bio: 'the biography is too long',
  bad_links: 'there are too many links',
  bad_background: 'the background has to be a colour like #ffd6e8',
  bad_link: 'a link needs a platform and a full http(s) address',
  read_only: 'the server is in read-only mode (WRITE_TO_BOX is off)',
  registry_damaged: 'the people file on the box is damaged and needs a look',
  not_glb: 'that is not a GLB file',
  too_big: 'that file is too big (10 MB at most)',
  busy: 'the server is busy: try again in a moment',
  offline: 'the photo server cannot be reached',
  sign_in: 'you are signed out: sign in again',
  forbidden: 'you cannot change this card',
  forbidden_origin: 'this page is not allowed to change cards',
}
const why = (err) => WHY[err.code] ?? `could not save (${err.code})`

const form = reactive({ tagline: '', bio: '', links: [], background: '' })
const note = ref('')
const busy = ref(false)
watch(() => props.card, (card) => {
  Object.assign(form, { tagline: card.tagline, bio: card.bio, background: card.background, links: card.links.map((link) => ({ platform: link.platform, label: link.label ?? '', url: link.url })) })
}, { immediate: true })

const addLink = () => form.links.push({ platform: PLATFORMS[0], label: '', url: '' })

async function run(job, done) {
  busy.value = true
  note.value = ''
  try {
    emit('saved', (await job()).card)
    note.value = done
  } catch (err) {
    note.value = why(err)
  }
  busy.value = false
}
const save = () => run(() => api.admin.saveCard(props.card.name, { tagline: form.tagline, bio: form.bio, background: form.background, links: form.links.filter((link) => link.url.trim()) }), 'saved')
const upload = (event) => {
  const [file] = event.target.files
  event.target.value = ''
  if (file) run(() => api.admin.uploadAvatar(props.card.name, file), 'avatar added')
}
const removeAvatar = () => run(() => api.admin.removeAvatar(props.card.name), 'avatar removed')
</script>

<template>
  <form class="card editor" @submit.prevent="save">
    <fieldset :disabled="busy">
      <label class="field">
        <span>Tagline <small>{{ form.tagline.length }}/{{ MAX.tagline }}</small></span>
        <input v-model="form.tagline" type="text" :maxlength="MAX.tagline" placeholder="a few words about you" />
      </label>
      <label class="field">
        <span>Biography <small>{{ form.bio.length }}/{{ MAX.bio }}</small></span>
        <textarea v-model="form.bio" rows="6" :maxlength="MAX.bio" />
      </label>

      <div class="field">
        <span>Links <small>{{ form.links.length }}/{{ MAX.links }}</small></span>
        <div v-for="(link, i) in form.links" :key="i" class="link">
          <select v-model="link.platform" :aria-label="`Platform of link ${i + 1}`">
            <option v-for="platform in PLATFORMS" :key="platform" :value="platform">{{ platform }}</option>
          </select>
          <input v-model="link.label" type="text" :maxlength="MAX.label" placeholder="shown text (optional)" :aria-label="`Text of link ${i + 1}`" />
          <input v-model="link.url" type="url" maxlength="300" placeholder="https://…" :aria-label="`Address of link ${i + 1}`" />
          <button class="chip" type="button" :aria-label="`Remove link ${i + 1}`" @click="form.links.splice(i, 1)">×</button>
        </div>
        <button class="chip add" type="button" :disabled="form.links.length >= MAX.links" @click="addLink">add a link</button>
      </div>

      <div class="field">
        <span>Background</span>
        <div class="color">
          <input type="color" :value="form.background || '#ffffff'" aria-label="Background colour" @input="form.background = $event.target.value" />
          <button class="chip" type="button" :disabled="!form.background" @click="form.background = ''">no colour</button>
        </div>
      </div>

      <div class="actions">
        <button class="chip on" type="submit">save</button>
        <RouterLink class="chip" :to="`/card/${encodeURIComponent(card.name)}`">view card</RouterLink>
        <span class="note" aria-live="polite">{{ note }}</span>
      </div>
    </fieldset>

    <fieldset v-if="admin" :disabled="busy" class="avatar">
      <span>3D avatar <small>a self-contained .glb, 10 MB at most</small></span>
      <p class="current">{{ card.avatar ? 'this card has its own avatar' : 'no avatar of its own' }}</p>
      <label class="chip">{{ card.avatar ? 'replace' : 'upload' }}<input type="file" accept=".glb,model/gltf-binary" hidden @change="upload" /></label>
      <button v-if="card.avatar" class="chip" type="button" @click="removeAvatar">remove</button>
    </fieldset>
  </form>
</template>

<style scoped>
.editor { display: grid; gap: 20px; max-width: 760px; padding: 24px 28px; }
.editor:hover { transform: none; }
fieldset { display: grid; gap: 14px; min-width: 0; margin: 0; padding: 0; border: 0; }
.field { display: grid; gap: 4px; color: var(--ink-soft); font-size: 1.15rem; }
.field small { margin-left: 6px; }
.field :is(input, textarea) { color: var(--ink); font-size: 1.4rem; }
.link { display: grid; grid-template-columns: 130px minmax(0, 1fr) minmax(0, 1.4fr) auto; gap: 8px; margin-bottom: 6px; }
.chip { justify-content: center; background: var(--surface); color: var(--ink); box-shadow: var(--shadow); cursor: pointer; }
.chip.on { background: var(--ink); color: var(--bg); }
.add { justify-self: start; }
.color { display: flex; align-items: center; gap: 10px; }
.color input { width: 64px; height: 40px; padding: 2px; cursor: pointer; }
.chip:disabled { opacity: 0.45; transform: none; cursor: not-allowed; }
.actions, .avatar { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.avatar { padding-top: 16px; border-top: 2px solid var(--line); }
.avatar span { flex: 1 1 100%; color: var(--ink-soft); font-size: 1.15rem; }
.current { margin: 0; }
.note { color: var(--ink-soft); }
@media (max-width: 640px) {
  .link { grid-template-columns: 1fr auto; }
  .link select, .link input { grid-column: 1; }
  .link .chip { grid-column: 2; grid-row: 1; }
}
</style>

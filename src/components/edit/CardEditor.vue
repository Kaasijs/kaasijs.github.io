<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { PLATFORMS } from '../../../shared/platforms.js'
import * as api from '../../api.js'
import CardView from '../CardView.vue'

// Edits one person's card: tagline, background picture and the blocks (biography, socials, pricesheet: as many as you like, in any order,
// each with an optional heading). The same editor for your own card and, for an admin, anyone's. Only an admin adds or removes the 3D avatar. The server checks all of it again.
const props = defineProps({ card: { type: Object, required: true }, admin: Boolean })
const emit = defineEmits(['saved'])

const MAX = { tagline: 80, blocks: 2048, heading: 80, bio: 3200, links: 12, label: 40, prices: 24, title: 60, price: 20, projects: 12, about: 300, tag: 30, button: 30 }
const BLOCKS = { heading: 'Heading', text: 'Text', spacer: 'Spacer', bio: 'Biography', socials: 'Socials', pricesheet: 'Pricesheet', projects: 'Projects' }
const SPACERS = { small: 'small', medium: 'medium', large: 'large' }
const WHY = {
  bad_tagline: 'the tagline is too long, or has more than one line',
  bad_bio: 'a biography is too long',
  bad_heading: 'a heading has to be one line of 80 characters at most',
  bad_spacer: 'a spacer is small, medium or large',
  bad_projects: 'a project needs a title and a full http(s) address; 12 projects at most',
  too_many_blocks: 'a card has 2048 blocks at most',
  bad_blocks: 'the server does not know one of these kinds of block: it is probably an older version, restart or update it',
  bad_links: 'there are too many links',
  bad_background: 'that background is not one of your uploaded pictures',
  bad_background_size: 'the background has to be exactly 754 x 754 pixels',
  bad_prices: 'a price needs a title (60 characters) and a price of at most 20 characters; 24 items at most',
  not_image: 'that is not a JPEG, PNG or WebP picture',
  bad_link: 'a link needs a platform and a full http(s) address',
  read_only: 'the server is in read-only mode (WRITE_TO_BOX is off)',
  registry_damaged: 'the people file on the box is damaged and needs a look',
  not_glb: 'that is not a GLB file',
  too_big: 'that file is too big (32 MB at most for an avatar, 5 MB for a picture)',
  busy: 'the server is busy: try again in a moment',
  offline: 'the photo server cannot be reached',
  sign_in: 'you are signed out: sign in again',
  forbidden: 'you cannot change this card',
  forbidden_origin: 'this page is not allowed to change cards',
}
const why = (err) => WHY[err.code] ?? `could not save (${err.code})`

let nextId = 0
const fresh = (type) => ({ id: nextId++, type, size: 'medium', text: '', links: [], items: [] })
const fromCard = (one) => ({
  ...fresh(one.type),
  size: one.size ?? 'medium',
  text: one.text ?? '',
  links: (one.links ?? []).map((link) => ({ platform: link.platform, label: link.label ?? '', url: link.url })),
  items: (one.items ?? []).map((item) => ({ title: '', price: '', image: '', text: '', tag: '', url: '', label: '', platform: '', ...item })),
})

const form = reactive({ tagline: '', background: '', blocks: [] })
const note = ref('')
const busy = ref(false)
watch(() => props.card, (card) => {
  Object.assign(form, { tagline: card.tagline, background: card.background, blocks: (card.blocks ?? []).map(fromCard) })
}, { immediate: true })

// What the preview shows and a save sends: links without an address and items without a title are left out
const blocks = computed(() => form.blocks.map((one) => ({
  type: one.type,
  ...(one.type === 'heading' || one.type === 'text' || one.type === 'bio' ? { text: one.text } : one.type === 'spacer' ? { size: one.size } : one.type === 'socials' ? { links: one.links.filter((link) => link.url.trim()) } : one.type === 'projects' ? { items: one.items.filter((item) => item.title.trim() && item.url.trim()) } : { items: one.items.filter((item) => item.title.trim()) }),
})))
const move = (list, i, by) => list.splice(i + by, 0, list.splice(i, 1)[0]) // one step up (-1) or down (1) in the order
const addLink = (one) => one.links.push({ platform: PLATFORMS[0], label: '', url: '' })
const addItem = (one) => one.items.push({ title: '', price: '', image: '', text: '', tag: '', url: '', label: '', platform: '' })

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
const save = () => run(() => api.admin.saveCard(props.card.name, { tagline: form.tagline, background: form.background, blocks: blocks.value }), 'saved')
const upload = (event) => {
  const [file] = event.target.files
  event.target.value = ''
  if (file) run(() => api.admin.uploadAvatar(props.card.name, file), 'avatar added')
}
// A picture goes up the moment it is chosen; the card only uses it once saved
async function picture(event, kind, use) {
  const [file] = event.target.files
  event.target.value = ''
  if (!file) return
  busy.value = true
  note.value = ''
  try {
    use((await api.admin.uploadImage(props.card.name, file, kind)).image)
    note.value = 'picture added: save to keep it'
  } catch (err) {
    note.value = why(err)
  }
  busy.value = false
}
const removeAvatar = () => run(() => api.admin.removeAvatar(props.card.name), 'avatar removed')
</script>

<template>
  <div class="layout">
    <aside class="preview" aria-label="Preview of the card">
      <CardView :card="{ ...card, tagline: form.tagline, background: form.background, blocks }" preview />
    </aside>

    <form class="card editor" @submit.prevent="save">
      <fieldset :disabled="busy">
        <label class="field">
          <span>Tagline <small>{{ form.tagline.length }}/{{ MAX.tagline }}</small></span>
          <input v-model="form.tagline" type="text" :maxlength="MAX.tagline" placeholder="a few words about you" />
        </label>

        <div v-if="admin" class="field avatar">
          <span>3D avatar <small>a self-contained .glb, 32 MB at most</small></span>
          <p class="current">{{ card.avatar ? 'this card has its own avatar' : 'no avatar of its own' }}</p>
          <div class="row">
            <label class="chip">{{ card.avatar ? 'replace' : 'upload' }}<input type="file" accept=".glb,model/gltf-binary" hidden @change="upload" /></label>
            <button v-if="card.avatar" class="chip" type="button" @click="removeAvatar">remove</button>
          </div>
        </div>

        <div class="field">
          <span>Background <small>a picture of exactly 754 x 754 pixels, behind the whole card</small></span>
          <div class="row">
            <label class="chip">{{ form.background ? 'replace' : 'upload' }}<input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="picture($event, 'background', (file) => (form.background = file))" /></label>
            <button class="chip" type="button" :disabled="!form.background" @click="form.background = ''">no picture</button>
          </div>
        </div>

        <section v-for="(one, i) in form.blocks" :key="one.id" class="block">
          <header>
            <strong>{{ BLOCKS[one.type] }}</strong>
            <button class="chip" type="button" :disabled="i === 0" :aria-label="`Move ${BLOCKS[one.type]} up`" @click="move(form.blocks, i, -1)">↑</button>
            <button class="chip" type="button" :disabled="i === form.blocks.length - 1" :aria-label="`Move ${BLOCKS[one.type]} down`" @click="move(form.blocks, i, 1)">↓</button>
            <button class="chip" type="button" :aria-label="`Remove ${BLOCKS[one.type]}`" @click="form.blocks.splice(i, 1)">×</button>
          </header>

          <input v-if="one.type === 'heading'" v-model="one.text" class="heading" type="text" :maxlength="MAX.heading" placeholder="a big line of text, like Programming or Photos" aria-label="Heading text" />

          <label v-else-if="one.type === 'spacer'" class="field">
            <span>Size</span>
            <select v-model="one.size" aria-label="Size of the spacer">
              <option v-for="(label, size) in SPACERS" :key="size" :value="size">{{ label }}</option>
            </select>
          </label>

          <label v-else-if="one.type === 'text' || one.type === 'bio'" class="field">
            <span>{{ one.type === 'bio' ? 'Text in a box' : 'Text' }} <small>{{ one.text.length }}/{{ MAX.bio }}</small></span>
            <textarea v-model="one.text" rows="6" :maxlength="MAX.bio" />
          </label>

          <div v-else-if="one.type === 'socials'" class="field">
            <span>Links <small>{{ one.links.length }}/{{ MAX.links }}</small></span>
            <div v-for="(link, n) in one.links" :key="n" class="link">
              <select v-model="link.platform" :aria-label="`Platform of link ${n + 1}`">
                <option v-for="platform in PLATFORMS" :key="platform" :value="platform">{{ platform }}</option>
              </select>
              <input v-model="link.label" type="text" :maxlength="MAX.label" placeholder="shown text (optional)" :aria-label="`Text of link ${n + 1}`" />
              <input v-model="link.url" type="url" maxlength="300" placeholder="https://…" :aria-label="`Address of link ${n + 1}`" />
              <button class="chip" type="button" :disabled="n === 0" :aria-label="`Move link ${n + 1} up`" @click="move(one.links, n, -1)">↑</button>
              <button class="chip" type="button" :disabled="n === one.links.length - 1" :aria-label="`Move link ${n + 1} down`" @click="move(one.links, n, 1)">↓</button>
              <button class="chip" type="button" :aria-label="`Remove link ${n + 1}`" @click="one.links.splice(n, 1)">×</button>
            </div>
            <button class="chip add" type="button" :disabled="one.links.length >= MAX.links" @click="addLink(one)">add a link</button>
          </div>

          <div v-else-if="one.type === 'projects'" class="field">
            <span>Projects <small>{{ one.items.length }}/{{ MAX.projects }}</small></span>
            <div v-for="(item, n) in one.items" :key="n" class="project">
              <input v-model="item.title" type="text" :maxlength="MAX.title" placeholder="name, like Devils Resort" :aria-label="`Name of project ${n + 1}`" />
              <input v-model="item.tag" type="text" :maxlength="MAX.tag" placeholder="chip above it, like in development (optional)" :aria-label="`Chip of project ${n + 1}`" />
              <input v-model="item.text" type="text" :maxlength="MAX.about" placeholder="what it is (optional)" :aria-label="`Description of project ${n + 1}`" />
              <input v-model="item.url" type="url" maxlength="300" placeholder="https://… where it lives" :aria-label="`Address of project ${n + 1}`" />
              <input v-model="item.label" type="text" :maxlength="MAX.button" placeholder="button text, like View on Steam" :aria-label="`Button of project ${n + 1}`" />
              <select v-model="item.platform" :aria-label="`Icon of project ${n + 1}`">
                <option value="">no icon</option>
                <option v-for="platform in PLATFORMS" :key="platform" :value="platform">{{ platform }}</option>
              </select>
              <div class="row">
                <button class="chip" type="button" :disabled="n === 0" :aria-label="`Move project ${n + 1} up`" @click="move(one.items, n, -1)">↑</button>
                <button class="chip" type="button" :disabled="n === one.items.length - 1" :aria-label="`Move project ${n + 1} down`" @click="move(one.items, n, 1)">↓</button>
                <button class="chip" type="button" :aria-label="`Remove project ${n + 1}`" @click="one.items.splice(n, 1)">×</button>
              </div>
            </div>
            <button class="chip add" type="button" :disabled="one.items.length >= MAX.projects" @click="addItem(one)">add a project</button>
          </div>

          <div v-else class="field">
            <span>Items <small>{{ one.items.length }}/{{ MAX.prices }}</small></span>
            <div v-for="(item, n) in one.items" :key="n" class="price">
              <label class="chip thumb" :aria-label="`Picture of item ${n + 1}`">
                <img v-if="item.image" :src="api.cardImage(item.image)" alt="" />
                <template v-else>picture</template>
                <input type="file" accept="image/jpeg,image/png,image/webp" hidden @change="picture($event, 'price', (file) => (item.image = file))" />
              </label>
              <input v-model="item.title" type="text" :maxlength="MAX.title" placeholder="title, like fullbody" :aria-label="`Title of item ${n + 1}`" />
              <input v-model="item.price" type="text" :maxlength="MAX.price" placeholder="price" :aria-label="`Price of item ${n + 1}`" />
              <button class="chip" type="button" :disabled="n === 0" :aria-label="`Move item ${n + 1} up`" @click="move(one.items, n, -1)">↑</button>
              <button class="chip" type="button" :disabled="n === one.items.length - 1" :aria-label="`Move item ${n + 1} down`" @click="move(one.items, n, 1)">↓</button>
              <button v-if="item.image" class="chip" type="button" :aria-label="`Remove the picture of item ${n + 1}`" @click="item.image = ''">no picture</button>
              <button class="chip" type="button" :aria-label="`Remove item ${n + 1}`" @click="one.items.splice(n, 1)">×</button>
            </div>
            <button class="chip add" type="button" :disabled="one.items.length >= MAX.prices" @click="addItem(one)">add an item</button>
          </div>
        </section>

        <div class="row">
          <button v-for="(name, type) in BLOCKS" :key="type" class="chip add" type="button" :disabled="form.blocks.length >= MAX.blocks" @click="form.blocks.push(fresh(type))">add {{ name.toLowerCase() }}</button>
        </div>

        <div class="actions">
          <button class="chip on" type="submit">save</button>
          <RouterLink class="chip" :to="`/card/${encodeURIComponent(card.name)}`">view card</RouterLink>
          <span class="note" aria-live="polite">{{ note }}</span>
        </div>
      </fieldset>
    </form>
  </div>
</template>

<style scoped>
.layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; align-items: start; }
.preview { min-width: 0; }
.editor { display: grid; gap: 20px; padding: 24px 28px; }
.editor:hover { transform: none; }
fieldset { display: grid; gap: 14px; min-width: 0; margin: 0; padding: 0; border: 0; }
.field { display: grid; gap: 4px; color: var(--ink-soft); font-size: 1.15rem; }
.field small { margin-left: 6px; }
.field :is(input, textarea) { color: var(--ink); font-size: 1.4rem; }
.link { display: grid; grid-template-columns: 130px minmax(0, 1fr) minmax(0, 1.4fr) auto auto auto; gap: 8px; margin-bottom: 6px; }
.chip { justify-content: center; background: var(--surface); color: var(--ink); box-shadow: var(--shadow); cursor: pointer; }
.chip.on { background: var(--ink); color: var(--bg); }
.add { justify-self: start; }
.price { display: grid; grid-template-columns: 64px minmax(0, 1.4fr) minmax(0, 1fr) auto auto auto; gap: 8px; margin-bottom: 6px; align-items: center; }
.thumb { width: 64px; height: 64px; padding: 0; overflow: hidden; }
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.project { display: grid; gap: 8px; padding: 12px; border-radius: calc(var(--radius) - 4px); background: var(--pink-soft); }
.block { display: grid; gap: 12px; padding-top: 16px; border-top: 2px solid var(--line); }
.block header { display: flex; align-items: center; gap: 8px; }
.heading { color: var(--ink); font-size: 1.4rem; }
.block strong { flex: 1; color: var(--ink); font-size: 1.6rem; }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.color input { width: 64px; height: 40px; padding: 2px; cursor: pointer; }
.chip:disabled { opacity: 0.45; transform: none; cursor: not-allowed; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.current { margin: 0; }
.note { color: var(--ink-soft); }
@media (max-width: 900px) {
  .layout { grid-template-columns: 1fr; }
  .preview { position: static; }
}
@media (max-width: 640px) {
  .link, .price { display: flex; flex-wrap: wrap; }
  .link select, .link input, .price input { flex: 1 1 100%; }
}
</style>

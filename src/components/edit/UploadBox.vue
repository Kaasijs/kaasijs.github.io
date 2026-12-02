<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue'
import * as api from '../../api.js'

// Adding photos: the button opens a file picker, and photos dropped anywhere on the page work too. They go up one at a time (the server
// takes one JPEG per request) and arrive private, so nobody sees them until an admin has looked. `added` gives the new photos to the page
// once the last one is done, so it can pick them for editing.
const emit = defineEmits(['added'])

const MAX = 40 * 1024 * 1024 // what the server takes per photo
const WHY = {
  not_jpeg: 'not a JPEG',
  jpeg_only: 'not a JPEG',
  too_big: 'over 40 MB',
  bad_name: 'the file name cannot be used',
  read_only: 'uploads are switched off on the server (WRITE_TO_BOX)',
  busy: 'the server is busy: try again in a moment',
  offline: 'the photo server cannot be reached',
  sign_in: 'you are signed out: sign in again',
  forbidden_origin: 'this page is not allowed to upload',
  upload_failed: 'the Storage Box did not keep it: rescan to see what is there',
  storage_unreachable: 'the Storage Box cannot be reached',
}
const why = (err) => (err.code === 'duplicate' ? `already in the library as ${err.of}` : WHY[err.code] ?? `something went wrong (${err.code})`)

const input = ref(null)
const files = ref([]) // [{ key, name, state: 'waiting' | 'sending' | 'added' | 'failed', note }]
const dragging = ref(false)
let running = false
let counter = 0
const added = []

async function work() {
  if (running) return
  running = true
  for (const item of files.value) {
    if (item.state !== 'waiting') continue
    item.state = 'sending'
    try {
      const { photo, similar } = await api.admin.upload(item.file)
      added.push(photo)
      item.state = 'added'
      item.note = similar.length ? `added as ${photo.id} (private), looks like ${similar.join(', ')}` : `added as ${photo.id} (private)`
    } catch (err) {
      item.state = 'failed'
      item.note = why(err)
    }
    delete item.file
  }
  running = false
  if (added.length) emit('added', added.splice(0))
}

function add(list) {
  for (const file of list) {
    const item = { key: ++counter, name: file.name, file, state: 'waiting', note: '' }
    if (!/\.jpe?g$/i.test(file.name) && file.type !== 'image/jpeg') Object.assign(item, { state: 'failed', note: WHY.not_jpeg }, { file: undefined })
    else if (file.size > MAX) Object.assign(item, { state: 'failed', note: WHY.too_big }, { file: undefined })
    files.value.push(item)
  }
  work()
}

const pick = (e) => { add([...e.target.files]); e.target.value = '' }
const over = (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dragging.value = true } }
const leave = (e) => { if (!e.relatedTarget) dragging.value = false }
const drop = (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); dragging.value = false; add([...e.dataTransfer.files]) }
onMounted(() => { addEventListener('dragover', over); addEventListener('dragleave', leave); addEventListener('drop', drop) })
onBeforeUnmount(() => { removeEventListener('dragover', over); removeEventListener('dragleave', leave); removeEventListener('drop', drop) })
</script>

<template>
  <button class="chip" type="button" @click="input.click()">upload photos</button>
  <input ref="input" class="hidden" type="file" accept="image/jpeg" multiple aria-label="Choose photos to upload" @change="pick" />

  <div v-if="dragging" class="drop" aria-hidden="true">drop photos to upload them</div>

  <section v-if="files.length" class="card sent" aria-label="Uploads" aria-live="polite">
    <header>
      <b>uploads</b>
      <button class="chip" type="button" @click="files = files.filter((f) => f.state === 'waiting' || f.state === 'sending')">clear</button>
    </header>
    <ul>
      <li v-for="f in files" :key="f.key" :class="f.state">
        <span class="name">{{ f.name }}</span>
        <span class="note">{{ f.state === 'waiting' ? 'waiting…' : f.state === 'sending' ? 'uploading…' : f.note }}</span>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.hidden { display: none; }
.drop { position: fixed; inset: 0; z-index: 50; display: grid; place-items: center; background: var(--scrim); color: var(--on-photo); font-size: 3rem; outline: 6px dashed var(--on-photo); outline-offset: -24px; pointer-events: none; }
.sent { order: 1; flex: 1 1 100%; padding: 14px 18px; } /* the list sits under the buttons of the bar it is in */
.sent:hover { transform: none; }
header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
header .chip { padding: 2px 14px; box-shadow: var(--shadow); background: var(--surface); }
ul { display: grid; gap: 4px; max-height: 220px; margin: 0; padding: 0; overflow: auto; list-style: none; }
li { display: flex; flex-wrap: wrap; gap: 2px 14px; font-size: 1.25rem; }
.name { min-width: 160px; font-weight: 700; overflow-wrap: anywhere; }
.note { color: var(--ink-soft); }
.failed .note { color: var(--danger); }
</style>

<script setup>
import { ref } from 'vue'
import * as api from '../../api.js'
import AdminGate from '../../components/edit/AdminGate.vue'

// The same photo more than once: a file saved twice, or the same picture saved another way (resized, re-exported, edited). The biggest
// file of a group comes first. Moving one to the trash puts its original in /photos/trash on the box and takes it out of the library;
// nothing is deleted.
const groups = ref([])
const pending = ref(0) // photos that have no fingerprint yet, so are only compared by file
const loaded = ref(false)
const problem = ref('')
const asking = ref('') // the photo we ask "move it?" about
const busy = ref(false)

const WHY = { read_only: 'the server is in read-only mode (WRITE_TO_BOX is off)', not_found: 'is not in the library any more', original_missing: 'the original is gone from the box: rescan first', move_failed: 'could not be moved on the Storage Box', busy: 'the server is busy: try again in a moment', offline: 'the photo server cannot be reached', sign_in: 'you are signed out: sign in again' }
const mb = (bytes) => (bytes < 1048576 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`)

async function load() {
  try {
    const answer = await api.admin.duplicates()
    groups.value = answer.groups
    pending.value = answer.pending
    loaded.value = true
  } catch (err) {
    problem.value = WHY[err.code] ?? `could not load (${err.code})`
  }
}

async function trash(photo) {
  busy.value = true
  problem.value = ''
  try {
    const [result] = (await api.admin.trash([photo.id])).results
    if (result.status === 'error') problem.value = `${photo.file} ${WHY[result.error] ?? result.error}`
  } catch (err) {
    problem.value = WHY[err.code] ?? `could not move it (${err.code})`
  }
  asking.value = ''
  busy.value = false
  await load()
}
</script>

<template>
  <AdminGate title="duplicates" @ready="load">
    <p class="help">Photos that are the same file, or the same picture saved another way. Keep the one you want and move the others to the trash: the file goes to /photos/trash on the Storage Box, nothing is deleted.</p>
    <p v-if="pending" class="note">still comparing {{ pending }} {{ pending === 1 ? 'photo' : 'photos' }} by look: check back after the next scan.</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>
    <p v-if="loaded && !groups.length" class="empty">no duplicates found.</p>

    <section v-for="group in groups" :key="group.items[0].id" class="card group">
      <h2>{{ group.kind === 'same' ? 'the same file' : 'look alike' }} <small>{{ group.items.length }} photos</small></h2>
      <ul>
        <li v-for="(photo, i) in group.items" :key="photo.id">
          <img :src="photo.thumb" alt="" loading="lazy" />
          <div class="info">
            <b>{{ photo.title || photo.id }}</b>
            <span>{{ photo.file }}</span>
            <span>{{ mb(photo.size) }} · {{ photo.w }} × {{ photo.h }}{{ photo.taken ? ` · ${photo.taken.slice(0, 10)}` : '' }}</span>
            <span class="marks">
              <b v-if="i === 0" class="vis public">biggest</b>
              <b class="vis" :class="photo.visibility">{{ photo.visibility }}</b>
              <b v-if="photo.favorite" class="vis favorite">★</b>
            </span>
          </div>
          <div class="act">
            <template v-if="asking === photo.id">
              <small>move {{ photo.file }} to /photos/trash on the box?</small>
              <button class="chip danger" type="button" :disabled="busy" @click="trash(photo)">move it</button>
              <button class="chip" type="button" :disabled="busy" @click="asking = ''">cancel</button>
            </template>
            <button v-else class="chip" type="button" @click="asking = photo.id">move to trash</button>
          </div>
        </li>
      </ul>
    </section>
  </AdminGate>
</template>

<style scoped>
.help { max-width: 64ch; margin: 0 0 20px; color: var(--ink-soft); }
.note { color: var(--ink-soft); }
.problem { color: var(--danger); }
.empty { color: var(--ink-soft); font-size: 1.6rem; }
.group { margin-bottom: 20px; padding: 18px 22px; }
.group:hover { transform: none; }
h2 { margin-bottom: 12px; font-size: 2rem; }
h2 small { color: var(--ink-soft); font-size: 1.2rem; font-weight: 400; }
ul { display: grid; gap: 14px; margin: 0; padding: 0; list-style: none; }
li { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 18px; }
li img { width: 110px; height: 110px; border-radius: 12px; object-fit: cover; background: var(--pink-soft); }
.info { display: grid; flex: 1 1 220px; gap: 2px; min-width: 0; font-size: 1.25rem; }
.info b { font-size: 1.5rem; }
.info span { color: var(--ink-soft); overflow-wrap: anywhere; }
.marks { display: flex; gap: 4px; margin-top: 2px; }
.act { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.act small { flex: 1 1 100%; color: var(--ink-soft); }
.chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.chip.danger { background: var(--danger); color: #fff; }
.chip:disabled { opacity: 0.45; transform: none; cursor: not-allowed; }
</style>

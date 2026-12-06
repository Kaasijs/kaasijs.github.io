<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import * as api from '../../api.js'
import { viewer } from '../../photoStore.js'
import AdminGate from '../../components/edit/AdminGate.vue'
import BulkBar from '../../components/edit/BulkBar.vue'
import PhotoPicker from '../../components/edit/PhotoPicker.vue'
import UploadBox from '../../components/edit/UploadBox.vue'
import { useLibrary } from '../../components/edit/useLibrary.js'

// The photo editor: pick photos, change their details. Everything here is enforced by the server too.
const ready = ref(false)
const member = computed(() => !viewer.value?.admin) // a registry person who is not an admin: only their own photos, only their visibility (the server holds to it too)
const people = ref([])
const scan = ref(null)
const { items, known, total, next, loading, error, filters, pending, selected, multi, load, toggle, toggleMulti, selectShown, clear, addPhotos, remove, patch } = useLibrary()

const peopleNames = computed(() => people.value.map((person) => person.name))
const selectedIds = computed(() => [...selected.value])
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
let alive = true
let timer
onBeforeUnmount(() => { alive = false; clearTimeout(timer) })

async function loadPeople() {
  try { people.value = (await api.admin.people()).people } catch { /* the list just stays as it was */ }
}

// ---- scanning the box for new or changed photos ----------------------------------------------------------------------------------
const scanText = computed(() => {
  const s = scan.value
  if (!s) return ''
  if (s.state === 'running') return `scanning ${s.done} of ${s.total}…`
  if (s.state === 'offline') {
    const why = s.problems?.find((p) => p.hint)?.hint // the server says what is wrong when it knows, a key file ssh refuses for example
    return `the last scan could not reach the Storage Box${why ? `: ${why}` : ''}`
  }
  return s.errors + s.skipped ? `last scan: ${s.errors} unreadable, ${s.skipped} skipped` : ''
})
const scanTitle = computed(() => (scan.value?.problems ?? []).map((p) => [p.name ?? p.id, p.hint ?? p.reason ?? p.code].filter(Boolean).join(': ')).join('\n'))
let watching = false
async function followScan() {
  if (watching) return
  watching = true
  try {
    while (alive && scan.value?.state === 'running') {
      await sleep(1500)
      scan.value = await api.admin.scanStatus()
    }
  } catch { /* the next rescan tries again */ } finally {
    watching = false
  }
  if (alive) await Promise.all([load(true), loadPeople()]) // what the scan found
}
async function rescan() {
  try { scan.value = await api.admin.scan() } catch { return }
  followScan()
}

async function forgetMissing() {
  if (!confirm(`Remove ${scan.value.missing} photos from the library? Their files are already gone from the box.`)) return
  try { await api.admin.forgetMissing() } catch { return }
  scan.value = await api.admin.scanStatus().catch(() => scan.value)
  await load(true)
}

async function start() {
  ready.value = true
  if (member.value) return load(true)
  await Promise.all([load(true), loadPeople(), api.admin.scanStatus().then((s) => { scan.value = s }, () => {})])
  followScan()
}

// filters reload the list from the top, a moment after you stop typing
watch(() => [filters.q, filters.visibility, filters.incomplete, filters.duplicates, filters.sort], () => {
  if (!ready.value) return
  clearTimeout(timer)
  timer = setTimeout(() => load(true), 250)
})

// photos moved to the trash leave the grid; in the duplicates view the groups are asked for again, since they have changed
function onTrashed(ids) {
  remove(ids)
  if (filters.duplicates) load(true)
}

function onApplied(results) {
  patch(results)
  if (results.some((r) => r.changes.some((c) => c.field === 'people'))) loadPeople() // there may be new names to suggest
}
</script>

<template>
  <AdminGate members @ready="start">
    <div v-if="!member" class="bar">
      <span class="scan" :title="scanTitle" aria-live="polite">{{ scanText }}</span>
      <UploadBox @added="addPhotos" />
      <button v-if="scan?.missing" class="chip" type="button" :disabled="scan?.state === 'running'" @click="forgetMissing">remove {{ scan.missing }} missing</button>
      <button class="chip" type="button" :disabled="scan?.state === 'running'" @click="rescan">rescan</button>
    </div>

    <div class="workspace">
      <div class="photos">
        <PhotoPicker
          v-model:filters="filters"
          :items="items"
          :selected="selected"
          :total="total"
          :has-more="next !== null"
          :loading="loading"
          :error="error"
          :multi="multi"
          :pending="pending"
          :member="member"
          @toggle="toggle"
          @toggle-multi="toggleMulti"
          @select-shown="selectShown"
          @clear="clear"
          @more="load(false)"
        />
      </div>
      <BulkBar :ids="selectedIds" :records="known" :people="peopleNames" :member="member" @applied="onApplied" @clear="clear" @trashed="onTrashed" />
    </div>
  </AdminGate>
</template>

<style scoped>
/* the edit panel is always beside the grid, so the grid never moves when you pick a photo (below a certain width it sits under the grid) */
.workspace { display: grid; grid-template-columns: minmax(0, 1fr) 440px; gap: 24px; align-items: start; }
@media (max-width: 1000px) {
  .workspace { display: block; }
}

.bar { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 10px; margin-bottom: 24px; }
.bar .chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.scan { color: var(--ink-soft); }
.chip:disabled { opacity: 0.45; transform: none; }
</style>

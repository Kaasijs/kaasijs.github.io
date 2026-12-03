<script setup>
import { computed, onBeforeUnmount, reactive, ref, watch } from 'vue'
import { FIELDS } from '../../../shared/fields.js'
import * as api from '../../api.js'
import FieldInput from './FieldInput.vue'

// Edits the selected photos with one form, whether it is one photo or many. Every field shows the value the photos share, or a dash
// when they differ. Only what you change is sent: a field you edit is set on every selected photo, and a list (people, keywords) gets
// the names you added and loses the names you removed. One photo is saved at once; for several the preview (nothing is touched) follows
// your edits by itself, and one button applies it, in chunks, with a report per photo. With nothing picked it is a hint, so the grid
// beside it never has to move.
const props = defineProps({
  ids: { type: Array, required: true },
  records: { type: Map, required: true },
  people: { type: Array, default: () => [] }, // known names, offered while typing
  member: Boolean, // a person, not an admin: only the visibility of their photos, and no trash
})
const emit = defineEmits(['applied', 'clear', 'trashed'])

const CHUNK = 25 // photos per request: the most the server takes at once
const SHOWN = 50 // preview lines shown
const WHY = {
  stale: 'changed on the box since the last scan: press rescan, then try again',
  original_missing: 'the original is gone from the box',
  photo_unavailable: 'cannot be read, so it cannot be edited',
  not_found: 'is not in the library any more',
  not_applied: 'the file did not take the change',
  write_failed: 'the file could not be written',
  download_failed: 'could not be downloaded from the box',
  download_corrupt: 'the download did not match the original: try again',
  upload_failed: 'could not be uploaded to the box',
  upload_unconfirmed: 'the upload could not be confirmed: rescan to see what is there',
  access_failed: 'the sharing list could not be saved',
  read_only: 'the server is in read-only mode (WRITE_TO_BOX is off)',
  registry_damaged: 'the people file on the box is damaged and needs a look',
  busy: 'the server is busy: try again in a moment',
  offline: 'the photo server cannot be reached',
  sign_in: 'you are signed out: sign in again',
  forbidden: 'only admins can edit',
  forbidden_origin: 'this page is not allowed to change photos',
  invalid_date: 'that date does not exist',
  reserved_keyword: '"private", "unlisted" and "favorite" are switches, not keywords',
  too_long: 'a value is too long',
  too_many: 'there are too many items',
  storage_unreachable: 'the Storage Box cannot be reached',
  original_missing: 'the original is gone from the box: rescan first',
  move_failed: 'could not be moved on the Storage Box',
}
const why = (code) => WHY[code] ?? `something went wrong (${code})`
const byKey = new Map(FIELDS.map((field) => [field.key, field]))
const labelOf = (key) => byKey.get(key)?.label ?? key
const show = (value) => (Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'yes' : 'no') : value) || '—'
const full = (value) => (typeof value === 'string' && value.length === 16 ? `${value}:00` : value) // a time input leaves 00 seconds off
const lower = (word) => word.toLowerCase()
const titleOf = (id) => props.records.get(id)?.title || id

const single = computed(() => props.ids.length === 1)
const record = computed(() => (single.value ? props.records.get(props.ids[0]) : null))

// ---- what the selected photos have now: the shared value, or "mixed" ------------------------------------------------------------
const initial = computed(() => {
  const photos = props.ids.map((id) => props.records.get(id)).filter(Boolean)
  const values = {}, mixed = {}, lists = {}
  for (const field of FIELDS) {
    if (field.type === 'list') {
      const seen = new Map() // lower case name -> { name, photos that have it }
      for (const photo of photos) for (const name of photo[field.key] ?? []) {
        const entry = seen.get(lower(name)) ?? { name, count: 0 }
        entry.count++
        seen.set(lower(name), entry)
      }
      const entries = [...seen.values()]
      lists[field.key] = { all: entries.map((e) => e.name), some: entries.filter((e) => e.count < photos.length).map((e) => e.name) }
    } else {
      const first = photos[0]?.[field.key]
      mixed[field.key] = photos.some((photo) => photo[field.key] !== first)
      values[field.key] = mixed[field.key] ? (field.type === 'bool' || field.type === 'enum' ? null : '') : first
    }
  }
  return { values, mixed, lists }
})

// ---- the form: starts as the photos are, and what you change becomes the changes to send ------------------------------------------
const form = reactive({})
const some = reactive({}) // per list: the names only some photos have, until you click one to give it to all
const edited = reactive(new Set()) // the single-value fields you touched (a mixed one has no value to compare with)
function fill() {
  edited.clear()
  for (const field of FIELDS) {
    const list = initial.value.lists[field.key]
    form[field.key] = list ? [...list.all] : initial.value.values[field.key]
    if (list) some[field.key] = [...list.some]
  }
}
watch(initial, fill, { immediate: true })
const edit = (field, value) => { form[field.key] = value; edited.add(field.key) } // a photo made unlisted or private stops being a favorite: the server does that (the preview shows it)
const mixed = (field) => initial.value.mixed[field.key] && !edited.has(field.key)
// the sharing list only matters for private photos, and only public photos can be favorites
const fields = computed(() => FIELDS.filter((field) => (!props.member || field.key === 'visibility') && (field.key !== 'access' || form.visibility === 'private') && (field.key !== 'favorite' || form.visibility === 'public')))

function listOps(field) {
  const { all, some: onlySome } = initial.value.lists[field.key]
  const now = new Set(form[field.key].map(lower))
  const wasSome = new Set(onlySome.map(lower))
  const stillSome = new Set(some[field.key].map(lower))
  const was = new Set(all.map(lower))
  const added = form[field.key].filter((name) => !was.has(lower(name)) || (wasSome.has(lower(name)) && !stillSome.has(lower(name))))
  const removed = all.filter((name) => !now.has(lower(name)))
  return [
    ...(added.length ? [{ field: field.key, mode: 'add', value: added }] : []),
    ...(removed.length ? [{ field: field.key, mode: 'remove', value: removed }] : []),
  ]
}
const ops = computed(() => fields.value.flatMap((field) => {
  if (field.type === 'list') return listOps(field)
  const value = form[field.key]
  if (!edited.has(field.key) || value === null) return []
  if (!initial.value.mixed[field.key] && (field.type === 'date' ? full(value) === full(initial.value.values[field.key]) : value === initial.value.values[field.key])) return [] // typed back to what it was
  return [{ field: field.key, mode: 'set', value: field.type === 'date' ? full(value) : value }]
}))
const key = computed(() => JSON.stringify([props.ids, ops.value]))

// ---- previewing and applying ------------------------------------------------------------------------------------------------------
const busy = ref(false) // writing
const checking = ref(false) // a preview is on its way (the form stays usable)
const progress = reactive({ done: 0, total: 0 })
const preview = ref(null) // { key, results }: only good while the selection and the changes are still what they were
const report = ref(null) // { ok, unchanged, failed, failures }
const problem = ref('')
const fresh = computed(() => preview.value?.key === key.value)
const tally = (results) => ({ ok: results.filter((r) => r.status === 'ok').length, unchanged: results.filter((r) => r.status === 'unchanged').length, failures: results.filter((r) => r.status === 'error') })

watch(() => props.ids.join('|'), () => { preview.value = null; report.value = null; problem.value = ''; asking.value = false })

let ticket = 0 // a newer preview makes an older answer irrelevant
let timer
async function run(dryRun) {
  const ids = [...props.ids]
  const sent = ops.value
  const sentKey = key.value
  const mine = ++ticket
  const results = []
  if (dryRun) checking.value = true
  else busy.value = true
  problem.value = ''
  if (!dryRun) report.value = null
  Object.assign(progress, { done: 0, total: ids.length })
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK)
      const answer = await api.admin.edit(chunk, sent, dryRun)
      if (dryRun && mine !== ticket) return // the form moved on while this was away
      results.push(...answer.results)
      progress.done += chunk.length
      if (!dryRun) emit('applied', answer.results) // the grid follows chunk by chunk
    }
  } catch (err) {
    if (!dryRun || mine === ticket) problem.value = why(err.code)
  } finally {
    if (dryRun) { if (mine === ticket) checking.value = false } else busy.value = false
  }
  if (dryRun) {
    if (!problem.value && mine === ticket) preview.value = { key: sentKey, results }
  } else {
    preview.value = null
    report.value = tally(results)
  }
}
const previewTally = computed(() => (preview.value ? tally(preview.value.results) : null))

// With several photos picked the preview follows the form: a moment after the last change it asks the server what would happen.
watch(key, () => {
  clearTimeout(timer)
  if (!ops.value.length) { ticket++; checking.value = false; preview.value = null; return }
  if (!single.value && !busy.value) timer = setTimeout(() => run(true), 500)
})
onBeforeUnmount(() => clearTimeout(timer))

// ---- the original files, and the trash ------------------------------------------------------------------------------------------
const DOWNLOADS = 25 // at most this many files at once
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function download() {
  for (const id of props.ids.slice(0, DOWNLOADS)) {
    const link = document.createElement('a')
    link.href = api.downloadUrl(id)
    link.rel = 'noopener'
    link.click() // the server answers with an attachment, so the browser saves it and the page stays
    await sleep(400)
  }
}

const asking = ref(false) // "move them?" is showing
async function trash() {
  const ids = [...props.ids]
  busy.value = true
  problem.value = ''
  try {
    const { results } = await api.admin.trash(ids)
    const moved = results.filter((r) => r.status === 'ok').map((r) => r.id)
    const failed = results.find((r) => r.status === 'error')
    if (failed) problem.value = `${titleOf(failed.id)} ${why(failed.error)}`
    if (moved.length) emit('trashed', moved)
  } catch (err) {
    problem.value = why(err.code)
  }
  asking.value = false
  busy.value = false
}
</script>

<template>
  <section class="bulk card" :class="{ idle: !ids.length }" aria-label="Edit the selected photos">
    <p v-if="!ids.length" class="hint-idle">Pick a photo to edit it. Hold Shift or press multi-select to pick several.</p>

    <template v-else>
      <button class="close-sheet chip" type="button" aria-label="Close" @click="emit('clear')">×</button>

      <fieldset :disabled="busy">
        <p class="file">{{ record ? [record.file, record.camera, record.lens, record.settings].filter(Boolean).join(' · ') : `${ids.length} photos` }}</p>
        <div class="form">
          <component :is="field.type === 'enum' ? 'div' : 'label'" v-for="field in fields" :key="field.key" class="field" :class="{ wide: field.type === 'list' || field.multiline || field.type === 'enum' }">
            <span>{{ field.label }}</span>
            <FieldInput
              :model-value="form[field.key]"
              v-model:partial="some[field.key]"
              :field="field"
              :people="people"
              :mixed="mixed(field)"
              @update:model-value="field.type === 'list' ? (form[field.key] = $event) : edit(field, $event)"
            />
            <small v-if="field.key === 'visibility' && form.visibility === 'private'" class="hint">People mentioned in a photo can always view it, even when it is private.</small>
          </component>
        </div>
        <div class="actions">
          <button v-if="single" class="chip on" type="button" :disabled="!ops.length || busy" @click="run(false)">save{{ ops.length ? ` (${ops.length} ${ops.length === 1 ? 'change' : 'changes'})` : '' }}</button>
          <button v-else class="chip on" type="button" :disabled="!fresh || !previewTally?.ok || busy" @click="run(false)">{{ checking ? 'checking…' : `apply to ${previewTally?.ok ?? 0} ${previewTally?.ok === 1 ? 'photo' : 'photos'}` }}</button>
          <button class="chip" type="button" :disabled="!ops.length || busy" @click="fill">undo</button>
        </div>
      </fieldset>

      <div class="more">
        <button class="chip" type="button" @click="download">download{{ ids.length > 1 ? ` ${Math.min(ids.length, DOWNLOADS)}` : '' }}</button>
        <template v-if="!member && asking">
          <span class="ask">move {{ ids.length === 1 ? 'this photo' : `${ids.length} photos` }} to /photos/trash on the box? Nothing is deleted.</span>
          <button class="chip danger" type="button" :disabled="busy" @click="trash">move</button>
          <button class="chip" type="button" :disabled="busy" @click="asking = false">cancel</button>
        </template>
        <button v-else-if="!member" class="chip" type="button" @click="asking = true">move to trash</button>
      </div>

      <progress v-if="busy && progress.total > CHUNK" :value="progress.done" :max="progress.total" />
      <p v-if="busy" class="note" aria-live="polite">{{ progress.total > CHUNK ? `${progress.done} of ${progress.total}…` : 'working…' }}</p>
      <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

      <div v-if="preview && !busy && !single" class="result" :class="{ stale: !fresh }">
        <p class="summary">
          <b>preview</b>: {{ previewTally.ok }} would change, {{ previewTally.unchanged }} already as asked, {{ previewTally.failures.length }} cannot be edited{{ fresh ? '' : ' (updating…)' }}
        </p>
        <ul>
          <li v-for="r in preview.results.slice(0, SHOWN)" :key="r.id" :class="r.status">
            <b>{{ titleOf(r.id) }}</b>
            <span v-if="r.status === 'error'" class="why">{{ why(r.error) }}</span>
            <span v-else-if="r.status === 'unchanged'" class="muted">nothing to change</span>
            <span v-for="c in r.changes" v-else :key="c.field" class="change"><i>{{ labelOf(c.field) }}</i> {{ show(c.before) }} → {{ show(c.after) }}</span>
          </li>
        </ul>
        <p v-if="preview.results.length > SHOWN" class="muted">and {{ preview.results.length - SHOWN }} more.</p>
      </div>

      <div v-if="report && !busy" class="result" aria-live="polite">
        <p class="summary">
          <b>done</b>: {{ report.ok }} changed, {{ report.unchanged }} already as asked<template v-if="report.failures.length">, {{ report.failures.length }} not changed</template>.
        </p>
        <ul v-if="report.failures.length">
          <li v-for="r in report.failures" :key="r.id" class="error"><b>{{ titleOf(r.id) }}</b> <span class="why">{{ why(r.error) }}</span></li>
        </ul>
        <button class="chip" type="button" @click="report = null">ok</button>
      </div>
    </template>
  </section>
</template>

<style scoped>
/* a side panel next to the grid on a wide screen (always there, so the grid never moves), a sheet along the bottom on a narrow one that
   only shows with a selection; no hover tilt, it holds forms */
.bulk { position: sticky; top: 84px; z-index: 5; max-height: calc(100dvh - 100px); padding: 16px 20px; overflow: auto; }
.bulk:hover { transform: none; }
.hint-idle { margin: 0; color: var(--ink-soft); }
.close-sheet { display: none; }
@media (max-width: 1000px) {
  .bulk { top: auto; bottom: 12px; max-height: 62dvh; margin-top: 24px; }
  .bulk.idle { display: none; }
  .close-sheet { position: absolute; top: 10px; right: 10px; display: inline-flex; justify-content: center; width: 40px; height: 40px; padding: 0; }
}
.actions .chip, .more .chip, .result .chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.more { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin-top: 14px; padding-top: 14px; border-top: 2px solid var(--line); }
.more .chip.danger { background: var(--danger); color: #fff; }
.ask { flex: 1 1 100%; color: var(--ink-soft); font-size: 1.2rem; }
.actions .chip.on { background: var(--ink); color: var(--bg); }
.chip:disabled { opacity: 0.45; transform: none; cursor: not-allowed; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }

.file { margin: 0 0 14px; color: var(--ink-soft); font-size: 1.2rem; overflow-wrap: anywhere; }
.form { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px 20px; }
.field { display: grid; align-content: start; gap: 2px; color: var(--ink-soft); font-size: 1.15rem; }
.field.wide { grid-column: 1 / -1; }
.field > :not(span):not(small) { color: var(--ink); font-size: 1.4rem; }
.hint { margin-top: 4px; font-size: 1.1rem; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }

progress { width: 100%; margin-top: 14px; accent-color: var(--ink); }
.note { margin: 8px 0 0; color: var(--ink-soft); }
.problem, .why { color: var(--danger); }
.muted { color: var(--ink-soft); }
.result { margin-top: 16px; padding-top: 14px; border-top: 2px solid var(--line); }
.result.stale { opacity: 0.6; }
.summary { margin: 0 0 10px; }
ul { display: grid; gap: 6px; margin: 0 0 10px; padding: 0; list-style: none; }
li { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 1.25rem; }
li > b { min-width: 140px; }
.change i { color: var(--ink-soft); font-style: normal; }
.change i::after { content: ':'; }
</style>

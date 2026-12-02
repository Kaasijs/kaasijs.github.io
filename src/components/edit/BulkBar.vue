<script setup>
import { computed, reactive, ref, watch } from 'vue'
import { FIELDS, modesOf } from '../../../shared/fields.js'
import * as api from '../../api.js'
import FieldInput from './FieldInput.vue'

// Edits the selected photos. One photo: a form with its current values, and only what you change is saved. Several photos: rows of
// "field, how, value" that you preview first (nothing is touched) and then apply, in chunks, with a report per photo.
const props = defineProps({
  ids: { type: Array, required: true },
  records: { type: Map, required: true },
  people: { type: Array, default: () => [] }, // known names, offered while typing
})
const emit = defineEmits(['applied', 'clear'])

const CHUNK = 25 // photos per request: the most the server takes at once
const SHOWN = 50 // preview lines shown
const MODES = { set: 'set to', add: 'add', remove: 'remove' }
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
  reserved_keyword: '"private" is the private switch, not a keyword',
  too_long: 'a value is too long',
  too_many: 'there are too many items',
  storage_unreachable: 'the Storage Box cannot be reached',
}
const why = (code) => WHY[code] ?? `something went wrong (${code})`
const byKey = new Map(FIELDS.map((field) => [field.key, field]))
const labelOf = (key) => byKey.get(key)?.label ?? key
const show = (value) => (Array.isArray(value) ? value.join(', ') : typeof value === 'boolean' ? (value ? 'yes' : 'no') : value) || '—'
const full = (value) => (typeof value === 'string' && value.length === 16 ? `${value}:00` : value) // a time input leaves 00 seconds off
const same = (field, a, b) => (field.type === 'list' ? JSON.stringify(a) === JSON.stringify(b) : field.type === 'date' ? full(a) === full(b) : a === b)
const titleOf = (id) => props.records.get(id)?.title || id

const single = computed(() => props.ids.length === 1)
const record = computed(() => (single.value ? props.records.get(props.ids[0]) : null))

// ---- one photo: the form, and what differs from the photo is what gets sent -------------------------------------------------------
const form = reactive({})
const fillForm = () => { if (record.value) for (const field of FIELDS) form[field.key] = Array.isArray(record.value[field.key]) ? [...record.value[field.key]] : record.value[field.key] }
watch(record, fillForm, { immediate: true })
const formOps = computed(() => (record.value
  ? FIELDS.filter((field) => !same(field, form[field.key], record.value[field.key])).map((field) => ({ field: field.key, mode: 'set', value: field.type === 'date' ? full(form[field.key]) : form[field.key] }))
  : []))

// ---- several photos: rows ---------------------------------------------------------------------------------------------------------
let counter = 0
const blank = (field) => (field.type === 'list' ? [] : field.type === 'bool' ? true : '')
const newRow = () => ({ id: ++counter, field: 'people', mode: 'add', value: [] })
const rows = ref([newRow()])
function chooseField(row) {
  const field = byKey.get(row.field)
  row.mode = field.type === 'list' ? 'add' : 'set'
  row.value = blank(field)
}
const rowOps = computed(() => rows.value
  .filter((row) => byKey.get(row.field).type !== 'list' || row.mode === 'set' || row.value.length) // adding or removing nothing is not a change
  .map((row) => ({ field: row.field, mode: row.mode, value: byKey.get(row.field).type === 'date' ? full(row.value) : row.value })))

const ops = computed(() => (single.value ? formOps.value : rowOps.value))
const key = computed(() => JSON.stringify([props.ids, ops.value]))

// ---- previewing and applying ------------------------------------------------------------------------------------------------------
const busy = ref(false)
const progress = reactive({ done: 0, total: 0 })
const preview = ref(null) // { key, results }: only good while the selection and the changes are still what they were
const report = ref(null) // { ok, unchanged, failed, failures }
const problem = ref('')
const fresh = computed(() => preview.value?.key === key.value)
const tally = (results) => ({ ok: results.filter((r) => r.status === 'ok').length, unchanged: results.filter((r) => r.status === 'unchanged').length, failures: results.filter((r) => r.status === 'error') })

watch(() => props.ids.join('|'), () => { preview.value = null; report.value = null; problem.value = '' })

async function run(dryRun) {
  const ids = [...props.ids]
  const sent = ops.value
  const sentKey = key.value
  const results = []
  busy.value = true
  problem.value = ''
  report.value = null
  Object.assign(progress, { done: 0, total: ids.length })
  try {
    for (let i = 0; i < ids.length; i += CHUNK) {
      const chunk = ids.slice(i, i + CHUNK)
      const answer = await api.admin.edit(chunk, sent, dryRun)
      results.push(...answer.results)
      progress.done += chunk.length
      if (!dryRun) emit('applied', answer.results) // the grid follows chunk by chunk
    }
  } catch (err) {
    problem.value = why(err.code)
  } finally {
    busy.value = false
  }
  if (dryRun) {
    if (!problem.value) preview.value = { key: sentKey, results }
  } else {
    preview.value = null
    report.value = tally(results)
  }
}
const previewTally = computed(() => (preview.value ? tally(preview.value.results) : null))
</script>

<template>
  <section class="bulk card" aria-label="Edit the selected photos">
    <header>
      <h2>{{ single ? 'edit this photo' : `edit ${ids.length} photos` }}</h2>
      <button class="chip" type="button" @click="emit('clear')">clear selection</button>
    </header>

    <fieldset :disabled="busy">
      <!-- one photo -->
      <template v-if="single && record">
        <p class="file">{{ [record.file, record.camera, record.lens, record.settings].filter(Boolean).join(' · ') }}</p>
        <div class="form">
          <label v-for="field in FIELDS" :key="field.key" class="field" :class="{ wide: field.type === 'list' || field.multiline }">
            <span>{{ field.label }}</span>
            <FieldInput v-model="form[field.key]" :field="field" :people="people" />
          </label>
        </div>
        <div class="actions">
          <button class="chip on" type="button" :disabled="!formOps.length || busy" @click="run(false)">save{{ formOps.length ? ` (${formOps.length} ${formOps.length === 1 ? 'change' : 'changes'})` : '' }}</button>
          <button class="chip" type="button" :disabled="!formOps.length" @click="fillForm">undo</button>
        </div>
      </template>

      <!-- several photos -->
      <template v-else>
        <div v-for="row in rows" :key="row.id" class="row">
          <select v-model="row.field" aria-label="Field" @change="chooseField(row)">
            <option v-for="field in FIELDS" :key="field.key" :value="field.key">{{ field.label }}</option>
          </select>
          <select v-model="row.mode" aria-label="How" :disabled="modesOf(byKey.get(row.field)).length === 1">
            <option v-for="mode in modesOf(byKey.get(row.field))" :key="mode" :value="mode">{{ MODES[mode] }}</option>
          </select>
          <FieldInput v-model="row.value" :field="byKey.get(row.field)" :people="people" class="value" />
          <button v-if="rows.length > 1" class="chip" type="button" aria-label="Remove this change" @click="rows = rows.filter((r) => r !== row)">×</button>
        </div>
        <div class="actions">
          <button class="chip" type="button" @click="rows.push(newRow())">add another change</button>
          <button class="chip" type="button" :disabled="!ops.length || busy" @click="run(true)">preview changes</button>
          <button class="chip on" type="button" :disabled="!fresh || !previewTally?.ok || busy" @click="run(false)">apply to {{ previewTally?.ok ?? 0 }} {{ previewTally?.ok === 1 ? 'photo' : 'photos' }}</button>
        </div>
      </template>
    </fieldset>

    <progress v-if="busy && progress.total > CHUNK" :value="progress.done" :max="progress.total" />
    <p v-if="busy" class="note" aria-live="polite">{{ progress.total > CHUNK ? `${progress.done} of ${progress.total}…` : 'working…' }}</p>
    <p v-if="problem" class="problem" role="alert">{{ problem }}</p>

    <div v-if="preview && !busy" class="result" :class="{ stale: !fresh }">
      <p class="summary">
        <b>preview</b>: {{ previewTally.ok }} would change, {{ previewTally.unchanged }} already as asked, {{ previewTally.failures.length }} cannot be edited{{ fresh ? '' : ' (out of date: the changes or the selection moved on)' }}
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
  </section>
</template>

<style scoped>
/* a side panel next to the grid on a wide screen, a sheet along the bottom on a narrow one; no hover tilt, it holds forms */
.bulk { position: sticky; top: 16px; z-index: 5; max-height: calc(100vh - 32px); padding: 20px 24px; overflow: auto; }
.bulk:hover { transform: none; }
@media (max-width: 1000px) {
  .bulk { top: auto; bottom: 12px; max-height: 62vh; margin-top: 24px; }
}
header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
h2 { font-size: 2.2rem; }
header .chip, .actions .chip, .result .chip { box-shadow: var(--shadow); background: var(--surface); color: var(--ink); }
.actions .chip.on { background: var(--ink); color: var(--bg); }
.chip:disabled { opacity: 0.45; transform: none; cursor: not-allowed; }
fieldset { min-width: 0; margin: 0; padding: 0; border: 0; }

.file { margin: 0 0 14px; color: var(--ink-soft); font-size: 1.2rem; overflow-wrap: anywhere; }
.form { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 12px 20px; }
.field { display: grid; align-content: start; gap: 2px; color: var(--ink-soft); font-size: 1.15rem; }
.field.wide { grid-column: 1 / -1; }
.field > :not(span) { color: var(--ink); font-size: 1.4rem; }

.row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-bottom: 10px; }
.value { flex: 1 1 280px; min-width: 0; }
.actions { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 16px; }

progress { width: 100%; margin-top: 14px; accent-color: var(--ink); }
.note { margin: 8px 0 0; color: var(--ink-soft); }
.problem, .why { color: #ff6b81; }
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

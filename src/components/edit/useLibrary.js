// The editor's view of the library: the photos loaded so far (a page at a time), the filters in use, and which photos are selected.
// Selecting is one photo at a time (edit that photo) until multi-select is on: while Shift is held, after pressing the multi-select
// button (a phone has no Shift), and always while two or more photos are selected. It ends when the selection is back to one.
import { computed, onBeforeUnmount, onMounted, reactive, ref, shallowReactive, shallowRef, watch } from 'vue'
import * as api from '../../api.js'

const PAGE = 60

export function useLibrary() {
  const items = shallowRef([]) // what the grid shows, in order
  const known = shallowReactive(new Map()) // every photo seen so far, by id: a selected photo stays reachable when a filter hides it
  const total = ref(0)
  const next = ref(null) // where the next page starts, null at the end
  const loading = ref(false)
  const error = ref('')
  const pending = ref(0) // with the duplicates view: photos that have no fingerprint yet, so are only compared by file
  const filters = reactive({ q: '', visibility: '', incomplete: false, duplicates: false, sort: 'newest' })
  const selected = shallowRef(new Set())
  const shift = ref(false) // is Shift held down
  const armed = ref(false) // was multi-select switched on with the button
  const multi = computed(() => shift.value || armed.value || selected.value.size >= 2)
  let anchor = null // the last photo clicked, where a shift-click range starts
  let ticket = 0 // a newer request makes an older answer irrelevant

  // reset: start again from the top with the current filters; otherwise add the next page
  async function load(reset = true) {
    const mine = ++ticket
    loading.value = true
    error.value = ''
    try {
      const page = await api.admin.photos({
        limit: PAGE,
        cursor: reset ? '' : next.value,
        q: filters.q.trim(),
        visibility: filters.visibility,
        incomplete: filters.incomplete ? '1' : '',
        duplicates: filters.duplicates ? '1' : '',
        sort: filters.sort === 'newest' ? '' : filters.sort,
      })
      if (mine !== ticket) return
      for (const item of page.items) known.set(item.id, item)
      items.value = reset ? page.items : [...items.value, ...page.items]
      total.value = page.total
      next.value = page.next
      pending.value = page.pending ?? 0
    } catch (err) {
      if (mine === ticket) error.value = err.code
    } finally {
      if (mine === ticket) loading.value = false
    }
  }

  const pick = (ids) => { selected.value = new Set(ids) }
  function toggle(id, range = false) {
    const ids = items.value.map((photo) => photo.id)
    if (!range && !multi.value) { // one photo at a time: this one, or none when it was the one already chosen
      pick(selected.value.size === 1 && selected.value.has(id) ? [] : [id])
      anchor = id
    } else if (range && ids.includes(anchor) && ids.includes(id)) {
      const [from, to] = [ids.indexOf(anchor), ids.indexOf(id)].sort((a, b) => a - b)
      pick([...selected.value, ...ids.slice(from, to + 1)])
    } else {
      const chosen = new Set(selected.value)
      if (!chosen.delete(id)) chosen.add(id)
      pick(chosen)
      anchor = id
    }
  }
  const selectShown = () => pick([...selected.value, ...items.value.filter((photo) => photo.status === 'ok').map((photo) => photo.id)])
  const clear = () => { pick([]); anchor = null; armed.value = false }

  // Photos that left the library (moved to the trash): gone from the grid and from the selection.
  function remove(ids) {
    const gone = new Set(ids)
    for (const id of gone) known.delete(id)
    const before = items.value.length
    items.value = items.value.filter((photo) => !gone.has(photo.id))
    total.value = Math.max(0, total.value - (before - items.value.length))
    pick([...selected.value].filter((id) => !gone.has(id)))
  }

  // Photos that were just uploaded: shown at the top, and picked, so one edit can make them public and fill in their details.
  function addPhotos(photos) {
    for (const photo of photos) known.set(photo.id, photo)
    const fresh = photos.filter((photo) => !items.value.some((item) => item.id === photo.id))
    items.value = [...fresh, ...items.value]
    total.value += fresh.length
    pick(photos.map((photo) => photo.id))
  }
  const toggleMulti = () => { armed.value = !armed.value }

  watch(() => selected.value.size, (now, was) => { if (was >= 2 && now < 2) armed.value = false }) // back to one photo: back to single editing
  const key = (down) => (e) => { if (e.key === 'Shift') shift.value = down }
  const onDown = key(true)
  const onUp = key(false)
  const onBlur = () => { shift.value = false } // a Shift released in another window is never heard
  onMounted(() => { addEventListener('keydown', onDown); addEventListener('keyup', onUp); addEventListener('blur', onBlur) })
  onBeforeUnmount(() => { removeEventListener('keydown', onDown); removeEventListener('keyup', onUp); removeEventListener('blur', onBlur) })

  // The server said these changes went through: show them without asking for the whole list again.
  function patch(results) {
    const changed = new Map()
    for (const result of results) {
      if (result.status !== 'ok' || !known.has(result.id)) continue
      const photo = { ...known.get(result.id) }
      for (const change of result.changes) photo[change.field] = change.after
      known.set(photo.id, photo)
      changed.set(photo.id, photo)
    }
    if (changed.size) items.value = items.value.map((photo) => changed.get(photo.id) ?? photo)
  }

  return { items, known, total, next, loading, error, pending, filters, selected, multi, load, toggle, toggleMulti, selectShown, clear, addPhotos, remove, patch }
}

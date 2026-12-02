// The editor's view of the library: the photos loaded so far (a page at a time), the filters in use, and which photos are selected.
import { reactive, ref, shallowReactive, shallowRef } from 'vue'
import * as api from '../../api.js'

const PAGE = 60

export function useLibrary() {
  const items = shallowRef([]) // what the grid shows, in order
  const known = shallowReactive(new Map()) // every photo seen so far, by id: a selected photo stays reachable when a filter hides it
  const total = ref(0)
  const next = ref(null) // where the next page starts, null at the end
  const loading = ref(false)
  const error = ref('')
  const filters = reactive({ q: '', person: '', private: '', incomplete: false })
  const selected = shallowRef(new Set())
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
        person: filters.person,
        private: filters.private,
        incomplete: filters.incomplete ? '1' : '',
      })
      if (mine !== ticket) return
      for (const item of page.items) known.set(item.id, item)
      items.value = reset ? page.items : [...items.value, ...page.items]
      total.value = page.total
      next.value = page.next
    } catch (err) {
      if (mine === ticket) error.value = err.code
    } finally {
      if (mine === ticket) loading.value = false
    }
  }

  const pick = (ids) => { selected.value = new Set(ids) }
  function toggle(id, range = false) {
    const ids = items.value.map((photo) => photo.id)
    if (range && ids.includes(anchor) && ids.includes(id)) {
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
  const clear = () => { pick([]); anchor = null }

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

  return { items, known, total, next, loading, error, filters, selected, load, toggle, selectShown, clear, patch }
}

// Finding photos for the editor: filters, and paging that keeps its place even when photos change between pages.
import { HttpError } from '../errors.mjs'
import { normName } from '../policy.mjs'
import { visibilityOf } from './fields.mjs'
import { byNewest } from './store.mjs'

// q: every word must appear somewhere in the photo; person: tagged in it; visibility: public, unlisted or private ('' for any); incomplete: no title, date or people
export function filterPhotos(photos, { q = '', person = '', visibility = '', incomplete = false } = {}) {
  const words = normName(q).split(' ').filter(Boolean)
  const who = person ? normName(person) : ''
  return photos.filter((photo) => {
    if (visibility && visibilityOf(photo) !== visibility) return false
    if (incomplete && photo.title && photo.taken && photo.people.length) return false
    if (who && !photo.people.some((name) => normName(name) === who)) return false
    if (!words.length) return true
    const haystack = normName([photo.id, photo.title, photo.description, photo.photographer, photo.event, photo.city, photo.country, photo.taken.slice(0, 7), photo.private ? 'private' : photo.unlisted ? 'unlisted' : '', photo.favorite ? 'favorite' : '', ...photo.people, ...photo.tags].join(' '))
    return words.every((word) => haystack.includes(word))
  })
}

// The orders the editor can list in. Every one ends on the id, so the order is always the same one.
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' }) // "photo 2" before "photo 10"
const nameOf = (photo) => photo.title || photo.id
const ORDERS = {
  newest: byNewest,
  oldest: (a, b) => (a.taken === '') - (b.taken === '') || a.taken.localeCompare(b.taken) || a.id.localeCompare(b.id), // undated photos last here too
  title: (a, b) => collator.compare(nameOf(a), nameOf(b)) || a.id.localeCompare(b.id),
  'title-desc': (a, b) => collator.compare(nameOf(b), nameOf(a)) || a.id.localeCompare(b.id),
}
export const compareBy = (sort) => ORDERS[sort] ?? ORDERS.newest

const encode = (photo) => Buffer.from(JSON.stringify({ t: photo.taken, i: photo.id, n: photo.title })).toString('base64url')
function decode(cursor) {
  try {
    const { t, i, n = '' } = JSON.parse(Buffer.from(cursor, 'base64url').toString())
    if (typeof t === 'string' && typeof i === 'string' && typeof n === 'string') return { taken: t, id: i, title: n }
  } catch {}
  throw new HttpError(400, 'bad_cursor')
}

// sorted: photos in the order compare gives. The cursor is the last photo of the previous page, so the next page starts right after it.
export function pageOf(sorted, { limit, cursor }, compare = byNewest) {
  let start = 0
  if (cursor) {
    const after = decode(cursor)
    start = sorted.findIndex((photo) => compare(photo, after) > 0)
    if (start < 0) start = sorted.length
  }
  const items = sorted.slice(start, start + limit)
  return { items, next: items.length && start + limit < sorted.length ? encode(items.at(-1)) : null }
}

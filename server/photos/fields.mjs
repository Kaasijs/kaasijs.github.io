// How each field of a photo is read from, and written back to, the metadata inside the file. The list of fields (keys, labels,
// limits) is shared/fields.js; this file is the exiftool side of it. All tag names were checked against exiftool-vendored.
import { FIELDS } from '../../shared/fields.js'
import { HttpError } from '../errors.mjs'
import { lowerName, normName } from '../policy.mjs'

export const FIELD = new Map(FIELDS.map((field) => [field.key, field]))
export const PRIVATE_TAG = 'private' // reserved keywords: they carry the visibility and the favorite mark and are never shown as tags
export const UNLISTED_TAG = 'unlisted'
export const FAVORITE_TAG = 'favorite'
export const RESERVED_TAGS = [PRIVATE_TAG, UNLISTED_TAG, FAVORITE_TAG]
export const visibilityOf = (rec) => (rec.private ? 'private' : rec.unlisted ? 'unlisted' : 'public') // private wins when a file says both

const strings = (value) => [].concat(value ?? []).map(String) // a tag holds one value or many, and numeric keywords arrive as numbers
const first = (value) => strings(value)[0] ?? ''
const pad = (n, width = 2) => String(n).padStart(width, '0')
const lastSegment = (text) => text.split('|').pop()

// ExifDateTime -> 'YYYY-MM-DDTHH:mm:ss' (wall-clock time, no zone), a date without a time -> 'YYYY-MM-DD', anything else -> ''
function takenOf(value) {
  if (!value || typeof value !== 'object' || !('year' in value)) return ''
  const date = `${pad(value.year, 4)}-${pad(value.month)}-${pad(value.day)}`
  return 'hour' in value ? `${date}T${pad(value.hour)}:${pad(value.minute)}:${pad(value.second)}` : date
}

// Keywords live in several places depending on the tool that wrote them (IPTC, XMP-dc:Subject, Windows XPKeywords, Lightroom's
// hierarchical tags). Reading all of them means a "private" written by any tool is seen.
export function keywordsOf(tags) {
  const all = [
    ...strings(tags.Keywords),
    ...strings(tags.Subject),
    ...strings(tags.XPKeywords).flatMap((text) => text.split(';')),
    ...strings(tags.HierarchicalSubject).map(lastSegment),
    ...strings(tags.TagsList).map(lastSegment),
  ].map((word) => word.trim()).filter(Boolean)
  const seen = new Set()
  return all.filter((word) => !seen.has(normName(word)) && seen.add(normName(word)))
}

// exiftool tags -> the stored record. base: { id, file, size, stamp, sha, w, h } (what is known about the file itself).
export function recordFromTags(t, base) {
  const keywords = keywordsOf(t)
  const has = (tag) => keywords.some((word) => normName(word) === tag)
  const isReserved = (word) => RESERVED_TAGS.includes(normName(word))
  return {
    ...base,
    title: first(t.Title) || first(t.ObjectName),
    description: first(t.Description),
    photographer: first(t.Creator) || first(t.Artist),
    copyright: first(t.Copyright),
    event: first(t.Event),
    city: first(t.City),
    country: first(t.Country),
    taken: takenOf(t.DateTimeOriginal),
    people: strings(t.PersonInImage).map(lowerName), // names are lowercase, whatever case the file has until it is next edited
    tags: keywords.filter((word) => !isReserved(word)),
    private: has(PRIVATE_TAG),
    unlisted: !has(PRIVATE_TAG) && has(UNLISTED_TAG),
    favorite: has(FAVORITE_TAG),
    camera: t.Make && t.Model?.startsWith(t.Make) ? t.Model : [t.Make, t.Model].filter(Boolean).join(' '),
    lens: first(t.LensModel),
    settings: [t.FocalLength && String(t.FocalLength).replace('.0 ', ' '), t.FNumber && `f/${t.FNumber}`, t.ExposureTime && `${t.ExposureTime}s`, t.ISO && `ISO ${t.ISO}`].filter(Boolean).join(' · '),
    status: 'ok',
  }
}

// ---- values coming in: cleaned and checked before they get anywhere near a file -------------------------------------------
const CONTROL = /[\u{0}-\u{8}\u{B}\u{C}\u{E}-\u{1F}\u{7F}-\u{9F}\u{FEFF}]/gu

export function cleanText(value, { max, multiline = false }) {
  let text = String(value ?? '').normalize('NFC').replace(CONTROL, '')
  text = multiline
    ? text.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').trim() // newlines stay in a description only
    : text.replace(/\s+/g, ' ').trim()
  if (text.length > max) throw new HttpError(400, 'too_long')
  return text
}

export function cleanList(values, { max, itemMax, lower = false }) {
  const seen = new Set()
  const out = []
  for (const value of [].concat(values ?? [])) {
    const item = lower ? lowerName(cleanText(value, { max: itemMax })) : cleanText(value, { max: itemMax })
    if (item && !seen.has(normName(item))) {
      seen.add(normName(item))
      out.push(item)
    }
  }
  if (out.length > max) throw new HttpError(400, 'too_many')
  return out
}

// 'YYYY-MM-DD' or 'YYYY-MM-DDTHH:mm[:ss]' -> 'YYYY-MM-DDTHH:mm:ss', or null when it is not a real date. A date without a time
// keeps the time the photo already has. (exiftool only warns about a bad date, so it is checked here.)
export function normalizeTaken(text, before = '') {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(String(text).trim())
  if (!m) return null
  const [year, month, day] = m.slice(1, 4).map(Number)
  const timed = m[4] !== undefined
  const [hour, minute, second] = timed ? [Number(m[4]), Number(m[5]), Number(m[6] ?? 0)] : [0, 0, 0]
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second))
  if (year < 1900 || year > 2200 || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day || hour > 23 || minute > 59 || second > 59) return null
  return `${m[1]}-${m[2]}-${m[3]}T${timed ? `${m[4]}:${m[5]}:${pad(second)}` : before.slice(11, 19) || '00:00:00'}`
}

// ---- values going out: the exiftool tags to write when these fields of the record changed ---------------------------------
// next is the record after the change. null deletes a tag. exiftool-vendored decodes entities ("&amp;") in what it writes, so "&"
// is escaped as "&#38;" to be stored exactly as typed.
const esc = (text) => text.replaceAll('&', '&#38;')
const orNull = (text) => (text ? esc(text) : null)

export function tagsFor(next, keys) {
  const tags = {}
  const changed = (...names) => names.some((name) => keys.includes(name))
  if (changed('title')) {
    tags['XMP-dc:Title'] = orNull(next.title)
    if (!next.title) tags['IPTC:ObjectName'] = null // reading falls back to it, so clearing a title must clear it too
  }
  if (changed('description')) tags.Description = orNull(next.description)
  if (changed('photographer')) tags.Creator = next.photographer ? [esc(next.photographer)] : null
  if (changed('copyright')) tags.Copyright = orNull(next.copyright)
  if (changed('event')) tags['XMP-iptcExt:Event'] = orNull(next.event)
  if (changed('city')) tags.City = orNull(next.city)
  if (changed('country')) tags.Country = orNull(next.country)
  if (changed('people')) tags['XMP-iptcExt:PersonInImage'] = next.people.length ? next.people.map(esc) : null
  if (changed('taken')) {
    const [date, time = '00:00:00'] = next.taken.split('T')
    tags.DateTimeOriginal = next.taken ? `${date.replaceAll('-', ':')} ${time}` : null
  }
  if (changed('tags', 'visibility', 'favorite')) { // keywords, the visibility and the favorite mark share one list
    const words = [...next.tags.map(esc), ...(next.private ? [PRIVATE_TAG] : []), ...(next.unlisted ? [UNLISTED_TAG] : []), ...(next.favorite ? [FAVORITE_TAG] : [])]
    tags.Keywords = words.length ? words : null
  }
  return tags
}

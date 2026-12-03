// Who is who: the people registry (a name and, when they have one, a Discord ID) and the per-photo access lists. Both are small
// JSON files on the box (/photos/meta). A signed-in viewer is matched to people by Discord ID.
// A write goes to the box first, with the old copy kept in /photos/meta/history (nothing there is ever deleted), and only when
// that worked does it take effect here. While writes are off the box refuses, so nothing changes.
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { cleanCard } from './cards.mjs'
import { HttpError } from './errors.mjs'
import { isSafe } from './ids.mjs'
import { lowerName, normName } from './policy.mjs'
import { readSynced } from './storage/synced.mjs'

export const PEOPLE_FILE = '/photos/meta/people.json' // [{ name, discord?, card? }]: card is { tagline?, bio?, links?, avatar? } (see cards.mjs)
export const ACCESS_FILE = '/photos/meta/access.json' // { photoId: [name, ...] }
const HISTORY = '/photos/meta/history'
const NONE = new Set()
const byName = (a, b) => a.name.localeCompare(b.name)
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '') // 20261202T101530123Z: to the millisecond, so two saves never share a name

// names without blanks or repeats; the first spelling of a name wins
export function distinctNames(names) {
  const seen = new Set()
  return names.map(lowerName).filter((name) => name && !seen.has(normName(name)) && seen.add(normName(name)))
}

// Both parsers return ok:false for a file that exists but is not what we expect. That is remembered, so a damaged file is never
// overwritten with an empty one later.
export function parsePeople(text) {
  const people = new Map() // normalized name -> { name, discord?, card? }
  if (text === null) return { people, ok: true }
  let data
  try { data = JSON.parse(text) } catch { return { people, ok: false } }
  if (!Array.isArray(data)) return { people, ok: false }
  for (const item of data) {
    const name = typeof item?.name === 'string' ? lowerName(item.name) : ''
    if (!name) continue
    const discord = typeof item.discord === 'string' && /^\d{15,25}$/.test(item.discord) ? item.discord : undefined
    const card = cleanCard(item.card)
    people.set(normName(name), { name, ...(discord ? { discord } : {}), ...(card ? { card } : {}) })
  }
  return { people, ok: true }
}

export function parseAccess(text) {
  const access = new Map() // photo id -> names as written (a Map, because an id like "constructor" is a valid name)
  if (text === null) return { access, ok: true }
  let data
  try { data = JSON.parse(text) } catch { return { access, ok: false } }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { access, ok: false }
  for (const [id, names] of Object.entries(data)) {
    if (!isSafe(id) || !Array.isArray(names)) continue
    const list = distinctNames(names.filter((name) => typeof name === 'string'))
    if (list.length) access.set(id, list)
  }
  return { access, ok: true }
}

export function createRegistry({ storage, dataDir }) {
  let people = new Map()
  let access = new Map()
  let accessKeys = new Map() // photo id -> Set of normalized names: what policy.mjs asks
  let byDiscord = new Map() // Discord ID -> Set of normalized names
  let rev = 0 // bumps whenever the registry changes, so cached answers can tell
  let damaged = false
  let loadedFrom = null // what the files said last time, to tell a real change from a reload
  const text = { people: null, access: null }

  function rebuild() {
    accessKeys = new Map([...access].map(([id, names]) => [id, new Set(names.map(normName))]))
    byDiscord = new Map()
    for (const [key, person] of people) {
      if (person.discord) byDiscord.set(person.discord, (byDiscord.get(person.discord) ?? new Set()).add(key))
    }
    loadedFrom = JSON.stringify([text.people, text.access])
    rev++
  }

  const writable = () => { if (damaged) throw new HttpError(503, 'registry_damaged') }

  async function save(name, remote, data) {
    const body = `${JSON.stringify(data, null, 2)}\n`
    await storage.writeText(remote, body, { backupTo: `${HISTORY}/${name}.${stamp()}.json` }) // the box first; refused while writes are off
    const local = path.join(dataDir, 'meta', `${name}.json`)
    await mkdir(path.dirname(local), { recursive: true })
    await writeFile(local, body)
    return body
  }

  // writes one person into people.json (the box first), then takes effect here
  async function put(key, person) {
    const next = new Map(people).set(key, person)
    text.people = await save('people', PEOPLE_FILE, [...next.values()].sort(byName))
    people = next
    rebuild()
    return person
  }

  return {
    get rev() { return rev },
    get damaged() { return damaged },
    get access() { return accessKeys },
    keysFor: (discordId) => byDiscord.get(discordId) ?? NONE,
    personOf(discordId) { // the registry name of this Discord account (the first, when it has several), or ''
      const [key] = byDiscord.get(discordId) ?? []
      return key ? people.get(key).name : ''
    },
    list: () => [...people.values()],
    accessNamesOf: (id) => access.get(id) ?? [],

    // The box's copy wins; the local copy is the fallback when the box is unreachable or has none yet.
    async load() {
      const [peopleText, accessText] = await Promise.all([
        readSynced(storage, PEOPLE_FILE, path.join(dataDir, 'meta', 'people.json')),
        readSynced(storage, ACCESS_FILE, path.join(dataDir, 'meta', 'access.json')),
      ])
      if (JSON.stringify([peopleText, accessText]) === loadedFrom) return // nothing changed, so nothing cached becomes stale
      text.people = peopleText
      text.access = accessText
      const parsedPeople = parsePeople(peopleText)
      const parsedAccess = parseAccess(accessText)
      people = parsedPeople.people
      access = parsedAccess.access
      damaged = !parsedPeople.ok || !parsedAccess.ok
      rebuild()
    },

    // Adds a person, or sets (or clears) the Discord ID of one we know. The name is the key and keeps the spelling it first had.
    async upsertPerson({ name, discord }) {
      writable()
      const key = normName(name)
      const before = people.get(key)
      return put(key, { name: before?.name ?? lowerName(name), ...(discord ? { discord } : {}), ...(before?.card ? { card: before.card } : {}) }) // the card is not the Discord ID's to change
    },

    // The card of a registry person (cleaned by cleanCard), or undefined. A card save keeps the avatar; setAvatar('') takes it off.
    cardOf: (name) => people.get(normName(name))?.card,
    async setCard(name, card) {
      writable()
      const key = normName(name)
      const person = people.get(key)
      if (!person) throw new HttpError(404, 'not_found')
      const next = { ...card, ...(person.card?.avatar ? { avatar: person.card.avatar } : {}) }
      const { card: _, ...rest } = person
      return put(key, { ...rest, ...(Object.keys(next).length ? { card: next } : {}) })
    },
    async setAvatar(name, file) {
      writable()
      const key = normName(name)
      const person = people.get(key)
      if (!person) throw new HttpError(404, 'not_found')
      const { avatar: _, ...card } = person.card ?? {}
      const { card: __, ...rest } = person
      const next = { ...card, ...(file ? { avatar: file } : {}) }
      return put(key, { ...rest, ...(Object.keys(next).length ? { card: next } : {}) })
    },
    usesAvatar: (file) => [...people.values()].some((person) => person.card?.avatar === file),

    // entries: [{ id, names }]. An empty list removes the photo's entry. One write for all of them.
    async setAccessMany(entries) {
      writable()
      const next = new Map(access)
      for (const { id, names } of entries) {
        const list = distinctNames(names)
        if (list.length) next.set(id, list)
        else next.delete(id)
      }
      const sorted = Object.fromEntries([...next].sort(([a], [b]) => a.localeCompare(b)))
      text.access = await save('access', ACCESS_FILE, sorted)
      access = next
      rebuild()
    },
  }
}

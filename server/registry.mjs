// Who is who: one folder per person on the box (/website/people/<folder>/person.json) and the per-photo access lists
// (/website/photos/access.json). A signed-in viewer is matched to a person by Discord ID.
// A write goes to the box first, with the old copy kept in /website/history (nothing there is ever deleted), and only when that worked
// does it take effect here. While writes are off the box refuses, so nothing changes.
// A person file that cannot be read only hides that one person (see `problems`); everyone else carries on.
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { cleanCard } from './cards.mjs'
import { HttpError } from './errors.mjs'
import { isSafe } from './ids.mjs'
import { folderFor, HISTORY, PEOPLE, PHOTO_ACCESS, personFile } from './layout.mjs'
import { lowerName, normName } from './policy.mjs'
import { readSynced } from './storage/synced.mjs'

const NONE = new Set()
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '') // 20261202T101530123Z: to the millisecond, so two saves never share a name

// names without blanks or repeats; the first spelling of a name wins
export function distinctNames(names) {
  const seen = new Set()
  return names.map(lowerName).filter((name) => name && !seen.has(normName(name)) && seen.add(normName(name)))
}

// The text of a person.json -> { person: { name, discord?, card? } } or { error: 'what is wrong with it' }
export function parsePerson(text) {
  let data
  try { data = JSON.parse(text) } catch (err) { return { error: `is not valid JSON (${err.message})` } }
  const name = typeof data?.name === 'string' ? lowerName(data.name) : ''
  if (!name) return { error: 'has no name' }
  const discord = typeof data.discord === 'string' && /^\d{15,25}$/.test(data.discord.trim()) ? data.discord.trim() : undefined
  const card = cleanCard(data.card)
  return { person: { name, ...(discord ? { discord } : {}), ...(card ? { card } : {}) } }
}

// Returns ok:false for a file that exists but is not what we expect. That is remembered, so a damaged file is never overwritten
// with an empty one later.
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

const signature = (texts, accessText) => JSON.stringify([[...texts].sort(([a], [b]) => a.localeCompare(b)), accessText])

export function createRegistry({ storage, dataDir }) {
  const peopleCache = path.join(dataDir, 'people') // our copy of every person.json, for when the box cannot be reached
  const accessCache = path.join(dataDir, 'meta', 'access.json')

  const folders = new Map() // folder -> { text, person } or { text, error }: what each person folder held when we last looked
  let people = new Map() // normalized name -> person
  let folderByKey = new Map() // normalized name -> folder
  let problems = [] // [{ folder, message }]
  let access = new Map()
  let accessKeys = new Map() // photo id -> Set of normalized names: what policy.mjs asks
  let byDiscord = new Map() // Discord ID -> Set of normalized names
  let rev = 0 // bumps whenever the registry changes, so cached answers can tell
  let accessDamaged = false
  let accessText = null
  let loadedFrom = null // what the files said last time, to tell a real change from a reload

  function rebuild() {
    people = new Map()
    folderByKey = new Map()
    problems = []
    for (const [folder, entry] of [...folders].sort(([a], [b]) => a.localeCompare(b))) {
      if (entry.error) { problems.push({ folder, message: entry.error }); continue }
      const key = normName(entry.person.name)
      if (people.has(key)) { problems.push({ folder, message: `has the same name as the person in ${folderByKey.get(key)}` }); continue }
      people.set(key, entry.person)
      folderByKey.set(key, folder)
    }
    loadedFrom = signature([...folders].map(([folder, entry]) => [folder, entry.text]), accessText)
    accessKeys = new Map([...access].map(([id, names]) => [id, new Set(names.map(normName))]))
    byDiscord = new Map()
    for (const [key, person] of people) {
      if (person.discord) byDiscord.set(person.discord, (byDiscord.get(person.discord) ?? new Set()).add(key))
    }
    rev++
  }

  const cacheFile = (folder) => path.join(peopleCache, folder, 'person.json')

  async function writeCache(file, body) {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, body)
  }

  // folder -> text of its person.json, from the box (and remembered locally), or from our local copy when the box cannot be reached
  async function readPeople() {
    try {
      const names = (await storage.dirs(PEOPLE)) ?? []
      const read = await Promise.all(names.map(async (folder) => [folder, await storage.readText(personFile(folder))]))
      const found = new Map(read.filter(([, text]) => text !== null))
      for (const [folder, text] of found) await writeCache(cacheFile(folder), text)
      return found
    } catch {
      const found = new Map()
      for (const folder of await readdir(peopleCache).catch(() => [])) {
        const text = await readFile(cacheFile(folder), 'utf8').catch(() => null)
        if (text !== null) found.set(folder, text)
      }
      return found
    }
  }

  const entryOf = (text) => ({ text, ...parsePerson(text) })

  async function saveFile(remote, local, data, backupTo, previous) {
    const body = `${JSON.stringify(data, null, 2)}\n`
    await storage.writeText(remote, body, { backupTo, previous }) // the box first; refused while writes are off
    await writeCache(local, body)
    return body
  }

  // Before a write: the person's file as it is on the box right now, so edits made by hand there are never overwritten by an older copy.
  // Returns the folder the person lives in ('' for someone new) and the text their file has on the box right now (null when there is none):
  // that text is also the old copy that goes to the history, so the box is not asked for it a second time.
  async function fresh(name) {
    const key = normName(name)
    const folder = folderByKey.get(key)
    const found = (at) => ({ folder: at, text: at ? folders.get(at)?.text ?? null : null })
    if (folder) {
      const text = await storage.readText(personFile(folder))
      if (text !== folders.get(folder)?.text) {
        if (text === null) folders.delete(folder)
        else folders.set(folder, entryOf(text))
        rebuild()
        if (folders.get(folder)?.error) throw new HttpError(409, 'person_file_damaged')
        return found(folderByKey.get(key) ?? '')
      }
      return found(folder)
    }
    const base = folderFor(name, NONE)
    if (folders.get(base)?.error) throw new HttpError(409, 'person_file_damaged') // that folder is theirs, and its file needs fixing first
    const onBox = (await storage.dirs(PEOPLE)) ?? []
    if (onBox.some((other) => !folders.has(other))) await api.load() // a folder someone added by hand
    return found(folderByKey.get(key) ?? '')
  }

  // Changes one person: make(before) returns the new person. Written to that person's own file only.
  async function change(name, make) {
    const { folder: known, text: previous } = await fresh(name)
    const person = make(people.get(normName(name)))
    const folder = known || folderFor(person.name, new Set(folders.keys()))
    const text = await saveFile(personFile(folder), cacheFile(folder), person, `${HISTORY}/people/${folder}.${stamp()}.json`, known ? previous : null)
    folders.set(folder, { text, person })
    rebuild()
    return person
  }

  const withoutCard = ({ card: _, ...rest }) => rest

  const api = {
    get rev() { return rev },
    get problems() { return problems }, // person files that could not be read: [{ folder, message }]
    get access() { return accessKeys },
    keysFor: (discordId) => byDiscord.get(discordId) ?? NONE,
    personOf(discordId) { // the registry name of this Discord account (the first, when it has several), or ''
      const [key] = byDiscord.get(discordId) ?? []
      return key ? people.get(key).name : ''
    },
    list: () => [...people.values()],
    accessNamesOf: (id) => access.get(id) ?? [],

    // The folder of a registered person, or the one a new person would get
    plannedFolder: (name) => folderByKey.get(normName(name)) ?? folderFor(lowerName(name), new Set(folders.keys())),
    // The folder of the person whose card uses this avatar file, or ''
    avatarFolder: (file) => [...folderByKey].find(([key]) => people.get(key).card?.avatar === file)?.[1] ?? '',

    // The box's copy wins; the local copy is the fallback when the box is unreachable.
    async load() {
      const [found, accessRead] = await Promise.all([readPeople(), readSynced(storage, PHOTO_ACCESS, accessCache)])
      if (signature(found, accessRead) === loadedFrom) return // nothing changed, so nothing cached becomes stale
      folders.clear()
      for (const [folder, text] of found) folders.set(folder, entryOf(text))
      const parsedAccess = parseAccess(accessRead)
      access = parsedAccess.access
      accessDamaged = !parsedAccess.ok
      accessText = accessRead
      rebuild()
    },

    // Adds a person, or sets (or clears) the Discord ID of one we know. The name is the key and keeps the spelling it first had.
    upsertPerson: ({ name, discord }) =>
      change(name, (before) => ({ name: before?.name ?? lowerName(name), ...(discord ? { discord } : {}), ...(before?.card ? { card: before.card } : {}) })), // the card is not the Discord ID's to change

    // The card of a registry person (cleaned by cleanCard), or undefined. A card save keeps the avatar; setAvatar('') takes it off.
    cardOf: (name) => people.get(normName(name))?.card,
    setCard: (name, card) => // someone not in the registry yet is added, with no Discord ID
      change(name, (before) => {
        const person = before ?? { name: lowerName(name) }
        const next = { ...card, ...(person.card?.avatar ? { avatar: person.card.avatar } : {}) }
        return { ...withoutCard(person), ...(Object.keys(next).length ? { card: next } : {}) }
      }),
    setAvatar: (name, file) =>
      change(name, (before) => {
        const person = before ?? { name: lowerName(name) }
        const { avatar: _, ...card } = person.card ?? {}
        const next = { ...card, ...(file ? { avatar: file } : {}) }
        return { ...withoutCard(person), ...(Object.keys(next).length ? { card: next } : {}) }
      }),
    usesAvatar: (file) => api.avatarFolder(file) !== '',
    // The folder of the person whose card uses this picture (as its background or on its pricesheet), or ''
    imageFolder: (file) => [...folderByKey].find(([key]) => { const card = people.get(key).card; return card?.background === file || card?.blocks?.some((one) => one.items?.some((item) => item.image === file)) })?.[1] ?? '',

    // entries: [{ id, names }]. An empty list removes the photo's entry. One write for all of them.
    async setAccessMany(entries) {
      if (accessDamaged) throw new HttpError(503, 'registry_damaged')
      const next = new Map(access)
      for (const { id, names } of entries) {
        const list = distinctNames(names)
        if (list.length) next.set(id, list)
        else next.delete(id)
      }
      const sorted = Object.fromEntries([...next].sort(([a], [b]) => a.localeCompare(b)))
      accessText = await saveFile(PHOTO_ACCESS, accessCache, sorted, `${HISTORY}/access.${stamp()}.json`)
      access = next
      rebuild()
    },
  }
  return api
}

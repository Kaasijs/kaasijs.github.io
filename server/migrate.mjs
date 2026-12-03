// Moves a Storage Box from the old layout (/photos/..., one people.json) to the one in layout.mjs. Nothing is deleted or overwritten:
// files are moved, a destination that already exists is skipped, and every move is written down in a manifest so it can be undone.
// Without apply it only reports what it would do.
import { isSafe } from './ids.mjs'
import { avatarName, folderFor, HISTORY, ORIGINAL, PEOPLE, personDir, personFile, PHOTO_ACCESS, PHOTO_INDEX, TRASH, WEB } from './layout.mjs'
import { parsePerson } from './registry.mjs'

const OLD = {
  originals: '/photos/originals',
  web: '/photos/web',
  trash: '/photos/trash',
  history: '/photos/meta/history',
  avatars: '/photos/avatars',
  index: '/photos/meta/index.json',
  access: '/photos/meta/access.json',
  people: '/photos/meta/people.json',
}
const CHUNK = 200 // moves per sftp session

// The old people file as a list of entries. Repairs the one mistake that is easy to make by hand (a missing comma between two
// entries); anything else stops with where JSON.parse found the problem.
export function readOldPeople(text) {
  const attempt = (source) => { const data = JSON.parse(source); if (!Array.isArray(data)) throw new Error('the people file is not a list'); return data }
  try {
    return { entries: attempt(text), repaired: false }
  } catch (first) {
    try {
      return { entries: attempt(text.replace(/}(\s*){/g, '},$1{')), repaired: true }
    } catch {
      throw new Error(`the old people file cannot be read: ${first.message}`)
    }
  }
}

async function listed(storage, dir, report, what) { // the plain files of a folder, with unusual names left where they are
  const rows = (await storage.stat(dir)) ?? []
  const names = []
  for (const row of rows) {
    if (isSafe(row.name)) names.push(row.name)
    else report.skipped.push({ from: `${dir}/${row.name}`, reason: 'unusual file name' })
  }
  report.counts[what] = names.length
  return names
}

export async function migrate(storage, { apply = false, stamp = new Date().toISOString().replace(/[-:.]/g, '') } = {}) {
  const report = { applied: apply, counts: {}, people: [], repaired: false, skipped: [], moves: [], manifest: null }
  const moves = []
  const taken = async (dir) => new Set(((await storage.stat(dir)) ?? []).map((row) => row.name))

  // 1. the people, one new person.json each
  const oldText = await storage.readText(OLD.people)
  const existing = new Map() // name -> folder, for folders from an earlier run
  const usedFolders = new Set((await storage.dirs(PEOPLE)) ?? [])
  for (const folder of usedFolders) {
    const text = await storage.readText(personFile(folder))
    const found = text === null ? null : parsePerson(text).person
    if (found) existing.set(found.name.toLowerCase(), folder)
  }
  const folderOfAvatar = new Map() // card.avatar -> folder
  const newFiles = []
  if (oldText !== null) {
    const { entries, repaired } = readOldPeople(oldText)
    report.repaired = repaired
    const seen = new Set()
    for (const entry of entries) {
      const { person, error } = parsePerson(JSON.stringify(entry ?? null))
      if (error) { report.skipped.push({ from: `${OLD.people}: ${JSON.stringify(entry?.name ?? null)}`, reason: error }); continue }
      const key = person.name.toLowerCase()
      if (seen.has(key)) { report.skipped.push({ from: `${OLD.people}: ${person.name}`, reason: 'the name is listed twice' }); continue }
      seen.add(key)
      const folder = existing.get(key) ?? folderFor(person.name, usedFolders)
      usedFolders.add(folder)
      report.people.push({ name: person.name, folder, ...(entry.discord && !person.discord ? { droppedDiscord: String(entry.discord) } : {}), ...(existing.has(key) ? { already: true } : {}) })
      if (person.card?.avatar) folderOfAvatar.set(person.card.avatar, folder)
      if (!existing.has(key)) newFiles.push({ folder, text: `${JSON.stringify(person, null, 2)}\n` })
    }
  }

  // 2. the files that move
  const into = async (dir, target, what) => {
    const have = await taken(target)
    for (const name of await listed(storage, dir, report, what)) {
      if (have.has(name)) report.skipped.push({ from: `${dir}/${name}`, reason: 'already exists at the new place' })
      else moves.push([`${dir}/${name}`, `${target}/${name}`])
    }
  }
  await into(OLD.originals, ORIGINAL, 'originals')
  await into(OLD.web, WEB, 'web')
  await into(OLD.trash, TRASH, 'trash')
  await into(OLD.history, HISTORY, 'history')

  for (const name of await listed(storage, OLD.avatars, report, 'avatars')) {
    const folder = folderOfAvatar.get(name)
    moves.push([`${OLD.avatars}/${name}`, folder ? `${personDir(folder)}/${avatarName(name)}` : `${TRASH}/${avatarName(name).slice(0, -4)}.unused.glb`])
  }

  const single = async (from, to) => {
    if ((await storage.readText(from)) === null) return
    if ((await storage.readText(to)) !== null) report.skipped.push({ from, reason: 'already exists at the new place' })
    else moves.push([from, to])
  }
  await single(OLD.index, PHOTO_INDEX)
  await single(OLD.access, PHOTO_ACCESS)
  await single(OLD.people, `${HISTORY}/people-before-migration.json`)

  report.moves = moves
  report.counts.peopleFiles = newFiles.length
  if (!apply) return report

  // 3. do it: the manifest first, then the new person files, then the moves
  report.manifest = { stamp, moves, createdPeople: newFiles.map((file) => personFile(file.folder)) }
  await storage.writeText(`${HISTORY}/migration-${stamp}.json`, `${JSON.stringify(report.manifest, null, 2)}\n`)
  for (const file of newFiles) await storage.writeText(personFile(file.folder), file.text)
  for (let i = 0; i < moves.length; i += CHUNK) await storage.moveAll(moves.slice(i, i + CHUNK))
  return report
}

// Moves everything a manifest moved back to where it came from. The person files it created stay (a copy of what they hold
// is in the old people file, which comes back too).
export async function undo(storage, manifest, { apply = false } = {}) {
  const present = new Map() // folder -> the names in it now, so a move that never happened is not reversed
  const back = []
  for (const [from, to] of manifest.moves) {
    const dir = to.slice(0, to.lastIndexOf('/'))
    if (!present.has(dir)) present.set(dir, new Set(((await storage.stat(dir)) ?? []).map((row) => row.name)))
    if (present.get(dir).has(to.slice(dir.length + 1))) back.push([to, from])
  }
  if (apply) for (let i = 0; i < back.length; i += CHUNK) await storage.moveAll(back.slice(i, i + CHUNK))
  return { applied: apply, moves: back }
}

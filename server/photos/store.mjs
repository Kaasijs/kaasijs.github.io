// The index: one record per photo, in memory, kept on disk (and on the box, when writes are allowed) as /photos/meta/index.json.
// It only caches what is inside the photo files, so it can always be rebuilt from the originals.
import { mkdir, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isSafe } from '../ids.mjs'
import { lowerName } from '../policy.mjs'
import { readSynced } from '../storage/synced.mjs'

export const INDEX_FILE = '/photos/meta/index.json'
export const byNewest = (a, b) => b.taken.localeCompare(a.taken) || a.id.localeCompare(b.id) // undated photos last, a stable order

const TEXT = ['title', 'description', 'photographer', 'copyright', 'event', 'city', 'country', 'taken', 'camera', 'lens', 'settings']
function revive(item) { // a record from a file on disk, with anything missing or odd filled in
  if (!item || !isSafe(item.id)) return null
  const rec = { id: item.id, file: String(item.file ?? ''), size: Number(item.size) || 0, stamp: item.stamp ?? null, sha: String(item.sha ?? ''), w: Number(item.w) || 0, h: Number(item.h) || 0 }
  for (const key of TEXT) rec[key] = typeof item[key] === 'string' ? item[key] : ''
  rec.people = Array.isArray(item.people) ? item.people.map((name) => lowerName(String(name))) : []
  rec.tags = Array.isArray(item.tags) ? item.tags.map(String) : []
  rec.private = item.private === true
  rec.unlisted = item.unlisted === true && !rec.private
  rec.favorite = item.favorite === true
  rec.dh = /^[0-9a-f]{16}$/.test(item.dh ?? '') ? item.dh : '' // the fingerprint (see fingerprint.mjs); '' until it has been made
  rec.status = ['ok', 'unreadable', 'missing'].includes(item.status) ? item.status : 'unreadable' // unsure means hidden
  return rec
}

export function createStore({ storage, dataDir }) {
  const photos = new Map()
  const localFile = path.join(dataDir, 'meta', 'index.json')
  let rev = 0 // changes whenever a record does, so cached answers can tell
  let sorted = null
  let loaded = false

  const snapshot = () => JSON.stringify({ v: 1, rev, builtAt: new Date().toISOString(), photos: [...photos.values()] })

  return {
    get rev() { return rev },
    get size() { return photos.size },
    get loaded() { return loaded },
    get: (id) => photos.get(id),
    all: () => (sorted ??= [...photos.values()].sort(byNewest)), // newest first
    upsert(rec) { photos.set(rec.id, rec); sorted = null; rev++ },
    remove(id) { if (photos.delete(id)) { sorted = null; rev++ } },

    // the box's copy if it has one, else the local copy, else empty (the first sync then fills it)
    async load() {
      const text = await readSynced(storage, INDEX_FILE, localFile)
      try {
        const data = JSON.parse(text ?? 'null')
        if (data?.v === 1 && Array.isArray(data.photos)) {
          for (const item of data.photos) {
            const rec = revive(item)
            if (rec) photos.set(rec.id, rec)
          }
          rev = Number(data.rev) || 0
        }
      } catch {}
      sorted = null
      loaded = true
    },

    async saveLocal() {
      await mkdir(path.dirname(localFile), { recursive: true })
      const part = `${localFile}.part`
      await writeFile(part, snapshot())
      await rename(part, localFile)
    },
    saveBox: () => storage.writeText(INDEX_FILE, snapshot()), // refused while WRITE_TO_BOX is off; no history copy, it is rebuildable
  }
}

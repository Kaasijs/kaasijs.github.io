// Adding a photo from the admin page. One JPEG per request, as the raw body (Content-Type image/jpeg, the name in ?name=). It is
// checked, marked private (nobody sees it until an admin has looked at it), put in /website/photos/original under a name that is not taken
// (never over an existing file), confirmed on the box by its hash, and added to the index with its small copies.
import { mkdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { HttpError } from '../errors.mjs'
import { fileToId, isSafe, SIZES, webName } from '../ids.mjs'
import { similarTo } from './duplicates.mjs'
import { recordFromTags, tagsFor } from './fields.mjs'
import { sha256 } from './hash.mjs'
import { ORIGINAL } from '../layout.mjs'

export const MAX_UPLOAD = 40 * 1024 * 1024 // bytes per photo

// 'My holiday #1.JPG' -> 'My-holiday-1': the plain name a photo can have (see ids.mjs), without its extension
export function baseName(raw) {
  const leaf = String(raw ?? '').split(/[\\/]/).pop() ?? ''
  const base = leaf.replace(/\.[^.]*$/, '').normalize('NFKD').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[^A-Za-z0-9]+/, '').replace(/-+$/, '').replace(/\.{2,}/g, '.').slice(0, 100)
  if (!isSafe(base)) throw new HttpError(400, 'bad_name')
  return base
}

async function assertJpeg(file) {
  try {
    if ((await sharp(file).metadata()).format === 'jpeg') return
  } catch { /* not an image at all */ }
  throw new HttpError(415, 'not_jpeg')
}

export function createUploader({ store, storage, metadata, queue, sync, saveBody, dataDir, writeToBox }) {
  let receiving = 0 // bodies arriving right now

  async function finish(file, base) {
    const taken = new Set([...store.all().map((rec) => rec.id), ...((await storage.stat(ORIGINAL)) ?? []).map((row) => fileToId(row.name))])
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
    if (!isSafe(id)) throw new HttpError(400, 'bad_name')
    const name = `${id}.jpg`

    // private until reviewed; a favorite or unlisted mark that came with the file is cleared, other keywords stay
    const was = recordFromTags(await metadata.read(file), { id, file: name, size: 0, stamp: null, sha: '', w: 0, h: 0 })
    await metadata.write(file, tagsFor({ ...was, private: true, unlisted: false, favorite: false }, ['visibility', 'favorite']))
    const sha = await sha256(file)
    const twin = store.all().find((rec) => rec.sha === sha) // the same bytes get the same mark, so an earlier upload of this file is found too
    if (twin) throw new HttpError(409, 'duplicate', undefined, { of: twin.id })
    const { size } = await stat(file)

    await storage.put([{ local: file, remote: `${ORIGINAL}/${name}` }])
    if ((await storage.hashes(ORIGINAL, [name])).get(name) !== sha) throw new HttpError(502, 'upload_failed') // the box has something else: the next scan sorts it out

    await Promise.all(SIZES.map((width) => rm(path.join(dataDir, 'web', webName(id, width)), { force: true }))) // small copies of an older photo with this name
    await sync.ingestLocal(file, { name, size, stamp: null }, id) // stamp null: the next scan adopts the box's date
    await store.saveLocal().catch(() => {})
    store.saveBoxSoon() // the box's copy follows in the background
    const photo = store.get(id)
    return { photo, similar: similarTo(photo, store.all()) }
  }

  return {
    // req: the request with the image as its body; rawName: what the file was called -> { photo (the record), similar: [ids] }
    async add(req, rawName) {
      if (!writeToBox) throw new HttpError(503, 'read_only')
      const base = baseName(rawName)
      if (receiving >= 2) throw new HttpError(429, 'busy', { 'Retry-After': '5' })
      receiving++
      const dir = path.join(dataDir, 'tmp', randomUUID())
      const file = path.join(dir, 'upload.jpg')
      try {
        await mkdir(dir, { recursive: true })
        await saveBody(req, file, MAX_UPLOAD)
        await assertJpeg(file)
        const sha = await sha256(file)
        const twin = store.all().find((rec) => rec.sha === sha)
        if (twin) throw new HttpError(409, 'duplicate', undefined, { of: twin.id }) // exactly this file is already in the library
        return await queue.run(() => finish(file, base))
      } finally {
        receiving--
        await rm(dir, { recursive: true, force: true }) // our own temp copy, never anything of yours
      }
    },
  }
}

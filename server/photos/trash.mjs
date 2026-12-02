// Taking photos out of the library without deleting anything: the original is moved on the box from /photos/originals to
// /photos/trash (under a name that cannot clash), and the photo leaves the index. Meant for duplicates; to get one back, move the
// file back by hand and rescan.
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { HttpError } from '../errors.mjs'
import { SIZES, webName } from '../ids.mjs'
import { validateIds } from './ops.mjs'

const ORIGINALS = '/photos/originals'
const TRASH = '/photos/trash'
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '')

export function createTrash({ store, registry, storage, queue, dataDir, writeToBox }) {
  async function trashOne(id) {
    const rec = store.get(id)
    if (!rec) return { id, status: 'error', error: 'not_found' }
    try {
      if (rec.status !== 'missing') await storage.move(`${ORIGINALS}/${rec.file}`, `${TRASH}/${id}.${stamp()}${path.extname(rec.file).toLowerCase()}`)
    } catch (err) {
      return { id, status: 'error', error: err?.code === 'not_found' ? 'original_missing' : 'move_failed' }
    }
    store.remove(id)
    await Promise.all(SIZES.map((width) => rm(path.join(dataDir, 'web', webName(id, width)), { force: true }))) // our own cache of the small copies
    if (registry.accessNamesOf(id).length) await registry.setAccessMany([{ id, names: [] }]).catch(() => {}) // its sharing list goes too
    return { id, status: 'ok' }
  }

  return {
    // body: { ids } -> { results: [{ id, status: 'ok' | 'error', error? }] }
    async run(body) {
      const ids = validateIds(body?.ids)
      if (!writeToBox) throw new HttpError(503, 'read_only')
      return queue.run(async () => {
        const results = []
        for (const id of ids) results.push(await trashOne(id))
        if (results.some((result) => result.status === 'ok')) {
          await store.saveLocal().catch(() => {})
          await store.saveBox().catch(() => {}) // the next scan or edit saves it again
        }
        return { results }
      })
    },
  }
}

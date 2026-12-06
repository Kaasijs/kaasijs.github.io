// Taking photos out of the library without deleting anything: the original is moved on the box from /website/photos/original to
// /website/trash (under a name that cannot clash), and the photo leaves the index. Meant for duplicates; to get one back, move the
// file back by hand and rescan.
import { rm } from 'node:fs/promises'
import path from 'node:path'
import { HttpError } from '../errors.mjs'
import { SIZES, webName } from '../ids.mjs'
import { ORIGINAL, TRASH } from '../layout.mjs'
import { validateIds } from './ops.mjs'

const stamp = () => new Date().toISOString().replace(/[-:.]/g, '')

export function createTrash({ store, registry, storage, queue, dataDir, writeToBox }) {
  async function trashOne(id) {
    const rec = store.get(id)
    if (!rec) return { id, status: 'error', error: 'not_found' }
    try {
      if (rec.status !== 'missing') await storage.move(`${ORIGINAL}/${rec.file}`, `${TRASH}/${id}.${stamp()}${path.extname(rec.file).toLowerCase()}`)
    } catch (err) {
      return { id, status: 'error', error: err?.code === 'not_found' ? 'original_missing' : 'move_failed' }
    }
    store.remove(id)
    await Promise.all(SIZES.map((width) => rm(path.join(dataDir, 'web', webName(id, width)), { force: true }))) // our own cache of the small copies
    if (registry.accessNamesOf(id).length) await registry.setAccessMany([{ id, names: [] }]).catch(() => {}) // its sharing list goes too
    return { id, status: 'ok' }
  }

  return {
    // Photos whose file has vanished from the box (marked missing by a scan) leave the library; nothing is moved, there is nothing to move.
    async forgetMissing() {
      const ids = store.all().filter((rec) => rec.status === 'missing').map((rec) => rec.id)
      if (!ids.length) return { removed: 0 }
      const { results } = await this.run({ ids })
      return { removed: results.filter((result) => result.status === 'ok').length }
    },
    // body: { ids } -> { results: [{ id, status: 'ok' | 'error', error? }] }
    async run(body) {
      const ids = validateIds(body?.ids)
      if (!writeToBox) throw new HttpError(503, 'read_only')
      return queue.run(async () => {
        const results = []
        for (const id of ids) results.push(await trashOne(id))
        if (results.some((result) => result.status === 'ok')) {
          await store.saveLocal().catch(() => {})
          store.saveBoxSoon() // the box's copy follows in the background
        }
        return { results }
      })
    },
  }
}

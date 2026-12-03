// Serves the WebPs: straight from DATA_DIR/web when they are there, otherwise pulled from the box once and kept. Requests made at
// about the same moment for the same file share one download, and those for different files go through one sftp session.
import { randomUUID } from 'node:crypto'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { webName } from './ids.mjs'
import { WEB } from './layout.mjs'

export function createImages({ storage, dataDir, windowMs = 25, maxBatch = 40 }) {
  const dir = path.join(dataDir, 'web')
  const inflight = new Map() // file name -> promise of "the box had it"
  let waiting = null // { jobs: Map(name -> { resolve, reject }), timer }

  async function onDisk(name) {
    const info = await stat(path.join(dir, name)).catch(() => null)
    if (!info?.isFile()) return null
    return { path: path.join(dir, name), size: info.size, etag: `"${info.size.toString(16)}-${Math.floor(info.mtimeMs).toString(16)}"` }
  }

  async function flush() {
    const { jobs } = waiting
    waiting = null
    const tmp = path.join(dataDir, 'tmp', randomUUID())
    try {
      const { ok } = await storage.get(WEB, [...jobs.keys()], tmp)
      await mkdir(dir, { recursive: true })
      for (const name of ok) await rename(path.join(tmp, name), path.join(dir, name))
      for (const [name, job] of jobs) job.resolve(ok.includes(name))
    } catch (err) {
      for (const job of jobs.values()) job.reject(err)
    } finally {
      await rm(tmp, { recursive: true, force: true }) // our own temp folder
    }
  }

  function pull(name) {
    if (inflight.has(name)) return inflight.get(name)
    let job
    const promise = new Promise((resolve, reject) => { job = { resolve, reject } })
    inflight.set(name, promise)
    promise.then(() => inflight.delete(name), () => inflight.delete(name))
    waiting ??= { jobs: new Map(), timer: setTimeout(flush, windowMs) }
    waiting.jobs.set(name, job)
    if (waiting.jobs.size >= maxBatch) {
      clearTimeout(waiting.timer)
      flush()
    }
    return promise
  }

  return {
    // -> { path, size, etag } or null when neither the disk nor the box has it. Throws a StorageError when the box cannot be reached.
    async get(id, width) {
      const name = webName(id, width)
      return (await onDisk(name)) ?? ((await pull(name)) ? onDisk(name) : null)
    },
  }
}

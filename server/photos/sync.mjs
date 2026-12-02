// Keeps the index in step with /photos/originals on the box: new photos are read and get their WebPs, changed files are re-read,
// files that vanished are marked missing (never dropped). One run at a time; the work goes through the shared queue in batches,
// so an edit never waits for a whole library to be read.
import { randomUUID } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileToId, isJpeg, isSafe, SIZES, webName } from '../ids.mjs'
import { dimsOf, makeWebps } from './derive.mjs'
import { recordFromTags } from './fields.mjs'
import { sha256 } from './hash.mjs'

const ORIGINALS = '/photos/originals'
const WEB = '/photos/web'
const BATCH = 20 // photos downloaded and read per queue job
const BOX_SAVE_EVERY = 10 // batches between copies of the index to the box, so an interrupted first run resumes

export function createSync({ storage, store, metadata, queue, dataDir, writeToBox, log = () => {} }) {
  let running = null
  let status = { state: 'idle', startedAt: null, finishedAt: null, total: 0, done: 0, skipped: [], errors: [] }
  const webDir = path.join(dataDir, 'web')

  // The WebPs are made here only when the box lacks them (or writes are off and the local copy is all there is).
  async function ingestOne(row, id, dir, onBox) {
    const file = path.join(dir, row.name)
    const tags = await metadata.read(file)
    const sha = await sha256(file)
    const prev = store.get(id)
    let dims = prev ? { w: prev.w, h: prev.h } : null
    const onBoxAlready = SIZES.every((w) => onBox.has(webName(id, w)))
    const onDiskAlready = (await Promise.all(SIZES.map((w) => stat(path.join(webDir, webName(id, w))).then(() => true, () => false)))).every(Boolean)
    if (!onBoxAlready && !onDiskAlready) {
      dims = await makeWebps(file, webDir, id)
      if (writeToBox) await storage.put(SIZES.map((w) => ({ local: path.join(webDir, webName(id, w)), remote: `${WEB}/${webName(id, w)}` })))
    }
    dims ??= await dimsOf(file)
    store.upsert(recordFromTags(tags, { id, file: row.name, size: row.size, stamp: row.stamp, sha, ...dims }))
  }

  async function ingest(rows, onBox) {
    const dir = path.join(dataDir, 'tmp', randomUUID())
    try {
      const { ok } = await storage.get(ORIGINALS, rows.map((row) => row.name), dir, Object.fromEntries(rows.map((row) => [row.name, row.size])))
      for (const row of rows) {
        const id = fileToId(row.name)
        try {
          if (!ok.includes(row.name)) throw new Error('download_failed')
          await ingestOne(row, id, dir, onBox)
        } catch {
          // unreadable means hidden from everyone but admins: a file we cannot read might be private
          const prev = store.get(id)
          store.upsert(prev ? { ...prev, size: row.size, stamp: row.stamp, status: 'unreadable' } : { ...recordFromTags({}, { id, file: row.name, size: row.size, stamp: row.stamp, sha: '', w: 0, h: 0 }), status: 'unreadable' })
          status.errors.push({ id, code: 'unreadable' })
        }
        status.done++
      }
    } finally {
      await rm(dir, { recursive: true, force: true }) // our own temp copies, never anything of yours
    }
  }

  // what is kept of an error: its code and, when we know it, a plain-words reason (never ssh's own text)
  const problem = (err) => ({ code: err?.code ?? 'error', ...(err?.hint && { hint: err.hint }) })
  // the box could not be used: the index we have stays, and the operator is told where they look
  const offline = (err, keep = []) => {
    const found = problem(err)
    status = { ...status, state: 'offline', finishedAt: new Date().toISOString(), errors: [...keep, found] }
    log({ op: 'sync', error: found.code, ...(found.hint && { hint: found.hint }) })
  }

  async function runOnce(full) {
    status = { state: 'running', startedAt: new Date().toISOString(), finishedAt: null, total: 0, done: 0, skipped: [], errors: [] }
    let rows
    try {
      rows = (await storage.stat(ORIGINALS)) ?? []
    } catch (err) {
      offline(err)
      return
    }

    const wanted = []
    const seen = new Set()
    for (const row of rows) {
      if (!isJpeg(row.name)) continue
      const id = fileToId(row.name)
      if (!isSafe(row.name) || !isSafe(id)) { status.skipped.push({ name: row.name, reason: 'unsafe_name' }); continue }
      if (seen.has(id)) { status.skipped.push({ name: row.name, reason: 'duplicate_id' }); continue }
      seen.add(id)
      const rec = store.get(id)
      if (!rec || full || rec.status === 'missing' || rec.size !== row.size) wanted.push(row)
      else if (rec.stamp === null) store.upsert({ ...rec, stamp: row.stamp }) // our own upload: same size, adopt the box's date
      else if (rec.stamp !== row.stamp) wanted.push(row)
    }
    for (const rec of store.all()) if (!seen.has(rec.id) && rec.status !== 'missing') store.upsert({ ...rec, status: 'missing' })
    status.total = wanted.length

    let onBox = new Set()
    if (wanted.length) onBox = new Set(((await storage.stat(WEB).catch(() => null)) ?? []).map((row) => row.name))
    let sinceBoxSave = 0
    for (let i = 0; i < wanted.length; i += BATCH) {
      try {
        await queue.run(() => ingest(wanted.slice(i, i + BATCH), onBox))
      } catch (err) {
        status.errors.push(problem(err)) // box trouble or a full queue: the next run picks up where this stopped
        break
      }
      await store.saveLocal()
      if (writeToBox && ++sinceBoxSave >= BOX_SAVE_EVERY) { await store.saveBox().catch(() => {}); sinceBoxSave = 0 }
    }
    await store.saveLocal()
    if (writeToBox) await store.saveBox().catch((err) => status.errors.push(problem(err)))
    status = { ...status, state: 'idle', finishedAt: new Date().toISOString() }
    log({ op: 'sync', photos: store.size, ingested: status.done, errors: status.errors.length })
  }

  return {
    get status() { return status },
    // one run at a time: callers that arrive during a run share it. full re-reads every photo instead of only what changed.
    // Never rejects: whatever goes wrong ends up in the status.
    run({ full = false } = {}) {
      running ??= runOnce(full)
        .catch((err) => offline(err, status.errors))
        .finally(() => { running = null })
      return running
    },
  }
}

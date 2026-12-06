// Keeps the index in step with /website/photos/original on the box: new photos are read and get their WebPs, changed files are re-read,
// files that vanished are marked missing (never dropped by a scan; an admin removes them with the "remove N missing" button in the editor). One run at a time; the work goes through the shared queue in batches,
// so an edit never waits for a whole library to be read.
import { randomUUID } from 'node:crypto'
import { rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileToId, isJpeg, isSafe, SIZES, webName } from '../ids.mjs'
import { dimsOf, makeWebps } from './derive.mjs'
import { recordFromTags } from './fields.mjs'
import { dhash } from './fingerprint.mjs'
import { sha256 } from './hash.mjs'
import { ORIGINAL, WEB } from '../layout.mjs'

const BATCH = 20 // photos downloaded and read per queue job
const BOX_SAVE_EVERY = 10 // batches between copies of the index to the box, so an interrupted first run resumes

export function createSync({ storage, store, metadata, queue, images, dataDir, writeToBox, log = () => {} }) {
  let running = null
  let status = { state: 'idle', startedAt: null, finishedAt: null, total: 0, done: 0, skipped: [], errors: [] }
  const webDir = path.join(dataDir, 'web')

  // The WebPs are made here only when the box lacks them (or writes are off and the local copy is all there is).
  async function ingestOne(row, id, dir, onBox) {
    return ingestFile(path.join(dir, row.name), row, id, onBox)
  }

  async function ingestFile(file, row, id, onBox) {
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
    const dh = await dhash(path.join(webDir, webName(id, 480))).catch(() => prev?.dh ?? '') // from the small WebP; made later when it is not on disk
    store.upsert({ ...recordFromTags(tags, { id, file: row.name, size: row.size, stamp: row.stamp, sha, ...dims }), dh })
  }

  // Makes the fingerprint of every readable photo that has none yet, from its small WebP (fetched from the box when we do not have
  // it). The originals are never read for this. Stops quietly when the box cannot be reached; the next run goes on.
  async function fingerprintMissing() {
    let made = 0
    try {
      for (const rec of store.all()) {
        if (rec.status !== 'ok' || rec.dh) continue
        const thumb = await images.get(rec.id, 480)
        if (!thumb) continue
        const current = store.get(rec.id)
        if (current?.status === 'ok' && !current.dh) { store.upsert({ ...current, dh: await dhash(thumb.path) }); made++ }
      }
    } catch { /* an unreachable box or an unreadable picture: left for the next run */ }
    if (made) {
      await store.saveLocal().catch(() => {})
      if (writeToBox) await store.saveBox().catch(() => {})
    }
  }

  async function ingest(rows, onBox) {
    const dir = path.join(dataDir, 'tmp', randomUUID())
    try {
      const { ok } = await storage.get(ORIGINAL, rows.map((row) => row.name), dir, Object.fromEntries(rows.map((row) => [row.name, row.size])))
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
      rows = (await storage.stat(ORIGINAL)) ?? []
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
        .then(fingerprintMissing)
        .finally(() => { running = null })
      return running
    },
    // a photo that is already on the box and in a local file (an upload): the same reading as for a scanned one, with no download
    ingestLocal: (file, row, id) => ingestFile(file, row, id, new Set()),
    pendingFingerprints: () => store.all().filter((rec) => rec.status === 'ok' && !rec.dh).length,
  }
}

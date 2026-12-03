// Changing photos (the rules are in ops.mjs). createEditor is the careful part: it checks
// the box still holds the file we read, edits a copy, proves the copy took the change, uploads it, proves the box has it, and only
// then updates the index. Whatever goes wrong leaves that photo as it was and says so for that photo.
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { HttpError } from '../errors.mjs'
import { recordFromTags, tagsFor } from './fields.mjs'
import { sha256 } from './hash.mjs'
import { applyOps, tookTheChange, validateIds, validateOps } from './ops.mjs'

const ORIGINALS = '/photos/originals'
const DAY = 24 * 3600 * 1000
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '')

// our own old copies (edit backups, edited copies that could not be uploaded) are cleared out after a while; nothing else is touched
async function prune(dir, days) {
  const cutoff = Date.now() - days * DAY
  for (const name of await readdir(dir).catch(() => [])) {
    const info = await stat(path.join(dir, name)).catch(() => null)
    if (info && info.mtimeMs < cutoff) await rm(path.join(dir, name), { recursive: true, force: true })
  }
}

export function createEditor({ store, registry, storage, metadata, queue, dataDir, writeToBox, log = () => {} }) {
  const backupDir = path.join(dataDir, 'backup') // the untouched original of every photo we edit
  const workDir = path.join(dataDir, 'work')
  const fail = (plan, code) => Object.assign(plan, { status: 'error', error: code, changes: [] })

  // what these ops would do to one photo, from the index alone (no I/O)
  // only: when given, a photo it says no to is answered exactly like one that does not exist
  function planOne(id, ops, only) {
    const rec = store.get(id)
    if (!rec || (only && !only(rec))) return { id, status: 'error', error: 'not_found', changes: [] }
    if (rec.status !== 'ok') return { id, status: 'error', error: 'photo_unavailable', changes: [] }
    const { next, keys, changes } = applyOps(rec, registry.accessNamesOf(id), ops)
    return { id, rec, next, keys, changes, status: keys.length ? 'ok' : 'unchanged' }
  }

  function answer(dryRun, planned) {
    const count = (status) => planned.filter((plan) => plan.status === status).length
    return {
      dryRun,
      summary: { ok: count('ok'), unchanged: count('unchanged'), failed: count('error') },
      results: planned.map((plan) => ({ id: plan.id, status: plan.status, changes: plan.changes, ...(plan.error ? { error: plan.error } : {}) })),
      rev: store.rev,
    }
  }

  // Edits a copy of the original and checks the copy says what we asked. Nothing has left this machine yet.
  async function editCopy(plan, dir) {
    const file = path.join(dir, plan.rec.file)
    try {
      const sha = await sha256(file)
      if (sha !== plan.rec.sha) return fail(plan, 'download_corrupt')
      await mkdir(backupDir, { recursive: true })
      await copyFile(file, path.join(backupDir, `${plan.rec.id}.${stamp()}.${sha.slice(0, 8)}.jpg`)) // the untouched original, kept
      const fileKeys = plan.keys.filter((key) => key !== 'access') // access lives in access.json, not in the photo
      await metadata.write(file, tagsFor(plan.next, fileKeys))
      const after = recordFromTags(await metadata.read(file), { id: plan.rec.id, file: plan.rec.file, size: 0, stamp: null, sha: '', w: plan.rec.w, h: plan.rec.h })
      if (!tookTheChange(after, plan.next, fileKeys)) return fail(plan, 'not_applied')
      plan.edited = { file, after, size: (await stat(file)).size, sha: await sha256(file) }
    } catch {
      fail(plan, 'write_failed')
    }
  }

  const commit = (plan) => {
    store.upsert({ ...plan.edited.after, size: plan.edited.size, stamp: null, sha: plan.edited.sha, dh: plan.rec.dh }) // stamp: the box's date, adopted by the next scan
    plan.committed = true
  }

  // Uploads the edited copies, then asks the box for their hashes: a copy counts only when the box has exactly those bytes.
  // Whatever did not arrive is sent once more. -> true when every copy was confirmed.
  async function upload(ready) {
    let pending = ready
    for (let attempt = 0; attempt < 2 && pending.length; attempt++) {
      await storage.put(pending.map((plan) => ({ local: plan.edited.file, remote: `${ORIGINALS}/${plan.rec.file}` }))).catch(() => {}) // judged by what arrived
      const arrived = await storage.hashes(ORIGINALS, pending.map((plan) => plan.rec.file)).catch(() => null)
      if (!arrived) { // the box went away mid-way: unknown, so the old record stays and the next scan decides what is really there
        pending.forEach((plan) => fail(plan, 'upload_unconfirmed'))
        return false
      }
      const missing = []
      for (const plan of pending) {
        if (arrived.get(plan.rec.file) === plan.edited.sha) commit(plan)
        else missing.push(plan)
      }
      pending = missing
    }
    pending.forEach((plan) => fail(plan, 'upload_failed'))
    return pending.length === 0
  }

  async function fileStage(jobs) {
    const dir = path.join(workDir, randomUUID())
    let keep = false
    try {
      const onBox = await storage.hashes(ORIGINALS, jobs.map((plan) => plan.rec.file)) // throws when the box is unreachable: nothing has changed
      for (const plan of jobs) {
        const hash = onBox.get(plan.rec.file)
        if (!hash) fail(plan, 'original_missing')
        else if (hash !== plan.rec.sha) fail(plan, 'stale') // changed on the box since we read it: a rescan first, then try again
      }
      const live = jobs.filter((plan) => plan.status === 'ok')
      if (!live.length) return
      const { ok } = await storage.get(ORIGINALS, live.map((plan) => plan.rec.file), dir, Object.fromEntries(live.map((plan) => [plan.rec.file, plan.rec.size])))
      for (const plan of live) if (!ok.includes(plan.rec.file)) fail(plan, 'download_failed')
      for (const plan of live.filter((p) => p.status === 'ok')) await editCopy(plan, dir)
      const ready = live.filter((plan) => plan.status === 'ok')
      if (ready.length) keep = !(await upload(ready)) // an edited copy that could not be confirmed stays in work/ for recovery
    } finally {
      if (!keep) await rm(dir, { recursive: true, force: true })
    }
  }

  async function accessStage(jobs) {
    try {
      await registry.setAccessMany(jobs.map((plan) => ({ id: plan.id, names: plan.next.access })))
    } catch {
      for (const plan of jobs) Object.assign(plan, { status: 'error', error: 'access_failed', changes: plan.changes.filter((change) => change.field !== 'access') })
    }
  }

  // Runs inside the queue, so no scan or other edit changes the index while this goes on.
  async function apply(ids, ops, only) {
    await Promise.all([prune(backupDir, 30), prune(workDir, 7)])
    const planned = ids.map((id) => planOne(id, ops, only)) // planned again now: this is the freshest view
    const fileJobs = planned.filter((plan) => plan.status === 'ok' && plan.keys.some((key) => key !== 'access'))
    if (fileJobs.length) await fileStage(fileJobs)
    const accessJobs = planned.filter((plan) => plan.status === 'ok' && plan.keys.includes('access')) // only photos whose file part went through
    if (accessJobs.length) await accessStage(accessJobs)
    if (planned.some((plan) => plan.committed)) { // one index write for the whole request
      await store.saveLocal().catch(() => log({ op: 'index', error: 'local_save_failed' }))
      await store.saveBox().catch(() => log({ op: 'index', error: 'box_save_failed' })) // the next scan or edit saves it again
    }
    return answer(false, planned)
  }

  return {
    planOne,
    // body: { ids, ops, dryRun? }. A dry run only looks at the index and works even while writes are off.
    // only: (record) => boolean limits it to some photos (see planOne)
    async edit(body, only) {
      const { ids, ops, dryRun = false } = body && typeof body === 'object' ? body : {}
      const wanted = validateIds(ids)
      const clean = validateOps(ops)
      if (dryRun === true) return answer(true, wanted.map((id) => planOne(id, clean, only)))
      if (!writeToBox) throw new HttpError(503, 'read_only')
      return queue.run(() => apply(wanted, clean, only))
    },
  }
}

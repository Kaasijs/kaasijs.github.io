// The sync, with real exiftool and sharp and a local folder standing in for the Storage Box.
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { StorageError } from '../errors.mjs'
import { SIZES, webName } from '../ids.mjs'
import { createMetadata } from '../photos/metadata.mjs'
import { createStore } from '../photos/store.mjs'
import { createSync } from '../photos/sync.mjs'
import { createQueue } from '../queue.mjs'
import { createLocalStorage } from '../storage/local.mjs'
import { addPhoto, cleanup, counted, makeJpeg, tmpdir } from './helpers.mjs'

const metadata = createMetadata()
const dirs = []
after(async () => {
  await metadata.end()
  await cleanup(...dirs)
})
const exists = (file) => stat(file).then(() => true, () => false)

async function setup({ writeToBox = false, root, data } = {}) {
  root ??= await tmpdir()
  data ??= await tmpdir()
  dirs.push(root, data)
  const storage = counted(createLocalStorage(root))
  const guarded = writeToBox ? storage : { ...storage, put: () => Promise.reject(new StorageError('read_only')), writeText: () => Promise.reject(new StorageError('read_only')) }
  const store = createStore({ storage: guarded, dataDir: data })
  const logs = []
  const sync = createSync({ storage: guarded, store, metadata, queue: createQueue(), dataDir: data, writeToBox, log: (line) => logs.push(line) })
  return { root, data, storage, store, sync, logs }
}

test('sync: a first run reads every photo, makes its WebPs and leaves nothing behind', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'a', { event: 'Rainy day', people: ['Luna'], private: true, taken: '2026-11-30T14:20:00' })
  await addPhoto(s.root, metadata, 'b', { event: 'x' }, { width: 40, height: 60 })
  await s.sync.run()
  assert.equal(s.sync.status.state, 'idle')
  assert.equal(s.sync.status.done, 2)
  assert.equal(s.store.size, 2)
  const a = s.store.get('a')
  assert.deepEqual([a.event, a.people, a.private, a.taken, a.status, a.file], ['Rainy day', ['luna'], true, '2026-11-30T14:20:00', 'ok', 'a.jpg'])
  assert.deepEqual([a.w, a.h], [60, 40])
  assert.match(a.sha, /^[0-9a-f]{64}$/)
  assert.deepEqual([s.store.get('b').w, s.store.get('b').h], [40, 60])
  assert.deepEqual(s.store.all().map((r) => r.id), ['a', 'b'], 'newest first, undated last')
  for (const id of ['a', 'b']) for (const w of SIZES) assert.equal(await exists(path.join(s.data, 'web', webName(id, w))), true, `${id} ${w}`)
  assert.deepEqual(await readdir(path.join(s.data, 'tmp')), [], 'temp copies of the originals are gone')
  assert.equal(await exists(path.join(s.data, 'meta', 'index.json')), true, 'the index is kept on disk')
})

test('sync: nothing is written to the box while writes are off', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'a', { event: 'x' })
  const before = JSON.stringify((await readdir(s.root, { recursive: true })).sort())
  await s.sync.run()
  assert.equal(JSON.stringify((await readdir(s.root, { recursive: true })).sort()), before)
  assert.equal(s.sync.status.errors.length, 0)
})

test('sync: a second run only looks at the listing', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await s.sync.run()
  s.storage.calls.length = 0
  await s.sync.run()
  assert.deepEqual(s.storage.calls.map((c) => c.name), ['stat'])
  assert.equal(s.sync.status.total, 0)
})

test('sync: two runs at the same time share one', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'a', {})
  const first = s.sync.run()
  assert.equal(s.sync.run(), first)
  await first
  assert.equal(s.storage.count('stat') >= 1, true)
})

test('sync: a changed file is read again, but its WebPs are not made again', async () => {
  const s = await setup()
  const file = await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await s.sync.run()
  const web = path.join(s.data, 'web', webName('a', 480))
  const madeAt = (await stat(web)).mtimeMs
  await new Promise((resolve) => setTimeout(resolve, 20))
  await metadata.write(file, { 'XMP-iptcExt:Event': 'after, and a longer one' })
  await s.sync.run()
  assert.equal(s.store.get('a').event, 'after, and a longer one')
  assert.equal((await stat(web)).mtimeMs, madeAt, 'pixels are immutable per id')
})

test('sync: our own upload (stamp unknown) is accepted without reading the photo again', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await s.sync.run()
  s.store.upsert({ ...s.store.get('a'), stamp: null })
  s.storage.calls.length = 0
  await s.sync.run()
  assert.equal(s.storage.count('get'), 0)
  assert.match(s.store.get('a').stamp, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d \+0000$/)
})

test('sync: a file that vanishes is marked missing, never forgotten, and comes back when it returns', async () => {
  const s = await setup()
  const file = await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await addPhoto(s.root, metadata, 'b', { event: 'x' })
  await s.sync.run()
  const keep = await readFile(file)
  await writeFile(file, keep.subarray(0, 0)) // placeholder so the next line can be a real removal on every platform
  const { rm } = await import('node:fs/promises')
  await rm(file)
  await s.sync.run()
  assert.equal(s.store.get('a').status, 'missing')
  assert.equal(s.store.get('a').event, 'x', 'what we knew is kept')
  assert.equal(s.store.get('b').status, 'ok')
  await writeFile(file, keep)
  await s.sync.run()
  assert.equal(s.store.get('a').status, 'ok')
})

test('sync: odd names are skipped and reported, and other file types are ignored', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'good', {})
  await makeJpeg(path.join(s.root, 'website', 'photos', 'original', 'bad name.jpg'))
  await makeJpeg(path.join(s.root, 'website', 'photos', 'original', 'dup.jpg'))
  await makeJpeg(path.join(s.root, 'website', 'photos', 'original', 'dup.jpeg'))
  await writeFile(path.join(s.root, 'website', 'photos', 'original', 'notes.txt'), 'hi')
  await s.sync.run()
  assert.deepEqual(s.store.all().map((r) => r.id).sort(), ['dup', 'good'])
  assert.deepEqual(s.sync.status.skipped.map((x) => x.reason).sort(), ['duplicate_id', 'unsafe_name'])
})

test('sync: a file that cannot be read is hidden (not guessed public) and does not stop the others', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'fine', { event: 'x' })
  await writeFile(path.join(s.root, 'website', 'photos', 'original', 'broken.jpg'), 'this is not a jpeg')
  await s.sync.run()
  assert.equal(s.store.get('fine').status, 'ok')
  assert.equal(s.store.get('broken').status, 'unreadable')
  assert.deepEqual(s.sync.status.errors, [{ id: 'broken', code: 'unreadable' }])
  assert.equal(s.sync.status.state, 'idle')
})

test('sync: when the box cannot be reached the index we have is kept', async () => {
  const s = await setup()
  await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await s.sync.run()
  s.storage.fail('stat', new StorageError('storage_unreachable'))
  await s.sync.run()
  assert.equal(s.sync.status.state, 'offline')
  assert.equal(s.store.get('a').status, 'ok', 'an outage is not an empty library')
  assert.equal(s.store.size, 1)
  assert.deepEqual(s.logs.at(-1), { op: 'sync', error: 'storage_unreachable' }, 'the operator is told, not just the status')
  s.storage.heal('stat')
  await s.sync.run()
  assert.equal(s.sync.status.state, 'idle')
})

test('sync: when the box says why it cannot be used, the reason reaches the log and the status', async () => {
  const s = await setup()
  s.storage.fail('stat', new StorageError('storage_unreachable', 'ssh refuses the key file because other accounts can read it'))
  await s.sync.run()
  assert.deepEqual(s.logs.at(-1), { op: 'sync', error: 'storage_unreachable', hint: 'ssh refuses the key file because other accounts can read it' })
  assert.deepEqual(s.sync.status.errors, [{ code: 'storage_unreachable', hint: 'ssh refuses the key file because other accounts can read it' }])
})

test('sync: WebPs already on the box are not made again; with writes on, missing ones are uploaded, and so is the index', async () => {
  const first = await setup({ writeToBox: true })
  await addPhoto(first.root, metadata, 'a', { event: 'x' })
  await first.sync.run()
  for (const w of SIZES) assert.equal(await exists(path.join(first.root, 'website', 'photos', 'web', webName('a', w))), true, `uploaded ${w}`)
  const index = JSON.parse(await readFile(path.join(first.root, 'website', 'photos', 'index.json'), 'utf8'))
  assert.equal(index.v, 1)
  assert.equal(index.photos[0].id, 'a')

  const second = await setup({ writeToBox: false, root: first.root }) // a fresh server with an empty cache, same box
  await second.sync.run()
  assert.deepEqual(await readdir(path.join(second.data, 'web')).catch(() => []), [], 'nothing was made locally')
  assert.deepEqual([second.store.get('a').w, second.store.get('a').h], [60, 40], 'the size still comes from the original')
})

test('sync: a restart picks the index up again instead of reading everything', async () => {
  const first = await setup()
  await addPhoto(first.root, metadata, 'a', { people: ['Luna'] })
  await first.sync.run()
  const again = await setup({ root: first.root, data: first.data })
  await again.store.load()
  assert.equal(again.store.get('a').people[0], 'luna')
  again.storage.calls.length = 0
  await again.sync.run()
  assert.equal(again.storage.count('get'), 0, 'nothing changed, nothing read')
})

test('sync: touching a file without changing it does not make it a new photo', async () => {
  const s = await setup()
  const file = await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await s.sync.run()
  const before = s.store.get('a').sha
  await mkdir(path.dirname(file), { recursive: true })
  await utimes(file, new Date(), new Date(Date.now() + 5000)) // newer date, same bytes: the stamp changes, so it is read again, harmlessly
  await s.sync.run()
  assert.equal(s.store.get('a').sha, before)
})

test('sync: photos whose file is gone stay marked missing until an admin removes them with forgetMissing', async () => {
  const s = await setup()
  const { rm } = await import('node:fs/promises')
  const a = await addPhoto(s.root, metadata, 'a', { event: 'x' })
  await addPhoto(s.root, metadata, 'b', { event: 'x' })
  await s.sync.run()
  await rm(a)
  await s.sync.run()
  await s.sync.run()
  assert.equal(s.store.get('a').status, 'missing', 'scans never drop it')
  assert.equal(s.store.get('b').status, 'ok')
})

import assert from 'node:assert/strict'
import { mkdir, readdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after } from 'node:test'
import { StorageError } from '../errors.mjs'
import { createImages } from '../images.mjs'
import { createLocalStorage } from '../storage/local.mjs'
import { cleanup, counted, tmpdir } from './helpers.mjs'

const dirs = []
after(() => cleanup(...dirs))

async function setup(names = [], options = {}) {
  const root = await tmpdir()
  const data = await tmpdir()
  dirs.push(root, data)
  await mkdir(path.join(root, 'website', 'photos', 'web'), { recursive: true })
  for (const name of names) await writeFile(path.join(root, 'website', 'photos', 'web', name), `bytes of ${name}`)
  const storage = counted(createLocalStorage(root))
  return { root, data, storage, images: createImages({ storage, dataDir: data, ...options }) }
}

test('images: twenty requests for one missing file make one download, and the next ones come from disk', async () => {
  const s = await setup(['a-480.webp'])
  const results = await Promise.all(Array.from({ length: 20 }, () => s.images.get('a', 480)))
  assert.equal(s.storage.count('get'), 1)
  assert.equal(new Set(results.map((r) => r.path)).size, 1)
  assert.equal(results[0].size, 'bytes of a-480.webp'.length)
  assert.match(results[0].etag, /^"[0-9a-f]+-[0-9a-f]+"$/)
  await s.images.get('a', 480)
  assert.equal(s.storage.count('get'), 1, 'now it is on disk')
  assert.deepEqual(await readdir(path.join(s.data, 'tmp')), [], 'our temp folder is gone')
})

test('images: requests at about the same time for different files share one session', async () => {
  const s = await setup(['a-480.webp', 'b-1200.webp', 'c-2400.webp'])
  const got = await Promise.all([s.images.get('a', 480), s.images.get('b', 1200), s.images.get('c', 2400)])
  assert.ok(got.every(Boolean))
  assert.equal(s.storage.count('get'), 1)
  assert.deepEqual(s.storage.calls[0].args[1].sort(), ['a-480.webp', 'b-1200.webp', 'c-2400.webp'])
})

test('images: a full batch goes at once', async () => {
  const s = await setup(['a-480.webp', 'b-480.webp', 'c-480.webp'], { maxBatch: 2, windowMs: 200 })
  await Promise.all([s.images.get('a', 480), s.images.get('b', 480), s.images.get('c', 480)])
  assert.equal(s.storage.count('get'), 2)
})

test('images: a file the box does not have is null, not an error', async () => {
  const s = await setup([])
  assert.equal(await s.images.get('nope', 480), null)
})

test('images: when the box cannot be reached everyone waiting hears about it, and the next request tries again', async () => {
  const s = await setup(['a-480.webp', 'b-480.webp'])
  s.storage.fail('get', new StorageError('storage_unreachable'))
  const both = await Promise.allSettled([s.images.get('a', 480), s.images.get('b', 480)])
  assert.ok(both.every((r) => r.status === 'rejected' && r.reason.code === 'storage_unreachable'))
  s.storage.heal('get')
  assert.ok(await s.images.get('a', 480))
})

// The photo index on the box is only a cache, so edits, uploads and trashing do not wait for it: it is saved in the background, once per burst.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { createStore } from '../photos/store.mjs'
import { createLocalStorage } from '../storage/local.mjs'
import { createQueue } from '../queue.mjs'
import { ADMIN, counted, login, startApp, tmpdir, cleanup } from './helpers.mjs'

const INDEX = '/website/photos/index.json'
const indexWrites = (box) => box.calls.filter((c) => c.name === 'writeText' && c.args[0] === INDEX)
const indexOnBox = async (ctx) => JSON.parse(await readFile(path.join(ctx.root, 'website', 'photos', 'index.json'), 'utf8'))

async function boot() {
  let box
  const ctx = await startApp({
    writeToBox: true,
    photos: [{ name: 'a', fields: { event: 'A' } }, { name: 'b', fields: { event: 'B' } }, { name: 'c', fields: { event: 'C' } }],
    wrapStorage: (storage) => (box = counted(storage)),
  })
  const cookie = (await login(ctx, ADMIN)).cookie
  const send = (method, pathname, body, headers = {}) => fetch(`${ctx.url}${pathname}`, { method, headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body) })
  box.calls.length = 0 // the first scan has been and gone
  return { ctx, box, send }
}

test('an edit is answered before the index goes to the box, and a burst of edits is one upload', async () => {
  const { ctx, box, send } = await boot()
  try {
    for (const [id, event] of [['a', 'one'], ['b', 'two'], ['c', 'three']]) {
      const res = await send('PATCH', '/api/admin/photos', { ids: [id], ops: [{ field: 'event', mode: 'set', value: event }] })
      assert.equal(res.status, 200)
    }
    assert.equal(indexWrites(box).length, 0, 'three edits answered, nothing sent to the box for the index yet')

    await ctx.app.store.flush()
    assert.equal(indexWrites(box).length, 1, 'one upload for all three')
    const events = Object.fromEntries((await indexOnBox(ctx)).photos.map((p) => [p.id, p.event]))
    assert.deepEqual(events, { a: 'one', b: 'two', c: 'three' }, 'and it holds every edit')

    await ctx.app.store.flush()
    assert.equal(indexWrites(box).length, 1, 'nothing left to send')
  } finally {
    await ctx.close()
  }
})

test('trashing and uploading are not held up by it either', async () => {
  const { ctx, box, send } = await boot()
  try {
    assert.equal((await send('POST', '/api/admin/trash', { ids: ['a'] })).status, 200)
    const jpeg = await sharp({ create: { width: 60, height: 40, channels: 3, background: '#336699' } }).jpeg().toBuffer()
    assert.equal((await send('POST', '/api/admin/upload?name=new.jpg', jpeg, { 'Content-Type': 'image/jpeg' })).status, 200)
    assert.equal(indexWrites(box).length, 0)

    await ctx.app.store.flush()
    assert.equal(indexWrites(box).length, 1)
    const ids = (await indexOnBox(ctx)).photos.map((p) => p.id).sort()
    assert.deepEqual(ids, ['b', 'c', 'new'], 'the trashed photo is gone and the upload is in')
  } finally {
    await ctx.close()
  }
})

test('stopping the app sends an index that is still waiting', async () => {
  const { ctx, box, send } = await boot()
  try {
    await send('PATCH', '/api/admin/photos', { ids: ['a'], ops: [{ field: 'event', mode: 'set', value: 'last words' }] })
    assert.equal(indexWrites(box).length, 0)
    await ctx.app.close()
    assert.equal(indexWrites(box).length, 1, 'close() flushed it')
    assert.equal((await indexOnBox(ctx)).photos.find((p) => p.id === 'a').event, 'last words')
  } finally {
    await ctx.close()
  }
})

test('a failed upload of the index is noted in the log and never reaches the editor', async () => {
  const logs = []
  const dir = await tmpdir()
  try {
    const storage = counted(createLocalStorage(dir))
    storage.fail('writeText', Object.assign(new Error('x'), { code: 'storage_unreachable' }))
    const store = createStore({ storage, dataDir: dir, queue: createQueue(), log: (event) => logs.push(event) })
    store.saveBoxSoon()
    await store.flush() // does not throw
    assert.deepEqual(logs, [{ op: 'index', error: 'box_save_failed' }])
  } finally {
    await cleanup(dir)
  }
})

test('a store used without a queue saves to the box at once', async () => {
  const dir = await tmpdir()
  try {
    const storage = counted(createLocalStorage(dir))
    const store = createStore({ storage, dataDir: dir })
    store.saveBoxSoon()
    await store.flush()
    assert.equal(storage.calls.filter((c) => c.name === 'writeText').length, 1)
  } finally {
    await cleanup(dir)
  }
})

// How the editor's list is ordered and paged, and how a photo is downloaded.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, STRANGER, get, login, startApp } from './helpers.mjs'

const PHOTOS = [
  { name: 'ten', fields: { title: 'Photo 10', taken: '2026-01-03T10:00:00' } },
  { name: 'two', fields: { title: 'Photo 2', taken: '2026-01-02T10:00:00' } },
  { name: 'apple', fields: { title: 'apple' } }, // no date
  { name: 'zed', fields: { title: 'Zed', taken: '2026-01-04T10:00:00' } },
  { name: 'x-notitle', fields: { taken: '2026-01-01T10:00:00' } },
  { name: 'pub', fields: { title: 'Public', people: ['Luna'], taken: '2025-12-01T10:00:00' } },
  { name: 'priv', fields: { title: 'Private', people: ['Luna'], private: true, taken: '2025-11-01T10:00:00' } },
  { name: 'unl', fields: { title: 'Unlisted', unlisted: true, taken: '2025-10-01T10:00:00' } },
]
const PEOPLE = [{ name: 'Luna', discord: LUNA.id }]
const ORDERS = {
  newest: ['zed', 'ten', 'two', 'x-notitle', 'pub', 'priv', 'unl', 'apple'],
  oldest: ['unl', 'priv', 'pub', 'x-notitle', 'two', 'ten', 'zed', 'apple'],
  title: ['apple', 'two', 'ten', 'priv', 'pub', 'unl', 'x-notitle', 'zed'], // by title, or by id when there is none; "Photo 2" before "Photo 10"
}

let ctx
let admin
let luna
let stranger
before(async () => {
  ctx = await startApp({ photos: PHOTOS, people: PEOPLE })
  admin = (await login(ctx, ADMIN)).cookie
  luna = (await login(ctx, LUNA)).cookie
  stranger = (await login(ctx, STRANGER)).cookie
})
after(() => ctx.close())

// every page of a listing, followed through its cursors -> the ids in order
async function listAll(sort, limit = 3) {
  const ids = []
  let cursor = ''
  do {
    const res = await get(ctx, `/api/admin/photos?limit=${limit}&sort=${sort}${cursor ? `&cursor=${cursor}` : ''}`, { cookie: admin })
    assert.equal(res.status, 200)
    const page = await res.json()
    ids.push(...page.items.map((p) => p.id))
    cursor = page.next ?? ''
  } while (cursor)
  return ids
}

test('sort: the editor list comes newest first by default, and in the order asked for, whatever the page size', async () => {
  assert.deepEqual(await listAll('newest'), ORDERS.newest)
  assert.deepEqual(await listAll('oldest'), ORDERS.oldest, 'undated photos are last in both date orders')
  assert.deepEqual(await listAll('title'), ORDERS.title)
  assert.deepEqual(await listAll('title-desc'), [...ORDERS.title].reverse())
  assert.deepEqual(await listAll('nonsense'), ORDERS.newest, 'an unknown order is the default one')
  for (const sort of ['newest', 'oldest', 'title', 'title-desc']) assert.deepEqual(await listAll(sort, 1), await listAll(sort, 100), `${sort}: paging one at a time gives the same list`)
  const first = await (await get(ctx, '/api/admin/photos?sort=title', { cookie: admin })).json()
  assert.equal(first.total, PHOTOS.length)
  assert.equal((await get(ctx, '/api/admin/photos?cursor=%25%25', { cookie: admin })).status, 400, 'a damaged cursor is refused')
})

// ---- download ----------------------------------------------------------------------------------------------------------------------
const original = (name) => readFile(path.join(ctx.root, 'website', 'photos', 'original', `${name}.jpg`))
const download = (id, cookie) => get(ctx, `/api/photos/${id}/download`, { cookie })

test('download: the original file, exactly, for anyone who may see the photo', async () => {
  const res = await download('pub')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/jpeg')
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="pub.jpg"')
  assert.equal(res.headers.get('cache-control'), 'private, no-store')
  const bytes = Buffer.from(await res.arrayBuffer())
  assert.ok(bytes.equals(await original('pub')), 'the bytes of the original, with its metadata')
  assert.equal(Number(res.headers.get('content-length')), bytes.length)

  assert.equal((await download('unl')).status, 200, 'an unlisted photo downloads for anyone with its link')
  assert.equal((await download('unl', luna)).status, 200)
})

test('download: a private photo is the same 404 as one that does not exist, for everyone but the people it is for', async () => {
  const hidden = await download('priv')
  const missing = await download('nothing-here')
  assert.equal(hidden.status, 404)
  assert.equal(await hidden.text(), await missing.text())
  assert.equal((await download('priv', stranger)).status, 404)
  assert.equal((await download('priv', luna)).status, 200, 'Luna is in it')
  assert.equal((await download('priv', admin)).status, 200)
  assert.equal((await download('..%2Fsecret')).status, 404)
  assert.equal((await download('pub/extra')).status, 404)
})

test('download: temp copies are removed, and only a few come out of the box at once', async () => {
  await new Promise((resolve) => setTimeout(resolve, 200))
  assert.deepEqual(await readdir(path.join(ctx.data, 'tmp')).catch(() => []), [], 'nothing is left behind')

  const slow = await startApp({
    photos: [{ name: 'a', fields: { title: 'A' } }],
    wrapStorage: (storage) => ({ ...storage, get: async (...args) => { await new Promise((resolve) => setTimeout(resolve, 400)); return storage.get(...args) } }),
  })
  try {
    const statuses = await Promise.all([1, 2, 3, 4].map(async () => (await get(slow, '/api/photos/a/download')).status))
    assert.deepEqual(statuses.sort(), [200, 200, 200, 429], 'the fourth is told to come back (busy)')
    assert.equal((await get(slow, '/api/photos/a/download')).status, 200, 'and may, once the others are done')
  } finally {
    await slow.close()
  }
})

// ---- names ---------------------------------------------------------------------------------------------------------------------------
test('names: people are lowercase wherever they are read, whatever case the file or the registry has', async () => {
  const photos = (await (await get(ctx, '/api/photos')).json())
  assert.deepEqual(photos.people, [{ name: 'luna', count: 1 }], 'the filter list')
  assert.deepEqual(photos.photos.find((p) => p.id === 'pub').people, ['luna'])
  assert.deepEqual(ctx.app.registry.list(), [{ name: 'luna', discord: LUNA.id }])
  assert.equal(ctx.app.registry.personOf(LUNA.id), 'luna')
  assert.equal(ctx.app.store.get('priv').people[0], 'luna')
})

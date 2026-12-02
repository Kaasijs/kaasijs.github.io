// Unlisted photos (in no list, but open to anyone with the link) and favorites (what the home page shows), through the whole API.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, get, login, startApp } from './helpers.mjs'

const PHOTOS = [
  { name: 'a-fav', fields: { title: 'Favorite', favorite: true, taken: '2026-11-30T10:00:00' } },
  { name: 'b-plain', fields: { title: 'Plain', taken: '2026-11-29T10:00:00' } },
  { name: 'c-unlisted', fields: { title: 'Unlisted', unlisted: true, people: ['Luna'], taken: '2026-11-28T10:00:00' } },
  { name: 'd-private-fav', fields: { title: 'Private favorite', private: true, favorite: true, taken: '2026-11-27T10:00:00' } },
]

let ctx
let cookies
before(async () => {
  ctx = await startApp({ photos: PHOTOS, people: [{ name: 'Luna', discord: LUNA.id }] })
  cookies = { luna: (await login(ctx, LUNA)).cookie, admin: (await login(ctx, ADMIN)).cookie }
})
after(() => ctx.close())

const list = async (cookie, query = '') => (await get(ctx, `/api/photos${query}`, { cookie })).json()
const ids = (body) => body.photos.map((photo) => photo.id)

test('an unlisted photo is in no list for anyone, admins and the people in it included', async () => {
  for (const cookie of [undefined, cookies.luna]) {
    const body = await list(cookie)
    assert.equal(ids(body).includes('c-unlisted'), false)
    assert.equal(body.total, ids(body).length)
    assert.deepEqual(body.people, [], 'Luna is only in the unlisted photo, so she is not a filter either')
  }
  assert.deepEqual(ids(await list(cookies.admin)), ['a-fav', 'b-plain', 'd-private-fav'])
})

test('an unlisted image is served to anyone who has its address', async () => {
  const res = await get(ctx, '/img/c-unlisted-480.webp')
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/webp')
})

test('one photo by its id: unlisted opens for anyone, and a private one answers like one that does not exist', async () => {
  const open = await get(ctx, '/api/photos/c-unlisted')
  assert.equal(open.status, 200)
  const { photo } = await open.json()
  assert.deepEqual([photo.id, photo.title, photo.unlisted], ['c-unlisted', 'Unlisted', true])
  assert.equal((await get(ctx, '/api/photos/a-fav')).status, 200)

  const hidden = await get(ctx, '/api/photos/d-private-fav')
  const missing = await get(ctx, '/api/photos/nothing-here')
  assert.equal(hidden.status, 404)
  assert.equal(await hidden.text(), await missing.text(), 'the answer reveals nothing about which photos exist')
  assert.equal((await get(ctx, '/api/photos/d-private-fav', { cookie: cookies.luna })).status, 404, 'Luna is not in it')
  assert.equal((await get(ctx, '/api/photos/d-private-fav', { cookie: cookies.admin })).status, 200)
  assert.equal((await get(ctx, '/api/photos/..%2Fsecret')).status, 404)
})

test('?favorite=1 lists only favorites, and still only the ones this visitor may see', async () => {
  const anon = await list(undefined, '?favorite=1')
  assert.deepEqual(ids(anon), ['a-fav'])
  assert.equal(anon.total, 1)
  assert.equal(anon.photos[0].favorite, true)
  assert.deepEqual(ids(await list(cookies.admin, '?favorite=1')), ['a-fav'], 'a private photo is not a favorite, not even for admins')
  assert.deepEqual(ids(await list(undefined, '?favorite=1&limit=5')), ['a-fav'])
})

test('the cached answer for favorites is not reused for the full list', async () => {
  const etagOf = async (query) => (await get(ctx, `/api/photos${query}`)).headers.get('etag')
  assert.notEqual(await etagOf(''), await etagOf('?favorite=1'))
})

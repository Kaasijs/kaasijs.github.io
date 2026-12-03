// The member scope: a signed-in registry person opens the editor, but only sees the photos they are in and may only change their
// visibility. Everything else about the admin API stays admin only.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, MOCHI, STRANGER, login, startApp } from './helpers.mjs'

const PHOTOS = [
  { name: 'pub-luna', fields: { title: 'Luna public', people: ['Luna'], taken: '2026-03-03T10:00:00' } },
  { name: 'priv-luna', fields: { title: 'Luna private', people: ['Luna', 'Mochi'], private: true, taken: '2026-03-02T10:00:00' } },
  { name: 'unl-luna', fields: { title: 'Luna unlisted', people: ['Luna'], unlisted: true, taken: '2026-03-01T10:00:00' } },
  { name: 'priv-mochi', fields: { title: 'Mochi secret', people: ['Mochi'], private: true, taken: '2026-02-01T10:00:00' } },
  { name: 'pub-nobody', fields: { title: 'Nobody public', taken: '2026-01-01T10:00:00' } },
]
const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }]
const MINE = ['pub-luna', 'priv-luna', 'unl-luna']

let ctx
let cookie
before(async () => {
  ctx = await startApp({ photos: PHOTOS, people: PEOPLE, access: { 'priv-mochi': ['Luna'] }, writeToBox: true })
  cookie = { admin: (await login(ctx, ADMIN)).cookie, luna: (await login(ctx, LUNA)).cookie, stranger: (await login(ctx, STRANGER)).cookie }
})
after(() => ctx.close())

const call = (method, pathname, { who, body, origin = ctx.origin } = {}) =>
  fetch(`${ctx.url}${pathname}`, {
    method,
    headers: { Origin: origin, ...(who ? { Cookie: cookie[who] } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
const list = async (query, who = 'luna') => (await call('GET', `/api/admin/photos${query}`, { who })).json()
const visibility = (ids, value, who = 'luna', dryRun = true) => call('PATCH', '/api/admin/photos', { who, body: { ids, ops: [{ field: 'visibility', mode: 'set', value }], dryRun } })

test('the list holds only the photos the member is in (private ones included), whatever the filters, order, page size or cursor', async () => {
  const all = await list('')
  assert.deepEqual(all.items.map((p) => p.id).sort(), [...MINE].sort())
  assert.equal(all.total, 3)
  assert.ok(all.items.every((p) => !('access' in p)), 'who else may see a photo is not for a member')
  assert.deepEqual((await list('?q=secret')).items, [], 'a search cannot reach the others')
  assert.deepEqual((await list('?q=Mochi')).items.map((p) => p.id), ['priv-luna'])
  assert.deepEqual((await list('?person=mochi')).items.map((p) => p.id).sort(), [...MINE].sort(), 'the person filter is ignored')
  assert.deepEqual((await list('?visibility=private')).items.map((p) => p.id), ['priv-luna'])
  assert.equal((await list('?visibility=private')).total, 1)

  for (const sort of ['newest', 'oldest', 'title', 'title-desc']) {
    const ids = []
    let cursor = ''
    do {
      const page = await list(`?limit=1&sort=${sort}${cursor ? `&cursor=${cursor}` : ''}`)
      ids.push(...page.items.map((p) => p.id))
      assert.equal(page.total, 3, 'the total never counts the others')
      cursor = page.next ?? ''
    } while (cursor)
    assert.deepEqual([...ids].sort(), [...MINE].sort(), sort)
  }
  const admin = await (await call('GET', '/api/admin/photos', { who: 'admin' })).json()
  assert.equal(admin.total, PHOTOS.length)
  assert.ok(admin.items.every((p) => 'access' in p), 'an admin still sees everything')
})

test('one photo: not there and not yours are the same 404', async () => {
  const missing = await call('GET', '/api/admin/photos/nothing-here', { who: 'luna' })
  const other = await call('GET', '/api/admin/photos/priv-mochi', { who: 'luna' })
  const unrelated = await call('GET', '/api/admin/photos/pub-nobody', { who: 'luna' })
  assert.equal(missing.status, 404)
  for (const res of [other, unrelated]) {
    assert.equal(res.status, 404)
    assert.equal(await res.text(), await (await call('GET', '/api/admin/photos/nothing-here', { who: 'luna' })).text())
  }
  assert.equal((await call('GET', '/api/admin/photos/..%2Fsecret', { who: 'luna' })).status, 404)
  const mine = await call('GET', '/api/admin/photos/priv-luna', { who: 'luna' })
  assert.equal(mine.status, 200)
  assert.ok(!('access' in (await mine.json()).photo))
  assert.deepEqual((await (await call('GET', '/api/admin/photos/priv-mochi', { who: 'admin' })).json()).photo.access, ['luna'])
  assert.equal((await call('GET', '/api/admin/photos/pub-luna', { who: 'stranger' })).status, 403)
  assert.equal((await call('GET', '/api/admin/photos/pub-luna')).status, 401)
})

test('a member may change the visibility of their photos and nothing else', async () => {
  const dry = await (await visibility(['pub-luna', 'priv-mochi', 'nothing-here'], 'private')).json()
  assert.deepEqual(dry.results.map((r) => [r.id, r.status, r.error]), [['pub-luna', 'ok', undefined], ['priv-mochi', 'error', 'not_found'], ['nothing-here', 'error', 'not_found']], 'a photo that is not theirs answers like one that does not exist')

  for (const ops of [
    [{ field: 'title', mode: 'set', value: 'x' }],
    [{ field: 'favorite', mode: 'set', value: true }],
    [{ field: 'people', mode: 'add', value: ['rooni'] }],
    [{ field: 'access', mode: 'add', value: ['rooni'] }],
    [{ field: 'visibility', mode: 'set', value: 'public' }, { field: 'description', mode: 'set', value: 'x' }],
    [{ field: 'nonsense', mode: 'set', value: 'x' }],
  ]) {
    const res = await call('PATCH', '/api/admin/photos', { who: 'luna', body: { ids: ['pub-luna', 'priv-mochi'], ops, dryRun: true } })
    assert.equal(res.status, 403, JSON.stringify(ops))
    assert.deepEqual(await res.json(), { error: 'forbidden' }, 'decided before any photo is looked at, so it says nothing about them')
  }
  assert.equal((await call('PATCH', '/api/admin/photos', { who: 'luna', body: { ids: ['pub-luna'] } })).status, 403)

  const done = await (await visibility(['unl-luna', 'priv-mochi'], 'public', 'luna', false)).json()
  assert.deepEqual(done.results.map((r) => [r.id, r.status]), [['unl-luna', 'ok'], ['priv-mochi', 'error']])
  assert.equal(ctx.app.store.get('unl-luna').unlisted, false, 'it went through')
  assert.equal(ctx.app.store.get('priv-mochi').private, true, 'the other photo was not touched')
  assert.equal((await visibility(['unl-luna'], 'public', 'stranger')).status, 403)
  assert.equal((await call('PATCH', '/api/admin/photos', { body: {} })).status, 401)
  assert.equal((await call('PATCH', '/api/admin/photos', { who: 'luna', body: { ids: ['pub-luna'], ops: [{ field: 'visibility', mode: 'set', value: 'private' }] }, origin: 'https://evil.example' })).status, 403)
})

test('everything else stays admin only: duplicates, people, scans, uploads, trash, avatars', async () => {
  const refused = [
    ['GET', '/api/admin/photos?duplicates=1'],
    ['GET', '/api/admin/people'],
    ['PUT', '/api/admin/people', { name: 'luna', discord: LUNA.id }],
    ['GET', '/api/admin/sync'],
    ['POST', '/api/admin/sync', {}],
    ['POST', '/api/admin/trash', { ids: ['pub-luna'] }],
  ]
  for (const [method, pathname, body] of refused) {
    const res = await call(method, pathname, { who: 'luna', body })
    assert.equal(res.status, 403, `${method} ${pathname}`)
    assert.deepEqual(await res.json(), { error: 'forbidden' })
  }
  const upload = await fetch(`${ctx.url}/api/admin/upload?name=x.jpg`, { method: 'POST', headers: { Origin: ctx.origin, Cookie: cookie.luna, 'Content-Type': 'image/jpeg' }, body: Buffer.from('x') })
  assert.equal(upload.status, 403)
  assert.ok(ctx.app.store.get('pub-luna'), 'nothing was trashed')
})

test('a signed-in user the registry does not know is refused everywhere in /api/admin', async () => {
  const everything = [
    ['GET', '/api/admin/photos'], ['GET', '/api/admin/photos/pub-luna'], ['GET', '/api/admin/people'], ['GET', '/api/admin/sync'],
    ['PATCH', '/api/admin/photos', { ids: ['pub-luna'], ops: [{ field: 'visibility', mode: 'set', value: 'private' }] }],
    ['PUT', '/api/admin/people', { name: 'x' }], ['POST', '/api/admin/sync', {}], ['POST', '/api/admin/trash', { ids: ['pub-luna'] }],
    ['PUT', '/api/admin/cards/luna', { tagline: 'x' }], ['POST', '/api/admin/cards/luna/avatar/remove', {}],
  ]
  for (const [method, pathname, body] of everything) assert.equal((await call(method, pathname, { who: 'stranger', body })).status, 403, `${method} ${pathname}`)
})

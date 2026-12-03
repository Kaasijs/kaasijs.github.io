// The admin API over HTTP: who may call it, how it must be called, and that it does what the editor needs.
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, MOCHI, STRANGER, addPhoto, get, login, startApp } from './helpers.mjs'

const PHOTOS = [
  { name: 'a-public', fields: { title: 'Public one', people: ['Luna'], tags: ['EF30'], city: 'Hamburg', country: 'Germany', taken: '2026-11-30T10:00:00' } },
  { name: 'b-private-luna', fields: { title: 'Private Luna', people: ['Luna'], private: true, taken: '2026-11-29T10:00:00' } },
  { name: 'c-private-mochi', fields: { title: 'Private Mochi', people: ['Mochi'], private: true, taken: '2026-11-28T10:00:00' } },
  { name: 'd-private-granted', fields: { title: 'Private granted', people: ['Rooni'], private: true, taken: '2026-11-27T10:00:00' } },
  { name: 'e-private-nobody', fields: { title: 'Private nobody', private: true, taken: '2026-11-26T10:00:00' } },
  { name: 'f-public-nova', fields: { title: 'Nova', people: ['Nova'], taken: '2026-11-25T10:00:00' } },
]
const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }, { name: 'Rooni' }]
const ACCESS = { 'd-private-granted': ['Mochi'] }
const ALL = PHOTOS.map((p) => p.name)

let ctx
let cookies
before(async () => {
  ctx = await startApp({ photos: PHOTOS, people: PEOPLE, access: ACCESS, writeToBox: true })
  cookies = { admin: (await login(ctx, ADMIN)).cookie, luna: (await login(ctx, LUNA)).cookie, stranger: (await login(ctx, STRANGER)).cookie }
})
after(() => ctx.close())

// a request the way our own website makes it: its Origin, JSON in and out
const call = (c, method, pathname, { cookie, body, headers = {}, origin = c.origin, raw } = {}) =>
  fetch(`${c.url}${pathname}`, {
    method,
    redirect: 'manual',
    headers: { ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(body !== undefined || raw !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  })
const json = async (res) => res.json()

// ---- who may call it ---------------------------------------------------------------------------------------------------------------
const ROUTES = [
  ['GET', '/api/admin/photos'],
  ['GET', '/api/admin/people'],
  ['GET', '/api/admin/sync'],
  ['PATCH', '/api/admin/photos', { ids: ['a-public'], ops: [{ field: 'title', mode: 'set', value: 'x' }], dryRun: true }],
  ['PUT', '/api/admin/people', { name: 'Someone' }],
  ['POST', '/api/admin/sync', {}],
]
test('admin routes: signed out is 401, signed in but not an admin is 403, for every route', async () => {
  for (const [method, pathname, body] of ROUTES) {
    const anonymous = await call(ctx, method, pathname, { body })
    assert.equal(anonymous.status, 401, `${method} ${pathname}`)
    assert.deepEqual(await json(anonymous), { error: 'sign_in' })
    for (const who of method === 'GET' && pathname === '/api/admin/photos' ? ['stranger'] : ['luna', 'stranger']) { // the editor's list is open to a registry person (member.test.mjs), the rest is not
      const res = await call(ctx, method, pathname, { cookie: cookies[who], body })
      assert.equal(res.status, 403, `${who}: ${method} ${pathname}`)
      assert.deepEqual(await json(res), { error: 'forbidden' })
    }
  }
})

test('admin routes: the check comes before anything else, so a signed-out visitor learns nothing from the answer', async () => {
  const bad = await call(ctx, 'PATCH', '/api/admin/photos', { raw: '{ not json', origin: null })
  assert.equal(bad.status, 401)
  const huge = await call(ctx, 'PATCH', '/api/admin/photos', { raw: JSON.stringify({ ids: ['x'.repeat(100_000)] }) })
  assert.equal(huge.status, 401, 'not even the size is looked at')
})

test('admin routes: changes must come from our own website, as JSON, and small', async () => {
  const body = { ids: ['a-public'], ops: [{ field: 'title', mode: 'set', value: 'Public one' }], dryRun: true }
  const as = (extra) => call(ctx, 'PATCH', '/api/admin/photos', { cookie: cookies.admin, body, ...extra })
  assert.equal((await as({})).status, 200)
  assert.equal((await as({ origin: null })).status, 403, 'no Origin')
  assert.equal((await as({ origin: 'https://evil.example' })).status, 403)
  assert.equal((await as({ origin: `${ctx.origin}.evil.example` })).status, 403)
  assert.equal((await as({ headers: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403)
  assert.equal((await as({ headers: { 'Sec-Fetch-Site': 'same-site' } })).status, 200, 'the website next to the API')
  assert.equal((await as({ headers: { 'Sec-Fetch-Site': 'same-origin' } })).status, 200)
  assert.equal((await as({ headers: { 'Content-Type': 'text/plain' } })).status, 415)
  assert.equal((await as({ headers: { 'Content-Type': 'application/x-www-form-urlencoded' } })).status, 415)
  const noType = await fetch(`${ctx.url}/api/admin/photos`, { method: 'PATCH', headers: { Origin: ctx.origin, Cookie: cookies.admin }, body: JSON.stringify(body) })
  assert.equal(noType.status, 415)
  assert.equal((await as({ body: undefined, raw: '{ nope' })).status, 400)
  assert.deepEqual(await json(await as({ body: undefined, raw: '[1,2]' })), { error: 'bad_json' })
  assert.deepEqual(await json(await as({ body: undefined, raw: 'null' })), { error: 'bad_json' })
  const big = await as({ body: undefined, raw: JSON.stringify({ ids: ['a'], pad: 'x'.repeat(70 * 1024) }) })
  assert.equal(big.status, 413)
  for (const [method, pathname] of [['PUT', '/api/admin/people'], ['POST', '/api/admin/sync']]) {
    assert.equal((await call(ctx, method, pathname, { cookie: cookies.admin, body: {}, origin: null })).status, 403, `${method} ${pathname} without Origin`)
    assert.equal((await call(ctx, method, pathname, { cookie: cookies.admin, raw: undefined, body: undefined })).status, 415, `${method} ${pathname} without JSON`)
  }
})

test('admin answers are never cached, and say they depend on the cookie', async () => {
  for (const pathname of ['/api/admin/photos', '/api/admin/people', '/api/admin/sync']) {
    const res = await call(ctx, 'GET', pathname, { cookie: cookies.admin })
    assert.equal(res.headers.get('cache-control'), 'no-store', pathname)
    assert.equal(res.headers.get('access-control-allow-origin'), ctx.origin)
    assert.equal(res.headers.get('access-control-allow-credentials'), 'true')
  }
  assert.match((await call(ctx, 'GET', '/api/admin/photos', { cookie: cookies.admin })).headers.get('vary'), /Cookie/)
})

// ---- the list ----------------------------------------------------------------------------------------------------------------------
const list = async (query = '', cookie = cookies.admin) => {
  const res = await call(ctx, 'GET', `/api/admin/photos${query}`, { cookie })
  assert.equal(res.status, 200, query)
  return json(res)
}
const ids = (body) => body.items.map((item) => item.id)

test('list: every photo, private ones too, as the editor needs it', async () => {
  const body = await list()
  assert.deepEqual(ids(body), ALL)
  assert.equal(body.total, 6)
  assert.equal(body.next, null)
  const [first, , , granted] = body.items
  assert.deepEqual(Object.keys(first).sort(), ['access', 'camera', 'city', 'copyright', 'country', 'description', 'event', 'favorite', 'file', 'h', 'id', 'large', 'lens', 'medium', 'people', 'photographer', 'settings', 'size', 'status', 'tags', 'taken', 'thumb', 'title', 'visibility', 'w'])
  assert.deepEqual([first.title, first.city, first.country, first.visibility, first.access, first.status, first.file], ['Public one', 'Hamburg', 'Germany', 'public', [], 'ok', 'a-public.jpg'])
  assert.deepEqual([granted.visibility, granted.access, granted.people], ['private', ['mochi'], ['rooni']])
  assert.equal(first.thumb, `${ctx.url}/img/a-public-480.webp`)
})

test('list: pages follow each other without gaps or repeats, and the last one says so', async () => {
  const seen = []
  let cursor = null
  let pages = 0
  do {
    const body = await list(`?limit=2${cursor ? `&cursor=${cursor}` : ''}`)
    seen.push(...ids(body))
    cursor = body.next
    pages++
    assert.equal(body.total, 6)
    assert.ok(pages <= 3)
  } while (cursor)
  assert.deepEqual(seen, ALL)
  assert.equal(pages, 3)
  assert.equal((await list('?limit=6')).next, null, 'a page that holds the rest has no next')
  assert.equal((await list('?limit=5')).next !== null, true)
  assert.equal((await list('?limit=0')).items.length, 6, 'a bad limit means the default')
  assert.equal((await list('?limit=99999')).items.length, 6, 'and a big one is capped, not refused')
})

test('list: a page keeps its place when photos come and go between requests', async () => {
  const first = await list('?limit=2')
  assert.deepEqual(ids(first), ['a-public', 'b-private-luna'])
  const c = await startApp({ photos: PHOTOS.slice(0, 4), writeToBox: true })
  try {
    const cookie = (await login(c, ADMIN)).cookie
    const one = await (await call(c, 'GET', '/api/admin/photos?limit=2', { cookie })).json()
    await addPhoto(c.root, c.metadata, 'a0-brand-new', { title: 'newest', taken: '2027-01-01T10:00:00' }) // lands before the page already seen
    await c.app.sync.run()
    const two = await (await call(c, 'GET', `/api/admin/photos?limit=2&cursor=${one.next}`, { cookie })).json()
    assert.deepEqual(two.items.map((i) => i.id), ['c-private-mochi', 'd-private-granted'], 'the next page starts after the last photo seen, not at position 2')
  } finally {
    await c.close()
  }
})

test('list: filters', async () => {
  assert.deepEqual(ids(await list('?q=luna')), ['a-public', 'b-private-luna'])
  assert.deepEqual(ids(await list('?q=PRIVATE%20granted')), ['d-private-granted'], 'every word must match, in any case')
  assert.deepEqual(ids(await list('?q=hamburg%20ef30')), ['a-public'], 'place and keyword')
  assert.deepEqual(ids(await list('?q=2026-11')), ALL, 'the month')
  assert.deepEqual(ids(await list('?q=nothing-like-this')), [])
  assert.deepEqual(ids(await list('?person=mochi')), ['c-private-mochi'])
  assert.deepEqual(ids(await list('?visibility=private')), ALL.filter((n) => n.includes('private')))
  assert.deepEqual(ids(await list('?visibility=public')), ['a-public', 'f-public-nova'])
  assert.deepEqual(ids(await list('?incomplete=1')), ['e-private-nobody'], 'nobody is in it')
  assert.deepEqual(ids(await list('?q=luna&visibility=private')), ['b-private-luna'])
  const filtered = await list('?visibility=private&limit=2')
  assert.equal(filtered.total, 4, 'the total counts what matches, not what the page holds')
  assert.equal(filtered.items.length, 2)
  assert.equal((await list(`?q=${'x'.repeat(5000)}`)).total, 0, 'a long search is cut short, not an error')
})

test('list: a cursor that is not ours is a 400', async () => {
  for (const cursor of ['nonsense', 'e30', Buffer.from('[1]').toString('base64url'), Buffer.from(JSON.stringify({ t: 5, i: 'x' })).toString('base64url')]) {
    const res = await call(ctx, 'GET', `/api/admin/photos?cursor=${cursor}`, { cookie: cookies.admin })
    assert.equal(res.status, 400, cursor)
    assert.deepEqual(await json(res), { error: 'bad_cursor' })
  }
})

// ---- bulk edits --------------------------------------------------------------------------------------------------------------------
test('PATCH: a dry run, then the real thing, for three photos', async () => {
  const c = await startApp({ photos: PHOTOS, people: PEOPLE, access: ACCESS, writeToBox: true })
  try {
    const cookie = (await login(c, ADMIN)).cookie
    const body = { ids: ['a-public', 'b-private-luna', 'f-public-nova'], ops: [{ field: 'people', mode: 'add', value: ['Rooni'] }, { field: 'visibility', mode: 'set', value: 'private' }] }

    const preview = await json(await call(c, 'PATCH', '/api/admin/photos', { cookie, body: { ...body, dryRun: true } }))
    assert.equal(preview.dryRun, true)
    assert.deepEqual(preview.summary, { ok: 3, unchanged: 0, failed: 0 })
    assert.deepEqual(preview.results[1].changes, [{ field: 'people', before: ['luna'], after: ['luna', 'rooni'] }], 'b is already private: only the person is new')
    assert.deepEqual(Object.keys(preview.results[0]).sort(), ['changes', 'id', 'status'], 'nothing internal leaks into the answer')
    assert.equal((await (await call(c, 'GET', '/api/admin/photos?visibility=private', { cookie })).json()).total, 4, 'nothing happened yet')

    const done = await json(await call(c, 'PATCH', '/api/admin/photos', { cookie, body }))
    assert.equal(done.dryRun, false)
    assert.deepEqual(done.summary, { ok: 3, unchanged: 0, failed: 0 })
    const after = await (await call(c, 'GET', '/api/admin/photos?visibility=private', { cookie })).json()
    assert.equal(after.total, 6, 'a and f joined b, c, d and e: all six are private now')
  } finally {
    await c.close()
  }
})

test('PATCH: what the editor sends is checked and answered with a reason', async () => {
  const send = (body) => call(ctx, 'PATCH', '/api/admin/photos', { cookie: cookies.admin, body })
  const refused = async (body, code) => {
    const res = await send(body)
    assert.equal(res.status, 400, JSON.stringify(body))
    assert.deepEqual(await json(res), { error: code })
  }
  const ok = [{ field: 'title', mode: 'set', value: 'x' }]
  await refused({}, 'no_ids')
  await refused({ ids: [], ops: ok }, 'no_ids')
  await refused({ ids: Array.from({ length: 26 }, (_, i) => `p${i}`), ops: ok }, 'too_many_ids')
  await refused({ ids: ['../etc'], ops: ok }, 'bad_id')
  await refused({ ids: ['a-public'] }, 'no_ops')
  await refused({ ids: ['a-public'], ops: [{ field: 'camera', mode: 'set', value: 'x' }] }, 'unknown_field')
  await refused({ ids: ['a-public'], ops: [{ field: 'title', mode: 'add', value: 'x' }] }, 'bad_mode')
  await refused({ ids: ['a-public'], ops: [{ field: 'tags', mode: 'add', value: ['Private'] }] }, 'reserved_keyword')
  await refused({ ids: ['a-public'], ops: [{ field: 'taken', mode: 'set', value: '31 Nov' }] }, 'invalid_date')
  const unknown = await json(await send({ ids: ['nope'], ops: ok, dryRun: true }))
  assert.deepEqual(unknown.results, [{ id: 'nope', status: 'error', changes: [], error: 'not_found' }])
})

test('PATCH: while writes are off a preview works and a real edit says so', async () => {
  const c = await startApp({ photos: PHOTOS.slice(0, 2), people: PEOPLE, writeToBox: false })
  try {
    const cookie = (await login(c, ADMIN)).cookie
    const body = { ids: ['a-public'], ops: [{ field: 'title', mode: 'set', value: 'New' }] }
    assert.equal((await call(c, 'PATCH', '/api/admin/photos', { cookie, body: { ...body, dryRun: true } })).status, 200)
    const real = await call(c, 'PATCH', '/api/admin/photos', { cookie, body })
    assert.equal(real.status, 503)
    assert.deepEqual(await json(real), { error: 'read_only' })
    assert.equal((await (await call(c, 'PUT', '/api/admin/people', { cookie, body: { name: 'Zed' } })).json()).error, 'read_only')
  } finally {
    await c.close()
  }
})

// ---- people ------------------------------------------------------------------------------------------------------------------------
test('people: the registry and every name found in photos, with how many photos', async () => {
  const body = await json(await call(ctx, 'GET', '/api/admin/people', { cookie: cookies.admin }))
  assert.deepEqual(body.people, [
    { name: 'luna', discord: LUNA.id, photos: 2, registered: true },
    { name: 'mochi', discord: MOCHI.id, photos: 1, registered: true },
    { name: 'nova', photos: 1, registered: false },
    { name: 'rooni', photos: 1, registered: true },
  ])
})

test('people: adding someone, setting their Discord ID, clearing it', async () => {
  const c = await startApp({ photos: PHOTOS, people: PEOPLE, access: ACCESS, writeToBox: true })
  try {
    const cookie = (await login(c, ADMIN)).cookie
    const put = (body) => call(c, 'PUT', '/api/admin/people', { cookie, body })
    const added = await json(await put({ name: '  Zed  ', discord: '777777777777777777' }))
    assert.deepEqual(added, { person: { name: 'zed', discord: '777777777777777777', photos: 0, registered: true } })
    const nova = await json(await put({ name: 'nova' })) // seen in a photo: the registry keeps the spelling it is given first
    assert.deepEqual(nova.person, { name: 'nova', photos: 1, registered: true })
    const file = path.join(c.root, 'photos', 'meta', 'people.json')
    assert.deepEqual(JSON.parse(await readFile(file, 'utf8')).map((p) => p.name), ['luna', 'mochi', 'nova', 'rooni', 'zed'])
    const cleared = await json(await put({ name: 'ZED', discord: null }))
    assert.deepEqual(cleared.person, { name: 'zed', photos: 0, registered: true }, 'same person, same name, no ID')

    // a Discord ID becomes someone at once: Stranger is Rooni, and Rooni is tagged in a private photo
    const stranger = (await login(c, STRANGER)).cookie
    const visible = async () => (await (await get(c, '/api/photos', { cookie: stranger })).json()).photos.map((p) => p.id)
    assert.deepEqual(await visible(), ['a-public', 'f-public-nova'])
    await put({ name: 'Rooni', discord: STRANGER.id })
    assert.deepEqual(await visible(), ['a-public', 'd-private-granted', 'f-public-nova'])
    await put({ name: 'Rooni', discord: '' })
    assert.deepEqual(await visible(), ['a-public', 'f-public-nova'])
  } finally {
    await c.close()
  }
})

test('people: names and IDs are checked', async () => {
  const send = (body) => call(ctx, 'PUT', '/api/admin/people', { cookie: cookies.admin, body })
  const refused = async (body, code) => {
    const res = await send(body)
    assert.equal(res.status, 400, JSON.stringify(body))
    assert.deepEqual(await json(res), { error: code })
  }
  await refused({}, 'bad_name')
  await refused({ name: '   ' }, 'bad_name')
  await refused({ name: 'x'.repeat(101) }, 'too_long')
  await refused({ name: 'Zed', discord: 'luna' }, 'bad_discord_id')
  await refused({ name: 'Zed', discord: '123' }, 'bad_discord_id')
  await refused({ name: 'Zed', discord: '1'.repeat(30) }, 'bad_discord_id')
  await refused({ name: 'Zed', discord: '12345678901234567x' }, 'bad_discord_id')
})

// ---- scanning ----------------------------------------------------------------------------------------------------------------------
test('sync: the editor can start a scan and ask how it is going', async () => {
  const c = await startApp({ photos: PHOTOS.slice(0, 2), writeToBox: true })
  try {
    const cookie = (await login(c, ADMIN)).cookie
    const idle = await json(await call(c, 'GET', '/api/admin/sync', { cookie }))
    assert.deepEqual(Object.keys(idle).sort(), ['done', 'errors', 'finishedAt', 'problems', 'queued', 'skipped', 'startedAt', 'state', 'total'])
    assert.equal(idle.state, 'idle')

    await addPhoto(c.root, c.metadata, 'g-added-later', { title: 'later', taken: '2026-10-01T10:00:00' })
    await writeFile(path.join(c.root, 'photos', 'originals', 'bad name.jpg'), 'x')
    const started = await call(c, 'POST', '/api/admin/sync', { cookie, body: {} })
    assert.equal(started.status, 202)
    assert.ok(['running', 'idle'].includes((await json(started)).state))
    await c.app.sync.run() // joins the scan that is going
    const done = await json(await call(c, 'GET', '/api/admin/sync', { cookie }))
    assert.equal(done.state, 'idle')
    assert.equal(done.total, 1)
    assert.deepEqual(done.problems, [{ name: 'bad name.jpg', reason: 'unsafe_name' }])
    assert.deepEqual(ids(await (await call(c, 'GET', '/api/admin/photos', { cookie })).json()), ['a-public', 'b-private-luna', 'g-added-later'])
  } finally {
    await c.close()
  }
})

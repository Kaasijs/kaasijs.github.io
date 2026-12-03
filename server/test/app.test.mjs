// The whole API in-process: a local folder as the box, a mock Discord, real exiftool and sharp. This is what proves who sees what.
import assert from 'node:assert/strict'
import { readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { seal } from '../auth/session.mjs'
import { StorageError } from '../errors.mjs'
import { ADMIN, LUNA, MOCHI, STRANGER, cookiesOf, counted, get, login, startApp, writeJson, writePeople } from './helpers.mjs'

const PHOTOS = [
  { name: 'a-public', fields: { title: 'Public one', people: ['Luna'], tags: ['EF30'], city: 'Hamburg', country: 'Germany', taken: '2026-11-30T10:00:00' } },
  { name: 'b-private-luna', fields: { title: 'Private Luna', people: ['Luna'], private: true, taken: '2026-11-29T10:00:00' } },
  { name: 'c-private-mochi', fields: { title: 'Private Mochi', people: ['Mochi'], private: true, taken: '2026-11-28T10:00:00' } },
  { name: 'd-private-granted', fields: { title: 'Private granted', people: ['Rooni'], private: true, taken: '2026-11-27T10:00:00' } },
  { name: 'e-private-nobody', fields: { title: 'Private nobody', private: true, taken: '2026-11-26T10:00:00' } },
]
const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }, { name: 'Rooni' }]
const ACCESS = { 'd-private-granted': ['Mochi'] }
const ALL = ['a-public', 'b-private-luna', 'c-private-mochi', 'd-private-granted', 'e-private-nobody']

let ctx
let cookies
before(async () => {
  ctx = await startApp({ photos: PHOTOS, people: PEOPLE, access: ACCESS })
  cookies = {
    luna: (await login(ctx, LUNA)).cookie,
    mochi: (await login(ctx, MOCHI)).cookie,
    stranger: (await login(ctx, STRANGER)).cookie,
    admin: (await login(ctx, ADMIN)).cookie,
  }
})
after(() => ctx.close())

const list = async (cookie, query = '') => {
  const res = await get(ctx, `/api/photos${query}`, { cookie })
  assert.equal(res.status, 200)
  return res.json()
}
const ids = (body) => body.photos.map((photo) => photo.id)

// ---- who sees which photos ---------------------------------------------------------------------------------------------------
test('anonymous visitors get the public photos and learn nothing about the private ones', async () => {
  const res = await get(ctx, '/api/photos')
  const text = await res.text()
  const body = JSON.parse(text)
  assert.deepEqual(ids(body), ['a-public'])
  assert.equal(body.total, 1)
  assert.equal(body.viewer, null)
  assert.deepEqual(body.people, [{ name: 'luna', count: 1 }], 'Mochi and Rooni only appear in private photos, so they are not listed')
  assert.doesNotMatch(text, /private|Mochi|Rooni|e-private|"private"/i)
  assert.equal(body.photos[0].private, undefined)
})

test('the list says it must be asked again, and which cookies and origins it depends on', async () => {
  const res = await get(ctx, '/api/photos', { headers: { Origin: ctx.origin } })
  assert.equal(res.headers.get('cache-control'), 'private, no-cache')
  assert.match(res.headers.get('vary'), /Cookie/)
  assert.match(res.headers.get('vary'), /Origin/)
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
  const etag = res.headers.get('etag')
  assert.match(etag, /^W\/"/)
  const again = await get(ctx, '/api/photos', { headers: { 'If-None-Match': etag } })
  assert.equal(again.status, 304)
  assert.equal(await again.text(), '')
})

test('a person in a private photo sees it, and only the ones they are in', async () => {
  const body = await list(cookies.luna)
  assert.deepEqual(ids(body), ['a-public', 'b-private-luna'], 'newest first')
  assert.deepEqual(body.photos.map((p) => p.private), [undefined, true])
  assert.deepEqual(body.viewer, { name: 'luna', person: 'luna', admin: false })
  assert.deepEqual(body.people, [{ name: 'luna', count: 2 }])
})

test('explicit access works like being tagged', async () => {
  const body = await list(cookies.mochi)
  assert.deepEqual(ids(body), ['a-public', 'c-private-mochi', 'd-private-granted'])
  assert.deepEqual(body.people.map((p) => p.name), ['luna', 'mochi', 'rooni'])
})

test('anyone can sign in, but being signed in alone shows nothing private', async () => {
  const body = await list(cookies.stranger)
  assert.deepEqual(ids(body), ['a-public'])
  assert.deepEqual(body.viewer, { name: 'stranger', person: '', admin: false })
})

test('admins see everything', async () => {
  const body = await list(cookies.admin)
  assert.deepEqual(ids(body), ALL)
  assert.equal(body.viewer.admin, true)
})

test('?limit gives the newest few, with the full total', async () => {
  const body = await list(cookies.admin, '?limit=2')
  assert.deepEqual(ids(body), ALL.slice(0, 2))
  assert.equal(body.total, 5)
  assert.equal((await list(undefined, '?limit=0')).photos.length, 1, 'a limit below 1 means no limit')
  assert.equal((await list(undefined, '?limit=abc')).photos.length, 1)
})

test('the ETag is per viewer, so one person\'s cached list is never reused for another', async () => {
  const anon = (await get(ctx, '/api/photos')).headers.get('etag')
  const luna = (await get(ctx, '/api/photos', { cookie: cookies.luna })).headers.get('etag')
  const mochi = (await get(ctx, '/api/photos', { cookie: cookies.mochi })).headers.get('etag')
  assert.equal(new Set([anon, luna, mochi]).size, 3)
  const sneaky = await get(ctx, '/api/photos', { cookie: cookies.luna, headers: { 'If-None-Match': anon } })
  assert.equal(sneaky.status, 200, "an anonymous list's ETag does not give Luna a 304")
  assert.equal((await get(ctx, '/api/photos', { cookie: cookies.luna, headers: { 'If-None-Match': luna } })).status, 304)
})

test('viewer records carry only what the site shows', async () => {
  const [photo] = (await list()).photos
  assert.deepEqual(Object.keys(photo).sort(), ['camera', 'copyright', 'date', 'description', 'event', 'h', 'id', 'large', 'lens', 'location', 'medium', 'month', 'people', 'photographer', 'settings', 'tags', 'taken', 'thumb', 'title', 'w'])
  assert.equal(photo.location, 'Hamburg, Germany')
  assert.equal(photo.date, '2026-11-30')
  assert.equal(photo.month, '2026-11')
  assert.equal(photo.thumb, `${ctx.url}/img/a-public-480.webp`)
  assert.equal(photo.large, `${ctx.url}/img/a-public-2400.webp`)
  assert.deepEqual(photo.tags, ['EF30'])
})

// ---- images --------------------------------------------------------------------------------------------------------------------
test('a public image is an image that browsers and shared caches may keep for a few minutes', async () => {
  for (const w of [480, 1200, 2400]) {
    const res = await get(ctx, `/img/a-public-${w}.webp`)
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'image/webp')
    assert.equal(res.headers.get('cache-control'), 'public, max-age=300')
    const bytes = Buffer.from(await res.arrayBuffer())
    assert.equal(bytes.subarray(0, 4).toString(), 'RIFF')
    assert.equal(bytes.subarray(8, 12).toString(), 'WEBP')
    assert.equal(Number(res.headers.get('content-length')), bytes.length)
  }
  const etag = (await get(ctx, '/img/a-public-480.webp')).headers.get('etag')
  const again = await get(ctx, '/img/a-public-480.webp', { headers: { 'If-None-Match': etag } })
  assert.equal(again.status, 304)
})

test('a private image goes to the right people only, and is never stored by anyone', async () => {
  const yes = await get(ctx, '/img/b-private-luna-480.webp', { cookie: cookies.luna })
  assert.equal(yes.status, 200)
  assert.equal(yes.headers.get('cache-control'), 'private, no-store')
  assert.equal(yes.headers.get('etag'), null, 'nothing to revalidate against: it is simply not kept')
  assert.equal((await get(ctx, '/img/b-private-luna-480.webp', { cookie: cookies.admin })).status, 200)
  assert.equal((await get(ctx, '/img/d-private-granted-1200.webp', { cookie: cookies.mochi })).status, 200, 'by access list')
  for (const [who, cookie] of [['anonymous', undefined], ['stranger', cookies.stranger], ['mochi', cookies.mochi]]) {
    assert.equal((await get(ctx, '/img/b-private-luna-480.webp', { cookie })).status, 404, who)
  }
  // a private photo is not given away by a conditional request either
  assert.equal((await get(ctx, '/img/b-private-luna-480.webp', { headers: { 'If-None-Match': '"x"' } })).status, 404)
})

test('a private photo, a photo that does not exist and a malformed name all get the very same 404', async () => {
  const names = ['/img/b-private-luna-480.webp', '/img/e-private-nobody-2400.webp', '/img/nope-480.webp', '/img/a-public-500.webp', '/img/a-public-480.png', '/img/..%2F..%2Fetc%2Fpasswd-480.webp', '/img/%E0%A4%A-480.webp', '/img/a%20b-480.webp', '/img/-480.webp', '/img/constructor-480.webp', '/img/__proto__-480.webp']
  const seen = []
  for (const name of names) {
    const res = await get(ctx, name)
    const headers = Object.fromEntries(['content-type', 'cache-control', 'vary', 'x-content-type-options', 'content-length', 'etag'].map((h) => [h, res.headers.get(h)]))
    seen.push(JSON.stringify({ status: res.status, headers, body: await res.text(), name: undefined }))
  }
  assert.equal(new Set(seen).size, 1, 'all eleven answers are byte for byte the same')
  assert.match(seen[0], /"status":404/)
  assert.match(seen[0], /"cache-control":"no-store"/)
  assert.match(seen[0], /not_found/)
})

// ---- who am I ------------------------------------------------------------------------------------------------------------------
test('/api/me', async () => {
  const me = async (cookie) => (await get(ctx, '/api/me', { cookie })).json()
  assert.deepEqual(await me(), { signedIn: false })
  assert.deepEqual(await me(cookies.luna), { signedIn: true, name: 'luna', person: 'luna', admin: false })
  assert.deepEqual(await me(cookies.admin), { signedIn: true, name: 'admin', person: '', admin: true })
  assert.equal((await get(ctx, '/api/me')).headers.get('cache-control'), 'no-store')
})

test('a cookie is only as good as its signature, and what it can do is decided here, not in it', async () => {
  const soon = Math.floor(Date.now() / 1000) + 600
  const forged = seal('another-secret-that-is-long-enough-123', { id: ADMIN.id, name: 'x', exp: soon })
  const old = seal(ctx.cfg.sessionSecret, { id: ADMIN.id, name: 'x', exp: Math.floor(Date.now() / 1000) - 5 })
  const claimsAdmin = seal(ctx.cfg.sessionSecret, { id: LUNA.id, name: 'luna', admin: true, exp: soon })
  assert.equal((await list(`session=${forged}`)).viewer, null)
  assert.equal((await list(`session=${old}`)).viewer, null)
  assert.equal((await list(`session=${claimsAdmin}`)).viewer.admin, false, 'a claim inside the cookie means nothing')
  assert.deepEqual(ids(await list('session=not-even-close')), ['a-public'])
})

// ---- the browser's side: CORS --------------------------------------------------------------------------------------------------
test('only the website itself may read answers made with the visitor\'s cookie', async () => {
  const allowed = await get(ctx, '/api/photos', { headers: { Origin: ctx.origin } })
  assert.equal(allowed.headers.get('access-control-allow-origin'), ctx.origin)
  assert.equal(allowed.headers.get('access-control-allow-credentials'), 'true')
  for (const evil of ['https://evil.example', `${ctx.origin}.evil.example`, 'null', 'http://localhost:8081', 'https://localhost:8080']) {
    const res = await get(ctx, '/api/photos', { headers: { Origin: evil } })
    assert.equal(res.headers.get('access-control-allow-origin'), null, evil)
    assert.equal(res.headers.get('access-control-allow-credentials'), null, evil)
  }
  assert.equal((await get(ctx, '/api/photos')).headers.get('access-control-allow-origin'), null, 'no Origin, no CORS headers')
})

test('preflight requests are answered for the website and refused for anyone else', async () => {
  const ask = (origin) => fetch(`${ctx.url}/api/admin/photos`, { method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'PATCH', 'Access-Control-Request-Headers': 'content-type' } })
  const yes = await ask(ctx.origin)
  assert.equal(yes.status, 204)
  assert.equal(yes.headers.get('access-control-allow-origin'), ctx.origin)
  assert.match(yes.headers.get('access-control-allow-methods'), /PATCH/)
  assert.match(yes.headers.get('access-control-allow-headers'), /content-type/i)
  assert.equal((await ask('https://evil.example')).status, 403)
})

// ---- signing in and out --------------------------------------------------------------------------------------------------------
test('login: goes to Discord with a state, remembers where to come back to, and comes back signed in', async () => {
  ctx.discord.as(LUNA)
  const first = await fetch(`${ctx.url}/auth/login?return=${encodeURIComponent(`${ctx.origin}/gallery?person=Luna`)}`, { redirect: 'manual' })
  assert.equal(first.status, 302)
  const to = new URL(first.headers.get('location'))
  assert.equal(`${to.origin}${to.pathname}`, `${ctx.discord.origin}/authorize`)
  assert.equal(to.searchParams.get('client_id'), 'client')
  assert.equal(to.searchParams.get('redirect_uri'), `${ctx.url}/auth/callback`)
  assert.equal(to.searchParams.get('scope'), 'identify')
  assert.match(to.searchParams.get('state'), /^[0-9a-f]{32}$/)
  const [stateCookie] = first.headers.getSetCookie()
  assert.match(stateCookie, /^state=.*; Path=\/auth; HttpOnly; SameSite=Lax; Max-Age=600$/)

  const { cookie, response } = await login(ctx, LUNA, `${ctx.origin}/gallery?person=Luna`)
  assert.equal(response.status, 302)
  assert.equal(response.headers.get('location'), `${ctx.origin}/gallery?person=Luna`)
  const [session, cleared] = response.headers.getSetCookie()
  assert.match(session, /^session=[\w-]+\.[\w-]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800$/, 'host-only (no Domain), over http so not Secure')
  assert.match(cleared, /^state=; Path=\/auth; .*Max-Age=0$/)
  assert.ok(cookie.startsWith('session='))
})

test('login: it can only send people back to the website', async () => {
  for (const evil of ['https://evil.example/', `${ctx.origin}@evil.example/`, '//evil.example', 'javascript:alert(1)', '/gallery', '']) {
    const { response } = await login(ctx, LUNA, evil)
    assert.equal(response.headers.get('location'), `${ctx.origin}/`, `"${evil}" falls back to the site's front page`)
  }
})

test('login: a bad state, a missing code or a code Discord refuses is not a login', async () => {
  ctx.discord.as(LUNA)
  const first = await fetch(`${ctx.url}/auth/login`, { redirect: 'manual' })
  const state = new URL(first.headers.get('location')).searchParams.get('state')
  const goodCookie = cookiesOf(first)
  const call = (query, cookie) => fetch(`${ctx.url}/auth/callback?${query}`, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} })
  const cases = [
    ['no state cookie', call(`code=abc&state=${state}`)],
    ['wrong state', call(`code=abc&state=${'0'.repeat(32)}`, goodCookie)],
    ['no code', call(`state=${state}`, goodCookie)],
    ['no state', call('code=abc', goodCookie)],
    ['forged state cookie', call(`code=abc&state=${state}`, 'state=eyJzIjoiYWFhIn0.AAAA')],
    ['a code Discord never issued', call(`code=bogus&state=${state}`, goodCookie)],
  ]
  for (const [name, request] of cases) {
    const res = await request
    assert.equal(res.status, 400, name)
    assert.deepEqual(await res.json(), { error: 'login_failed' }, name)
    assert.deepEqual(res.headers.getSetCookie(), [], `${name}: no session`)
  }
})

test('logout: a POST from the website clears the cookie; from anywhere else it does nothing', async () => {
  const post = (headers) => fetch(`${ctx.url}/auth/logout`, { method: 'POST', redirect: 'manual', headers })
  assert.equal((await post({})).status, 403, 'no Origin')
  assert.equal((await post({ Origin: 'https://evil.example' })).status, 403)
  assert.equal((await post({ Origin: ctx.origin, 'Sec-Fetch-Site': 'cross-site' })).status, 403)
  const ok = await post({ Origin: ctx.origin, 'Sec-Fetch-Site': 'same-site', Cookie: cookies.luna })
  assert.equal(ok.status, 204)
  assert.match(ok.headers.getSetCookie()[0], /^session=; Path=\/; HttpOnly; SameSite=Lax; Max-Age=0$/)
  assert.equal((await get(ctx, '/auth/logout')).status, 404, 'a link or an image cannot sign you out')
})

// ---- the rest of the surface ---------------------------------------------------------------------------------------------------
test('anything else is a plain 404 as JSON', async () => {
  for (const [method, pathname] of [['GET', '/'], ['GET', '/nope'], ['POST', '/api/photos'], ['GET', '/api/admin/nope'], ['DELETE', '/api/admin/photos'], ['GET', '/api/personal'], ['GET', '/static/x.js'], ['DELETE', '/img/a-public-480.webp']]) {
    const res = await fetch(`${ctx.url}${pathname}`, { method })
    assert.equal(res.status, 404, `${method} ${pathname}`)
    assert.deepEqual(await res.json(), { error: 'not_found' })
    assert.equal(res.headers.get('cache-control'), 'no-store')
  }
})

test('logs say what happened without saying who, which codes were used or what the cookies hold', async () => {
  const text = JSON.stringify(ctx.logs)
  assert.ok(ctx.logs.some((e) => e.op === 'request' && e.method === 'GET' && e.path === '/api/photos' && e.status === 200 && ['anon', 'user', 'admin'].includes(e.who)))
  assert.ok(ctx.logs.some((e) => e.path === '/auth/callback'), 'the callback was logged, without its query')
  assert.doesNotMatch(text, /code=|state=|session|tok-|secret|cookie/i)
})

test('hand edits to the registry on the box apply at the next refresh, and an unchanged registry changes nothing', async () => {
  const rooni = { id: '444444444444444444', username: 'rooni' }
  const c = await startApp({ photos: PHOTOS, people: PEOPLE, access: ACCESS })
  try {
    const { cookie } = await login(c, rooni)
    assert.deepEqual(ids(await (await get(c, '/api/photos', { cookie })).json()), ['a-public'], 'Rooni has no Discord account in the registry yet')
    const rev = c.app.registry.rev
    await c.app.refresh()
    assert.equal(c.app.registry.rev, rev, 'nothing changed, so cached lists stay valid')
    await writePeople(c.root, [{ name: 'Rooni', discord: rooni.id }])
    await c.app.refresh()
    assert.ok(c.app.registry.rev > rev)
    assert.deepEqual(ids(await (await get(c, '/api/photos', { cookie })).json()), ['a-public', 'd-private-granted'], 'tagged in that photo, now known by Discord ID')
  } finally {
    await c.close()
  }
})

test('a damaged person file hides that person, and so their private photos, from everyone but admins instead of showing them', async () => {
  const c = await startApp({ photos: PHOTOS, people: PEOPLE })
  try {
    await writeFile(path.join(c.root, 'website', 'people', 'luna', 'person.json'), '{ this is not json')
    await c.app.refresh()
    assert.deepEqual(c.app.registry.problems.map((p) => p.folder), ['luna'])
    const { cookie } = await login(c, LUNA)
    assert.deepEqual(ids(await (await get(c, '/api/photos', { cookie })).json()), ['a-public'])
    assert.equal((await get(c, '/img/b-private-luna-480.webp', { cookie })).status, 404)
    const admin = (await login(c, ADMIN)).cookie
    assert.equal(ids(await (await get(c, '/api/photos', { cookie: admin })).json()).length, 5)
  } finally {
    await c.close()
  }
})

// ---- trouble: the app that has not finished starting, and an unreachable box -------------------------------------------------
test('before the first sync has finished the list says it is starting; after it, it is there', async () => {
  const c = await startApp({ photos: PHOTOS.slice(0, 1), load: false })
  try {
    const res = await get(c, '/api/photos')
    assert.equal(res.status, 503)
    assert.deepEqual(await res.json(), { error: 'starting' })
    await Promise.all([c.app.registry.load(), c.app.store.load()])
    await c.app.sync.run()
    assert.deepEqual(ids(await (await get(c, '/api/photos')).json()), ['a-public'])
  } finally {
    await c.close()
  }
})

test('an unreachable box: an empty server says so, a server with an index keeps serving it', async () => {
  let box
  const c = await startApp({ photos: PHOTOS.slice(0, 2), wrapStorage: (s) => (box = counted(s)) })
  try {
    box.fail('stat', new StorageError('storage_unreachable'))
    await c.app.sync.run()
    assert.equal(c.app.sync.status.state, 'offline')
    assert.deepEqual(ids(await (await get(c, '/api/photos')).json()), ['a-public'], 'still serving what it knew')
    assert.equal((await get(c, '/img/a-public-480.webp')).status, 200, 'images from the disk cache keep working')
  } finally {
    await c.close()
  }
  const empty = await startApp({ photos: [], wrapStorage: (s) => { const b = counted(s); b.fail('stat', new StorageError('storage_unreachable')); return b } })
  try {
    const res = await get(empty, '/api/photos')
    assert.equal(res.status, 503)
    assert.deepEqual(await res.json(), { error: 'storage_unreachable' })
  } finally {
    await empty.close()
  }
})

test('an image that is not on disk is fetched from the box once, then kept', async () => {
  const c = await startApp({ photos: PHOTOS.slice(0, 2), writeToBox: true })
  try {
    assert.ok((await readdir(path.join(c.root, 'website', 'photos', 'web'))).includes('a-public-480.webp'), 'the first sync put the WebPs on the box')
    assert.ok((await readdir(path.join(c.root, 'website', 'photos'))).includes('index.json'), 'and the index')
    await rm(path.join(c.data, 'web'), { recursive: true })
    const res = await get(c, '/img/a-public-1200.webp')
    assert.equal(res.status, 200)
    assert.ok((await readdir(path.join(c.data, 'web'))).includes('a-public-1200.webp'))
  } finally {
    await c.close()
  }
})

test('trouble inside the server never reaches the visitor or the log in detail', async () => {
  let box
  const c = await startApp({ photos: PHOTOS.slice(0, 1), writeToBox: true, wrapStorage: (s) => (box = counted(s)) })
  try {
    await rm(path.join(c.data, 'web'), { recursive: true })
    box.fail('get', new Error('ssh failed for u123@secret-host.example with key /keys/private-key'))
    const res = await get(c, '/img/a-public-480.webp')
    assert.equal(res.status, 500)
    const text = await res.text()
    assert.deepEqual(JSON.parse(text), { error: 'server_error' })
    assert.doesNotMatch(`${text} ${JSON.stringify(c.logs)}`, /secret-host|u123|private-key/)
    assert.ok(c.logs.some((e) => e.op === 'error'), 'it is logged, as a code only')
  } finally {
    await c.close()
  }
})

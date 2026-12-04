// Person cards over HTTP: who may read and change them, what a card may hold, and the avatar files.
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, MOCHI, STRANGER, login, readPeople, startApp } from './helpers.mjs'

const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }, { name: 'Rooni' }]
const ACCESS = { 'a-private': ['Mochi'] }
const PHOTOS = [{ name: 'a-private', fields: { title: 'Private', people: ['Luna'], private: true } }]

let ctx
let cookie
before(async () => {
  ctx = await startApp({ photos: PHOTOS, people: PEOPLE, access: ACCESS, writeToBox: true })
  cookie = { admin: (await login(ctx, ADMIN)).cookie, luna: (await login(ctx, LUNA)).cookie, stranger: (await login(ctx, STRANGER)).cookie }
})
after(() => ctx.close())

const call = (c, method, pathname, { cookie: cookies, body, type = 'application/json', origin = c.origin } = {}) =>
  fetch(`${c.url}${pathname}`, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), ...(cookies ? { Cookie: cookies } : {}), ...(body !== undefined ? { 'Content-Type': type } : {}) },
    body: body === undefined ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body),
  })
const put = (name, body, who) => call(ctx, 'PUT', `/api/admin/cards/${name}`, { cookie: cookie[who], body })
const fileOf = async (remote) => JSON.parse(await readFile(path.join(ctx.root, ...remote.split('/').filter(Boolean)), 'utf8'))

// a minimal glTF binary: the header says "glTF", version 2 and the file's own length
const glb = (size = 64, { magic = 'glTF', version = 2, length = size } = {}) => {
  const buffer = Buffer.alloc(size)
  buffer.write(magic, 0, 'latin1')
  buffer.writeUInt32LE(version, 4)
  buffer.writeUInt32LE(length, 8)
  buffer.fill(7, 12)
  return buffer
}
const avatar = (name, body, who = 'admin', type = 'model/gltf-binary') => call(ctx, 'POST', `/api/admin/cards/${name}/avatar`, { cookie: cookie[who], body, type })

test('a card is public, found by any spelling of the name, and never shows a Discord ID', async () => {
  const res = await call(ctx, 'GET', '/api/cards/luna')
  assert.equal(res.status, 200)
  const text = await res.text()
  assert.deepEqual(JSON.parse(text), { card: { name: 'luna', tagline: '', blocks: [], background: '', avatar: '' } }, 'an empty card still exists')
  assert.ok(!text.includes(LUNA.id))
  assert.equal((await call(ctx, 'GET', '/api/cards/LUNA')).status, 200)
  assert.equal((await call(ctx, 'GET', `/api/cards/${encodeURIComponent('Luna')}`)).status, 200)
  assert.equal((await call(ctx, 'GET', '/api/cards/nobody')).status, 404)
  assert.equal((await call(ctx, 'GET', '/api/cards/%E0%A4%A')).status, 404, 'a broken name is just unknown')
})

test('a person edits only their own card; an admin edits every card; nobody else edits any', async () => {
  const card = { tagline: 'hi', bio: 'line one\nline two', links: [{ platform: 'github', label: 'code', url: 'https://github.com/luna' }] }
  assert.equal((await put('luna', card, 'luna')).status, 200)
  assert.deepEqual((await (await call(ctx, 'GET', '/api/cards/luna')).json()).card, { name: 'luna', tagline: card.tagline, blocks: [{ type: 'bio', text: card.bio }, { type: 'socials', links: card.links }], background: '', avatar: '' })

  assert.equal((await put('mochi', card, 'luna')).status, 403, 'someone else’s')
  assert.equal((await put('nobody', card, 'luna')).status, 403, 'a name that does not exist looks the same')
  assert.equal((await put('luna', card, 'stranger')).status, 403, 'signed in but nobody we know')
  assert.equal((await call(ctx, 'PUT', '/api/admin/cards/luna', { body: card })).status, 401)
  assert.equal((await call(ctx, 'PUT', '/api/admin/cards/luna', { cookie: cookie.luna, body: card, origin: 'https://evil.example' })).status, 403)
  assert.equal((await call(ctx, 'PUT', '/api/admin/cards/luna', { cookie: cookie.luna, body: card, type: 'text/plain' })).status, 415)

  assert.equal((await put('mochi', { tagline: 'by admin' }, 'admin')).status, 200)
  assert.equal((await put('nobody', { tagline: 'x' }, 'admin')).status, 404)
})

test('a card save touches nothing but the card: name, Discord ID and access stay, and a Discord ID change keeps the card', async () => {
  const people = await readPeople(ctx.root)
  const luna = people.find((person) => person.name === 'luna')
  assert.equal(luna.discord, LUNA.id)
  assert.equal(luna.card.tagline, 'hi')
  assert.ok(!('card' in people.find((person) => person.name === 'rooni')), 'people without a card stay as they were')
  assert.deepEqual(await fileOf('/website/photos/access.json'), ACCESS)
  assert.equal((await call(ctx, 'PUT', '/api/admin/people', { cookie: cookie.admin, body: { name: 'luna', discord: LUNA.id } })).status, 200)
  assert.equal((await readPeople(ctx.root)).find((person) => person.name === 'luna').card.tagline, 'hi')
})

test('a card holds a short tagline, a bio, at most 12 links from the known platforms, and only http(s) addresses', async () => {
  const ok = { platform: 'telegram', url: 'https://t.me/luna' }
  const bad = [
    { tagline: 'x'.repeat(81) }, { tagline: 'two\nlines' }, { bio: 'x'.repeat(3201) }, { tagline: 5 },
    { links: 'nope' }, { links: Array(13).fill(ok) },
    { links: [{ platform: 'myspace', url: 'https://example.com' }] },
    { links: [{ platform: 'github', url: 'javascript:alert(1)' }] },
    { links: [{ platform: 'github', url: 'data:text/html,hi' }] },
    { links: [{ platform: 'github', url: 'not a url' }] },
    { links: [{ platform: 'github', url: `https://example.com/${'a'.repeat(300)}` }] },
    { links: [{ ...ok, label: 'x'.repeat(41) }] },
  ]
  for (const body of bad) assert.equal((await put('luna', body, 'luna')).status, 400, JSON.stringify(body).slice(0, 80))
  assert.equal((await put('luna', { links: Array(12).fill(ok), bio: 'x'.repeat(3200) }, 'luna')).status, 200)
  assert.equal((await call(ctx, 'PUT', '/api/admin/cards/luna', { cookie: cookie.luna, body: [1] })).status, 400)
  const res = await put('luna', { links: [{ ...ok, label: '  me  ' }], avatar: 'aaaaaaaaaaaaaaaa.glb' }, 'luna')
  assert.deepEqual((await res.json()).card, { name: 'luna', tagline: '', blocks: [{ type: 'socials', links: [{ platform: 'telegram', label: 'me', url: 'https://t.me/luna' }] }], background: '', avatar: '' }, 'an avatar cannot be set through a card save')
})

test('avatars: admin only, a real GLB of at most 32 MB, stored by content, served to everyone while a card uses it', async () => {
  const file = glb(200)
  assert.equal((await avatar('rooni', file, 'luna')).status, 403)
  assert.equal((await avatar('luna', file, 'luna')).status, 403, 'not even on their own card')
  assert.equal((await avatar('rooni', file, 'admin', 'application/octet-stream')).status, 415)
  assert.equal((await avatar('rooni', glb(200, { magic: 'NOPE' }))).status, 415)
  assert.equal((await avatar('rooni', glb(200, { version: 1 }))).status, 415)
  assert.equal((await avatar('rooni', glb(200, { length: 199 }))).status, 415, 'it declares another length than it has')
  assert.equal((await avatar('rooni', Buffer.alloc(8))).status, 415)
  const big = await avatar('rooni', glb(32 * 1024 * 1024 + 1)).then((res) => res.status, () => 413) // the server may hang up before the body is sent: also a refusal
  assert.equal(big, 413)
  assert.equal((await avatar('nobody', file)).status, 404)

  const res = await avatar('rooni', file)
  assert.equal(res.status, 200)
  const { card } = await res.json()
  assert.match(card.avatar, /\/avatars\/[0-9a-f]{16}\.glb$/)
  const served = await fetch(card.avatar)
  assert.equal(served.status, 200)
  assert.equal(served.headers.get('content-type'), 'model/gltf-binary')
  assert.match(served.headers.get('cache-control'), /immutable/)
  assert.ok(Buffer.from(await served.arrayBuffer()).equals(file))
  assert.deepEqual(await readdir(path.join(ctx.root, 'website', 'people', 'rooni')), [`avatar-${path.basename(card.avatar)}`, 'person.json'], 'in the person folder, under its content name')
  assert.equal((await call(ctx, 'GET', '/avatars/0000000000000000.glb')).status, 404, 'a file no card uses is not served')

  assert.equal((await call(ctx, 'POST', '/api/admin/cards/rooni/avatar/remove', { cookie: cookie.luna, body: {} })).status, 403)
  const removed = await call(ctx, 'POST', '/api/admin/cards/rooni/avatar/remove', { cookie: cookie.admin, body: {} })
  assert.equal((await removed.json()).card.avatar, '')
  assert.equal((await fetch(card.avatar)).status, 404)
  assert.deepEqual(await readdir(path.join(ctx.root, 'website', 'people', 'rooni')), ['person.json'], 'moved, not deleted')
  assert.equal((await readdir(path.join(ctx.root, 'website', 'trash'))).length, 1)
})

test('while writes are off, cards and avatars are refused and nothing changes', async () => {
  const off = await startApp({ people: PEOPLE })
  try {
    const as = async (user) => (await login(off, user)).cookie
    const admin = await as(ADMIN)
    const card = await call(off, 'PUT', '/api/admin/cards/luna', { cookie: admin, body: { tagline: 'x' } })
    assert.equal(card.status, 503)
    assert.equal((await call(off, 'POST', '/api/admin/cards/luna/avatar', { cookie: admin, body: glb(100), type: 'model/gltf-binary' })).status, 503)
    assert.equal((await (await call(off, 'GET', '/api/cards/luna')).json()).card.tagline, '')
  } finally {
    await off.close()
  }
})

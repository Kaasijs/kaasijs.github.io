// Duplicates (the same file, or the same picture saved another way), moving photos to the trash, and uploading new ones.
import assert from 'node:assert/strict'
import { request } from 'node:http'
import { copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import sharp from 'sharp'
import { distance, dhash, informative, LIKE } from '../photos/fingerprint.mjs'
import { findDuplicates } from '../photos/duplicates.mjs'
import { recordFromTags } from '../photos/fields.mjs'
import { ADMIN, LUNA, get, login, makeJpeg, startApp, tmpdir, cleanup } from './helpers.mjs'

// A picture with something in it: a coarse grid of grey squares (9 by 8) from a seed, the same at any size.
async function picture(seed, width = 400, height = 300) {
  let state = seed * 9301 + 49297
  const cells = Array.from({ length: 72 }, () => (state = (state * 9301 + 49297) % 233280) / 233280 * 255)
  const data = Buffer.alloc(width * height * 3)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const value = cells[Math.floor((y * 8) / height) * 9 + Math.floor((x * 9) / width)]
      data.fill(value, (y * width + x) * 3, (y * width + x) * 3 + 3)
    }
  }
  return sharp(data, { raw: { width, height, channels: 3 } }).jpeg({ quality: 90 }).toBuffer()
}
const put = async (ctx, name, buffer) => {
  await mkdir(path.join(ctx.root, 'website', 'photos', 'original'), { recursive: true })
  await writeFile(path.join(ctx.root, 'website', 'photos', 'original', name), buffer)
}

const rec = (over) => ({ id: 'x', status: 'ok', sha: 's', dh: '', w: 400, h: 300, size: 10, ...over })

// ---- fingerprints and groups -------------------------------------------------------------------------------------------------------
test('fingerprint: the same picture at another size is close, another picture is far, a flat one says nothing', async () => {
  const dir = await tmpdir()
  try {
    const big = path.join(dir, 'big.jpg')
    const small = path.join(dir, 'small.jpg')
    const other = path.join(dir, 'other.jpg')
    await writeFile(big, await picture(1))
    await writeFile(small, await picture(1, 200, 150))
    await writeFile(other, await picture(2))
    const [a, b, c] = await Promise.all([dhash(big), dhash(small), dhash(other)])
    assert.match(a, /^[0-9a-f]{16}$/)
    assert.ok(distance(a, b) <= LIKE, `resized: ${distance(a, b)} bits`)
    assert.ok(distance(a, c) > LIKE, `different: ${distance(a, c)} bits`)
    assert.equal(distance(a, a), 0)
    assert.equal(informative(a), true)
    const flat = path.join(dir, 'flat.jpg')
    await makeJpeg(flat)
    assert.equal(informative(await dhash(flat)), false)
    assert.equal(informative(''), false)
  } finally {
    await cleanup(dir)
  }
})

test('duplicates: groups by file and by look, and leaves out what cannot be compared', () => {
  const near = 'f0f0f0f0f0f0f0f0'
  const alsoNear = 'f0f0f0f0f0f0f0f1' // one bit away
  const far = '0f0f0f0f0f0f0f0f'
  const groups = findDuplicates([
    rec({ id: 'a', sha: 'one', dh: near, size: 50 }),
    rec({ id: 'b', sha: 'one', dh: near, size: 40 }), // the same file as a
    rec({ id: 'c', sha: 'two', dh: alsoNear, size: 90 }), // looks like a
    rec({ id: 'd', sha: 'three', dh: far }),
    rec({ id: 'e', sha: 'four', dh: alsoNear, w: 300, h: 400 }), // looks alike but is the other way round
    rec({ id: 'f', sha: 'five', dh: '0000000000000000' }),
    rec({ id: 'g', sha: 'six', dh: '0000000000000000' }), // flat pictures are never matched by look
    rec({ id: 'h', sha: 'seven', dh: near, status: 'unreadable' }),
    rec({ id: 'i', sha: '', dh: '' }),
    rec({ id: 'j', sha: '', dh: '' }), // no sha, no fingerprint: nothing to compare
  ])
  assert.deepEqual(groups, [{ kind: 'similar', ids: ['c', 'a', 'b'] }], 'biggest file first')
  assert.deepEqual(findDuplicates([rec({ id: 'p', sha: 'same' }), rec({ id: 'q', sha: 'same', size: 99 })]), [{ kind: 'same', ids: ['q', 'p'] }])
  assert.deepEqual(findDuplicates([]), [])
})

// ---- through the API ---------------------------------------------------------------------------------------------------------------
let ctx
let admin
let luna
before(async () => {
  ctx = await startApp({ writeToBox: true })
  await put(ctx, 'orig.jpg', await picture(1))
  await put(ctx, 'small.jpg', await picture(1, 200, 150))
  await put(ctx, 'other.jpg', await picture(2))
  await copyFile(path.join(ctx.root, 'website', 'photos', 'original', 'orig.jpg'), path.join(ctx.root, 'website', 'photos', 'original', 'copy.jpg'))
  await ctx.app.sync.run()
  admin = (await login(ctx, ADMIN)).cookie
  luna = (await login(ctx, LUNA)).cookie
})
after(() => ctx.close())

const call = (method, route, { cookie, body, type = 'application/json', origin = ctx.origin } = {}) =>
  fetch(`${ctx.url}${route}`, {
    method,
    headers: { ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}), ...(body === undefined ? {} : { 'Content-Type': type }) },
    body: body === undefined ? undefined : type === 'application/json' ? JSON.stringify(body) : body,
  })

test('duplicates: the admin list with duplicates=1 shows the copy and the resized one, group by group, and only for admins', async () => {
  assert.equal((await call('GET', '/api/admin/photos?duplicates=1')).status, 401)
  assert.equal((await call('GET', '/api/admin/photos?duplicates=1', { cookie: luna })).status, 403)
  const { items, pending, next, total } = await (await call('GET', '/api/admin/photos?duplicates=1', { cookie: admin })).json()
  assert.deepEqual([pending, next, total], [0, null, 3], 'every photo has its fingerprint after a scan, and the list comes all at once')
  assert.deepEqual(items.map((p) => p.id).sort(), ['copy', 'orig', 'small'])
  assert.deepEqual([...new Set(items.map((p) => p.dup.group))], [1])
  assert.deepEqual([...new Set(items.map((p) => p.dup.kind))], ['similar'])
  assert.deepEqual(items.filter((p) => p.dup.first).map((p) => p.id), ['copy'], 'the biggest file (ties by name) comes first')
  assert.equal(items[0].id, 'copy')
  assert.ok(items.every((p) => p.visibility && p.thumb && p.size > 0 && p.dup.size === 3), 'the records the editor shows')
  assert.equal(ctx.app.store.get('other').dh.length, 16)
  const found = await (await call('GET', '/api/admin/photos?duplicates=1&q=small', { cookie: admin })).json()
  assert.deepEqual(found.items.map((p) => p.id), ['small'], 'the other filters still apply')
  assert.equal((await (await call('GET', '/api/admin/photos?duplicates=1&visibility=private', { cookie: admin })).json()).total, 0)
})

test('fingerprints are made for photos that have none, from the small copies', async () => {
  const before = ctx.app.store.get('other')
  ctx.app.store.upsert({ ...before, dh: '' })
  assert.equal(ctx.app.sync.pendingFingerprints(), 1)
  await ctx.app.sync.run()
  assert.equal(ctx.app.store.get('other').dh, before.dh)
  assert.equal(ctx.app.sync.pendingFingerprints(), 0)
})

test('upload: refused before anything is read unless an admin on our own site sends a JPEG', async () => {
  const body = await picture(7)
  const up = (options) => call('POST', '/api/admin/upload?name=x.jpg', { body, type: 'image/jpeg', ...options })
  assert.equal((await up({})).status, 401)
  assert.equal((await up({ cookie: luna })).status, 403)
  assert.equal((await up({ cookie: admin, origin: 'https://evil.example' })).status, 403)
  assert.equal((await up({ cookie: admin, origin: null })).status, 403)
  const json = await call('POST', '/api/admin/upload?name=x.jpg', { cookie: admin, body: {}, type: 'application/json' })
  assert.deepEqual([json.status, (await json.json()).error], [415, 'jpeg_only'])
  const text = await up({ cookie: admin, body: Buffer.from('not an image at all') })
  assert.deepEqual([text.status, (await text.json()).error], [415, 'not_jpeg'])
  const png = await up({ cookie: admin, body: await sharp({ create: { width: 20, height: 20, channels: 3, background: '#fff' } }).png().toBuffer() })
  assert.deepEqual([png.status, (await png.json()).error], [415, 'not_jpeg'], 'a PNG with a JPEG label is still not a JPEG')
  const name = await call('POST', '/api/admin/upload?name=%2E%2E%2F', { cookie: admin, body, type: 'image/jpeg' })
  assert.equal(name.status, 400)
  assert.equal(ctx.app.store.get('x'), undefined)
})

test('upload: a body over the limit is refused from its header, before it is read', async () => {
  const cookie = admin
  const status = await new Promise((resolve, reject) => {
    const req = request(`${ctx.url}/api/admin/upload?name=big.jpg`, { method: 'POST', headers: { Cookie: cookie, Origin: ctx.origin, 'Content-Type': 'image/jpeg', 'Content-Length': String(50 * 1024 * 1024) } }, (res) => { res.resume(); resolve(res.statusCode); req.destroy() })
    req.on('error', reject)
    req.flushHeaders()
  })
  assert.equal(status, 413)
})

test('upload: the photo is added private under a free name, with its small copies, and nobody else sees it', async () => {
  const bytes = await picture(5, 300, 200)
  const res = await call('POST', '/api/admin/upload?name=My%20photo%20%231.JPG', { cookie: admin, body: bytes, type: 'image/jpeg' })
  assert.equal(res.status, 200)
  const { photo, similar } = await res.json()
  assert.deepEqual([photo.id, photo.file, photo.visibility, photo.status, similar], ['My-photo-1', 'My-photo-1.jpg', 'private', 'ok', []])

  const onBox = path.join(ctx.root, 'website', 'photos', 'original', 'My-photo-1.jpg')
  const tags = recordFromTags(await ctx.metadata.read(onBox), { id: 'x', file: 'x', size: 0, stamp: null, sha: '', w: 0, h: 0 })
  assert.deepEqual([tags.private, tags.favorite, tags.unlisted], [true, false, false], 'marked private inside the file')
  assert.deepEqual((await readdir(path.join(ctx.root, 'website', 'photos', 'web'))).filter((n) => n.startsWith('My-photo-1')).sort(), ['My-photo-1-1200.webp', 'My-photo-1-2400.webp', 'My-photo-1-480.webp'])
  assert.equal(ctx.app.store.get('My-photo-1').dh.length, 16)
  assert.deepEqual(await readdir(path.join(ctx.data, 'tmp')), [], 'no temp copy left behind')

  const publicIds = (await (await get(ctx, '/api/photos')).json()).photos.map((p) => p.id)
  assert.equal(publicIds.includes('My-photo-1'), false, 'private until an admin changes it')
  assert.equal((await get(ctx, '/img/My-photo-1-480.webp')).status, 404)
  assert.equal((await get(ctx, '/img/My-photo-1-480.webp', { cookie: admin })).status, 200)
  const adminIds = (await (await call('GET', '/api/admin/photos', { cookie: admin })).json()).items.map((p) => p.id)
  assert.ok(adminIds.includes('My-photo-1'))
})

test('upload: a name that is taken gets a number, the same file twice is refused, and a look-alike is reported', async () => {
  const other = await picture(6, 300, 200)
  const second = await (await call('POST', '/api/admin/upload?name=My-photo-1.jpg', { cookie: admin, body: other, type: 'image/jpeg' })).json()
  assert.equal(second.photo.id, 'My-photo-1-2', 'never over an existing photo')
  assert.equal(ctx.app.store.get('My-photo-1').description, '', 'the first one is untouched')

  const again = await call('POST', '/api/admin/upload?name=again.jpg', { cookie: admin, body: other, type: 'image/jpeg' })
  assert.equal(again.status, 409)
  assert.deepEqual(await again.json(), { error: 'duplicate', of: 'My-photo-1-2' })
  assert.equal(ctx.app.store.get('again'), undefined)

  const raw = await call('POST', '/api/admin/upload?name=orig-again.jpg', { cookie: admin, body: await readFile(path.join(ctx.root, 'website', 'photos', 'original', 'orig.jpg')), type: 'image/jpeg' })
  assert.deepEqual([raw.status, (await raw.json()).of], [409, 'copy'], 'a file already scanned in is recognised too')

  const resized = await (await call('POST', '/api/admin/upload?name=resized.jpg', { cookie: admin, body: await picture(6, 150, 100), type: 'image/jpeg' })).json()
  assert.deepEqual(resized.similar, ['My-photo-1-2'], 'looks like a photo we already have')
})

test('trash: an original moves to /photos/trash and leaves the library, and nothing is deleted', async () => {
  const body = { ids: ['copy', 'nothing'] }
  assert.equal((await call('POST', '/api/admin/trash', { body })).status, 401)
  assert.equal((await call('POST', '/api/admin/trash', { body, cookie: luna })).status, 403)
  assert.equal((await call('POST', '/api/admin/trash', { body, cookie: admin, origin: 'https://evil.example' })).status, 403)
  assert.equal((await call('POST', '/api/admin/trash', { body: { ids: [] }, cookie: admin })).status, 400)

  const { results } = await (await call('POST', '/api/admin/trash', { body, cookie: admin })).json()
  assert.deepEqual(results, [{ id: 'copy', status: 'ok' }, { id: 'nothing', status: 'error', error: 'not_found' }])
  assert.equal(ctx.app.store.get('copy'), undefined)
  assert.equal((await readdir(path.join(ctx.root, 'website', 'photos', 'original'))).includes('copy.jpg'), false)
  const trashed = await readdir(path.join(ctx.root, 'website', 'trash'))
  assert.equal(trashed.length, 1)
  assert.match(trashed[0], /^copy\.\d{8}T\d{9}Z\.jpg$/)
  assert.deepEqual((await readFile(path.join(ctx.root, 'website', 'trash', trashed[0]))).length > 0, true, 'the file is there, not deleted')
  assert.equal((await get(ctx, '/img/copy-480.webp', { cookie: admin })).status, 404)

  const { items } = await (await call('GET', '/api/admin/photos?duplicates=1', { cookie: admin })).json()
  const group = items.find((p) => p.id === 'orig').dup.group
  assert.deepEqual(items.filter((p) => p.dup.group === group).map((p) => p.id).sort(), ['orig', 'small'], 'the group of the copy shrinks by one')
})

test('trash and upload do nothing while the server is read-only', async () => {
  const quiet = await startApp()
  try {
    const cookie = (await login(quiet, ADMIN)).cookie
    const headers = { Cookie: cookie, Origin: quiet.origin }
    const trash = await fetch(`${quiet.url}/api/admin/trash`, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: ['a'] }) })
    assert.deepEqual([trash.status, (await trash.json()).error], [503, 'read_only'])
    const up = await fetch(`${quiet.url}/api/admin/upload?name=a.jpg`, { method: 'POST', headers: { ...headers, 'Content-Type': 'image/jpeg' }, body: await picture(3) })
    assert.deepEqual([up.status, (await up.json()).error], [503, 'read_only'])
    assert.deepEqual(await readdir(path.join(quiet.root)).catch(() => []), [], 'nothing was written')
  } finally {
    await quiet.close()
  }
})

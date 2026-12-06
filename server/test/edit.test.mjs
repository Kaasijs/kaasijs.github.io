// Editing photos: the pure rules, then the whole pipeline against a local folder standing in for the box, with real exiftool.
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { StorageError } from '../errors.mjs'
import { applyOps, validateIds, validateOps } from '../photos/ops.mjs'
import { recordFromTags } from '../photos/fields.mjs'
import { sha256 } from '../photos/hash.mjs'
import { ADMIN, LUNA, MOCHI, counted, get, login, readPeople, startApp } from './helpers.mjs'

const rec = (over = {}) => ({
  id: 'x', status: 'ok', description: '', photographer: '', copyright: '', event: '', city: '', country: '',
  taken: '2026-11-30T10:00:00', people: ['luna', 'mochi'], tags: ['a', 'b'], private: false, unlisted: false, favorite: false, ...over,
})
const run = (record, ops, access = []) => applyOps(record, access, validateOps(ops))
const fieldsOf = (result) => result.changes.map((c) => c.field)

// ---- the rules ---------------------------------------------------------------------------------------------------------------------
test('edit rules: text and flags are set or cleared, and the same value again is no change', () => {
  const result = run(rec(), [{ field: 'event', mode: 'set', value: '  New   event ' }, { field: 'visibility', mode: 'set', value: 'private' }, { field: 'city', mode: 'set', value: 'Paris' }])
  assert.deepEqual(result.changes, [
    { field: 'event', before: '', after: 'New event' },
    { field: 'city', before: '', after: 'Paris' },
    { field: 'visibility', before: 'public', after: 'private' },
  ])
  assert.equal(result.next.event, 'New event')
  assert.equal(run(rec({ event: 'T' }), [{ field: 'event', mode: 'set', value: 'T' }]).changes.length, 0)
  assert.deepEqual(run(rec({ event: 'T' }), [{ field: 'event', mode: 'set', value: null }]).changes, [{ field: 'event', before: 'T', after: '' }], 'null clears')
  assert.deepEqual(run(rec({ private: true }), [{ field: 'visibility', mode: 'set', value: 'public' }]).keys, ['visibility'])
})

test('edit rules: lists are added to, removed from and replaced, ignoring case, keeping order', () => {
  const add = run(rec(), [{ field: 'people', mode: 'add', value: ['luna', 'Rooni', 'rooni', 'Nova'] }])
  assert.deepEqual(add.next.people, ['luna', 'mochi', 'rooni', 'nova'], 'Luna was there already; Rooni once')
  assert.deepEqual(run(rec(), [{ field: 'people', mode: 'add', value: ['MOCHI'] }]).changes, [], 'adding what is there changes nothing')
  assert.deepEqual(run(rec(), [{ field: 'people', mode: 'remove', value: ['mochi', 'Nobody'] }]).next.people, ['luna'])
  assert.deepEqual(run(rec(), [{ field: 'people', mode: 'remove', value: ['Nobody'] }]).changes, [])
  assert.deepEqual(run(rec(), [{ field: 'people', mode: 'set', value: ['rooni'] }]).next.people, ['rooni'])
  assert.deepEqual(run(rec(), [{ field: 'people', mode: 'set', value: [] }]).next.people, [])
  assert.equal(run(rec(), [{ field: 'people', mode: 'set', value: ['luna', 'mochi'] }]).changes.length, 0)
  assert.equal(run(rec(), [{ field: 'people', mode: 'set', value: ['mochi', 'luna'] }]).changes.length, 1, 'the order is part of the list')
  const original = rec()
  run(original, [{ field: 'people', mode: 'add', value: ['X'] }])
  assert.deepEqual(original.people, ['luna', 'mochi'], 'the stored record itself is never touched')
})

test('edit rules: several changes to one field apply in order', () => {
  const result = run(rec(), [{ field: 'tags', mode: 'add', value: ['c'] }, { field: 'tags', mode: 'remove', value: ['a'] }, { field: 'tags', mode: 'add', value: ['A'] }])
  assert.deepEqual(result.next.tags, ['b', 'c', 'A'])
  assert.deepEqual(result.changes, [{ field: 'tags', before: ['a', 'b'], after: ['b', 'c', 'A'] }])
})

test('edit rules: the date taken keeps its time when only a date is given', () => {
  assert.equal(run(rec(), [{ field: 'taken', mode: 'set', value: '2025-01-02' }]).next.taken, '2025-01-02T10:00:00')
  assert.equal(run(rec(), [{ field: 'taken', mode: 'set', value: '2025-01-02T08:30' }]).next.taken, '2025-01-02T08:30:00')
  assert.equal(run(rec({ taken: '' }), [{ field: 'taken', mode: 'set', value: '2025-01-02' }]).next.taken, '2025-01-02T00:00:00')
  assert.equal(run(rec(), [{ field: 'taken', mode: 'set', value: '' }]).next.taken, '')
  assert.equal(run(rec(), [{ field: 'taken', mode: 'set', value: '2026-11-30' }]).changes.length, 0, 'the same day, same time')
})

test('edit rules: who a photo is shared with compares names, not spelling', () => {
  const shared = ['mochi']
  assert.equal(run(rec(), [{ field: 'access', mode: 'add', value: ['mochi'] }], shared).changes.length, 0)
  assert.deepEqual(run(rec(), [{ field: 'access', mode: 'add', value: ['rooni'] }], shared).changes, [{ field: 'access', before: ['mochi'], after: ['mochi', 'rooni'] }])
  assert.deepEqual(run(rec(), [{ field: 'access', mode: 'remove', value: ['MOCHI'] }], shared).next.access, [])
  assert.equal(run(rec(), [{ field: 'access', mode: 'set', value: ['MOCHI'] }], shared).changes.length, 0)
})

test('edit rules: visibility sets the flags the rules read, and favorite is its own switch', () => {
  const unlisted = run(rec(), [{ field: 'visibility', mode: 'set', value: 'unlisted' }])
  assert.deepEqual([unlisted.next.private, unlisted.next.unlisted], [false, true])
  const priv = run(rec({ unlisted: true }), [{ field: 'visibility', mode: 'set', value: 'private' }])
  assert.deepEqual([priv.next.private, priv.next.unlisted], [true, false], 'one visibility at a time')
  assert.deepEqual(priv.changes, [{ field: 'visibility', before: 'unlisted', after: 'private' }])
  assert.deepEqual(run(rec(), [{ field: 'visibility', mode: 'set', value: 'public' }]).changes, [], 'the same value again is no change')
  const fav = run(rec(), [{ field: 'favorite', mode: 'set', value: true }])
  assert.deepEqual([fav.keys, fav.next.favorite], [['favorite'], true])
  assert.throws(() => validateOps([{ field: 'favorite', mode: 'set', value: 'yes' }]), (err) => err.code === 'bad_value')
  assert.throws(() => validateOps([{ field: 'private', mode: 'set', value: true }]), (err) => err.code === 'unknown_field', 'the old switch is gone')
  for (const word of ['Unlisted', 'FAVORITE']) assert.throws(() => validateOps([{ field: 'tags', mode: 'add', value: [word] }]), (err) => err.code === 'reserved_keyword')
})

test('edit rules: what is not allowed is refused before anything happens', () => {
  const refused = (ops, code) => assert.throws(() => validateOps(ops), (err) => err.status === 400 && err.code === code, JSON.stringify(ops))
  refused([], 'no_ops')
  refused(undefined, 'no_ops')
  refused(Array.from({ length: 21 }, () => ({ field: 'event', mode: 'set', value: 'x' })), 'too_many_ops')
  refused([{ field: 'nope', mode: 'set', value: 'x' }], 'unknown_field')
  refused([{ field: 'camera', mode: 'set', value: 'x' }], 'unknown_field')
  refused([{ field: '__proto__', mode: 'set', value: 'x' }], 'unknown_field')
  refused([{ field: 'event', mode: 'add', value: 'x' }], 'bad_mode')
  refused([{ field: 'visibility', mode: 'remove', value: 'private' }], 'bad_mode')
  refused([{ field: 'event', mode: 'set', value: 5 }], 'bad_value')
  refused([{ field: 'visibility', mode: 'set', value: 'yes' }], 'bad_value')
  refused([{ field: 'people', mode: 'add', value: 'Luna' }], 'bad_value')
  refused([{ field: 'people', mode: 'add', value: ['Luna', 5] }], 'bad_value')
  refused([{ field: 'event', mode: 'set', value: 'x'.repeat(201) }], 'too_long')
  refused([{ field: 'tags', mode: 'set', value: Array.from({ length: 51 }, (_, i) => `k${i}`) }], 'too_many')
  refused([{ field: 'taken', mode: 'set', value: '2026-02-30' }], 'invalid_date')
  refused([{ field: 'tags', mode: 'add', value: ['Holiday', 'PRIVATE'] }], 'reserved_keyword')
  refused([null], 'unknown_field')
  assert.deepEqual(validateOps([{ field: 'tags', mode: 'add', value: ['private party'] }])[0].value, ['private party'])

  const ids = (value, code) => assert.throws(() => validateIds(value), (err) => err.status === 400 && err.code === code, JSON.stringify(value))
  ids(undefined, 'no_ids')
  ids([], 'no_ids')
  ids('a', 'no_ids')
  ids(Array.from({ length: 26 }, (_, i) => `p${i}`), 'too_many_ids')
  ids(['ok', '../x'], 'bad_id')
  ids(['a b'], 'bad_id')
  ids([5], 'bad_id')
  assert.deepEqual(validateIds(['a', 'b', 'a']), ['a', 'b'])
  assert.equal(validateIds(Array.from({ length: 25 }, (_, i) => `p${i}`)).length, 25)
})

// ---- the pipeline ------------------------------------------------------------------------------------------------------------------
const PHOTOS = [
  { name: 'a', fields: { event: 'A', people: ['Luna'], tags: ['one'], taken: '2026-11-30T10:00:00' } },
  { name: 'b', fields: { taken: '2026-11-29T10:00:00' } },
  { name: 'c', fields: { people: ['Mochi'], private: true, taken: '2026-11-28T10:00:00' } },
  { name: 'd', fields: { taken: '2026-11-27T10:00:00' } },
]
const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }]
const original = (ctx, name) => path.join(ctx.root, 'website', 'photos', 'original', `${name}.jpg`)
const tagsOf = async (ctx, name) => recordFromTags(await ctx.metadata.read(original(ctx, name)), { id: name, file: `${name}.jpg`, size: 0, stamp: null, sha: '', w: 0, h: 0 })

// tweakBox(box): change how the counted storage behaves (make something fail or go missing)
async function boot({ tweakBox, ...options } = {}) {
  const box = {}
  const ctx = await startApp({
    photos: PHOTOS, people: PEOPLE, writeToBox: true,
    wrapStorage: (s) => { box.storage = counted(s); tweakBox?.(box.storage); return box.storage },
    ...options,
  })
  ctx.box = box.storage
  ctx.box.calls.length = 0 // forget the first sync
  return ctx
}
const edit = (ctx, ids, ops, dryRun = false) => ctx.app.editor.edit({ ids, ops, dryRun })

test('edit: a dry run says what would change and touches nothing, not even to look', async () => {
  const ctx = await boot()
  try {
    const result = await edit(ctx, ['a', 'b', 'zzz'], [{ field: 'people', mode: 'add', value: ['Luna', 'Rooni'] }], true)
    assert.equal(result.dryRun, true)
    assert.deepEqual(result.summary, { ok: 2, unchanged: 0, failed: 1 })
    assert.deepEqual(result.results.map((r) => [r.id, r.status, r.error]), [['a', 'ok', undefined], ['b', 'ok', undefined], ['zzz', 'error', 'not_found']])
    assert.deepEqual(result.results[0].changes, [{ field: 'people', before: ['luna'], after: ['luna', 'rooni'] }])
    assert.deepEqual(result.results[1].changes, [{ field: 'people', before: [], after: ['luna', 'rooni'] }])
    assert.equal(ctx.box.calls.length, 0, 'the index alone answered')
    assert.equal(ctx.app.store.get('a').people.length, 1)
  } finally {
    await ctx.close()
  }
})

test('edit: a dry run works while writes are off, a real edit says read-only', async () => {
  const ctx = await startApp({ photos: PHOTOS.slice(0, 2), people: PEOPLE, writeToBox: false })
  try {
    assert.equal((await edit(ctx, ['a'], [{ field: 'event', mode: 'set', value: 'x' }], true)).summary.ok, 1)
    await assert.rejects(edit(ctx, ['a'], [{ field: 'event', mode: 'set', value: 'x' }]), (err) => err.status === 503 && err.code === 'read_only')
    assert.equal((await tagsOf(ctx, 'a')).event, 'A')
  } finally {
    await ctx.close()
  }
})

test('edit: three photos are changed, and only those three, safely and with one index write', async () => {
  const ctx = await boot()
  try {
    const before = Object.fromEntries(await Promise.all(['a', 'b', 'c', 'd'].map(async (n) => [n, await sha256(original(ctx, n))])))
    const result = await edit(ctx, ['a', 'b', 'c'], [{ field: 'people', mode: 'add', value: ['Rooni'] }, { field: 'visibility', mode: 'set', value: 'private' }])
    assert.deepEqual(result.summary, { ok: 3, unchanged: 0, failed: 0 })
    assert.equal(result.dryRun, false)

    // the files say it, read by exiftool itself
    for (const name of ['a', 'b', 'c']) {
      const tags = await tagsOf(ctx, name)
      assert.equal(tags.people.includes('rooni'), true, name)
      assert.equal(tags.private, true, name)
    }
    assert.deepEqual((await tagsOf(ctx, 'a')).people, ['luna', 'rooni'])
    assert.deepEqual((await tagsOf(ctx, 'c')).people, ['mochi', 'rooni'])
    assert.equal((await tagsOf(ctx, 'a')).event, 'A', 'what was not asked for is left alone')
    assert.deepEqual((await tagsOf(ctx, 'a')).tags, ['one'], 'and the private mark is not a keyword')
    assert.equal(await sha256(original(ctx, 'd')), before.d, 'the photo that was not selected is byte for byte the same')
    for (const name of ['a', 'b', 'c']) assert.notEqual(await sha256(original(ctx, name)), before[name], name)

    // what was kept: the untouched originals, found again by their hash
    const backups = await readdir(path.join(ctx.data, 'backup'))
    assert.equal(backups.length, 3)
    for (const name of ['a', 'b', 'c']) assert.ok(backups.some((file) => file.startsWith(`${name}.`) && file.includes(`.${before[name].slice(0, 8)}.`)), name)
    assert.deepEqual(await readdir(path.join(ctx.data, 'work')), [], 'the work folder is cleaned up')

    // the index follows the files
    const a = ctx.app.store.get('a')
    assert.deepEqual([a.people, a.private, a.sha, a.stamp, a.status], [['luna', 'rooni'], true, await sha256(original(ctx, 'a')), null, 'ok'])
    assert.equal(a.size, (await stat(original(ctx, 'a'))).size)

    // the index goes to the box in the background, so the answer did not wait for it
    assert.equal(ctx.box.calls.filter((c) => c.name === 'writeText').length, 0, 'not written yet when the answer came')
    await ctx.app.store.flush()

    // exactly one index write, uploads of originals only (no WebPs), and the history of nothing that did not change
    const writes = ctx.box.calls.filter((c) => c.name === 'writeText')
    assert.deepEqual(writes.map((c) => c.args[0]), ['/website/photos/index.json'])
    const uploaded = ctx.box.calls.filter((c) => c.name === 'put').flatMap((c) => c.args[0].map((i) => i.remote))
    assert.deepEqual(uploaded.sort(), ['/website/photos/original/a.jpg', '/website/photos/original/b.jpg', '/website/photos/original/c.jpg'])
    assert.equal(ctx.box.calls.filter((c) => c.name === 'get').length, 1, 'one download session for all three')
    const index = JSON.parse(await readFile(path.join(ctx.root, 'website', 'photos', 'index.json'), 'utf8'))
    assert.equal(index.photos.find((p) => p.id === 'b').private, true)

    // and a scan afterwards finds nothing to read again
    ctx.box.calls.length = 0
    await ctx.app.sync.run()
    assert.equal(ctx.app.sync.status.total, 0)
    assert.equal(ctx.box.calls.some((c) => c.name === 'get'), false)
    assert.match(ctx.app.store.get('a').stamp, /^\d{4}-/, 'the box date was adopted')
  } finally {
    await ctx.close()
  }
})

test('edit: making a photo private hides it from everyone else at once, in the list and as an image', async () => {
  const ctx = await boot()
  try {
    const ids = async () => (await (await get(ctx, '/api/photos')).json()).photos.map((p) => p.id)
    assert.deepEqual(await ids(), ['a', 'b', 'd'])
    assert.equal((await get(ctx, '/img/b-480.webp')).status, 200)
    await edit(ctx, ['b'], [{ field: 'visibility', mode: 'set', value: 'private' }])
    assert.deepEqual(await ids(), ['a', 'd'])
    assert.equal((await get(ctx, '/img/b-480.webp')).status, 404)
    await edit(ctx, ['b'], [{ field: 'visibility', mode: 'set', value: 'public' }])
    assert.deepEqual(await ids(), ['a', 'b', 'd'])
  } finally {
    await ctx.close()
  }
})

test('edit: who a photo is shared with is saved in access.json, with the old copy kept, and works at once', async () => {
  const ctx = await boot()
  try {
    const { cookie } = await login(ctx, MOCHI)
    const visible = async () => (await (await get(ctx, '/api/photos', { cookie })).json()).photos.map((p) => p.id)
    await ctx.app.sync.run()
    await edit(ctx, ['b', 'd'], [{ field: 'visibility', mode: 'set', value: 'private' }, { field: 'access', mode: 'add', value: ['Mochi'] }])
    assert.deepEqual(await visible(), ['a', 'b', 'c', 'd'], 'Mochi is tagged in c and has access to b and d')
    const access = JSON.parse(await readFile(path.join(ctx.root, 'website', 'photos', 'access.json'), 'utf8'))
    assert.deepEqual(access, { b: ['mochi'], d: ['mochi'] })
    assert.equal(ctx.box.calls.filter((c) => c.name === 'writeText' && c.args[0] === '/website/photos/access.json').length, 1, 'one write for both photos')
    assert.deepEqual(ctx.app.registry.accessNamesOf('b'), ['mochi'])

    await edit(ctx, ['d'], [{ field: 'access', mode: 'remove', value: ['mochi'] }])
    assert.deepEqual(await visible(), ['a', 'b', 'c'])
    assert.deepEqual(JSON.parse(await readFile(path.join(ctx.root, 'website', 'photos', 'access.json'), 'utf8')), { b: ['mochi'] }, 'an empty list leaves no entry')
    const history = await readdir(path.join(ctx.root, 'website', 'history'))
    assert.equal(history.filter((n) => n.startsWith('access.')).length, 1, 'the first write had nothing before it; the second kept the first')
    assert.deepEqual(JSON.parse(await readFile(path.join(ctx.root, 'website', 'history', history.find((n) => n.startsWith('access.'))), 'utf8')), { b: ['mochi'], d: ['mochi'] })
  } finally {
    await ctx.close()
  }
})

test('edit: a change to who may see a photo does not touch the photo file', async () => {
  const ctx = await boot()
  try {
    const sha = await sha256(original(ctx, 'a'))
    const result = await edit(ctx, ['a'], [{ field: 'access', mode: 'set', value: ['Luna'] }])
    assert.equal(result.summary.ok, 1)
    assert.equal(await sha256(original(ctx, 'a')), sha)
    for (const name of ['get', 'hashes']) assert.equal(ctx.box.calls.filter((c) => c.name === name).length, 0, name)
    assert.deepEqual(ctx.box.calls.filter((c) => c.name === 'put').length, 0)
    assert.equal(ctx.box.calls.some((c) => c.name === 'writeText' && c.args[0] === '/website/photos/index.json'), false, 'the index does not hold access lists')
    await assert.rejects(readdir(path.join(ctx.data, 'backup')), /ENOENT/, 'no backup: nothing was edited')
  } finally {
    await ctx.close()
  }
})

test('edit: the same edit twice is no change the second time', async () => {
  const ctx = await boot()
  try {
    const ops = [{ field: 'people', mode: 'add', value: ['Rooni'] }]
    assert.equal((await edit(ctx, ['a'], ops)).summary.ok, 1)
    ctx.box.calls.length = 0
    const again = await edit(ctx, ['a'], ops)
    assert.deepEqual(again.summary, { ok: 0, unchanged: 1, failed: 0 })
    assert.equal(ctx.box.calls.length, 0, 'nothing downloaded, nothing uploaded')
  } finally {
    await ctx.close()
  }
})

test('edit: one photo failing to upload does not spoil the others, and its edited copy is kept', async () => {
  const ctx = await boot({ tweakBox: (box) => { const put = box.put; box.put = (items) => put(items.filter((i) => !i.remote.endsWith('/b.jpg'))) } }) // b never arrives
  const storage = ctx.box
  try {
    const before = await sha256(original(ctx, 'b'))
    const result = await edit(ctx, ['a', 'b', 'c'], [{ field: 'tags', mode: 'add', value: ['new'] }])
    assert.deepEqual(result.results.map((r) => [r.id, r.status, r.error]), [['a', 'ok', undefined], ['b', 'error', 'upload_failed'], ['c', 'ok', undefined]])
    assert.deepEqual(result.results[1].changes, [])
    assert.equal(await sha256(original(ctx, 'b')), before, 'b on the box is untouched')
    assert.deepEqual(ctx.app.store.get('b').tags, [], 'and so is its record')
    assert.deepEqual(ctx.app.store.get('a').tags, ['one', 'new'])
    const kept = await readdir(path.join(ctx.data, 'work'))
    assert.equal(kept.length, 1, 'the edited copy waits in work/')
    assert.ok((await readdir(path.join(ctx.data, 'work', kept[0]))).includes('b.jpg'))
    assert.equal(storage.calls.filter((c) => c.name === 'put').length, 2, 'it was tried twice')
  } finally {
    await ctx.close()
  }
})

test('edit: when the box cannot be reached nothing changes at all', async () => {
  const ctx = await boot()
  try {
    ctx.box.fail('hashes', new StorageError('storage_unreachable'))
    await assert.rejects(edit(ctx, ['a', 'b'], [{ field: 'event', mode: 'set', value: 'x' }]), (err) => err.status === 503 && err.code === 'storage_unreachable')
    assert.equal(ctx.app.store.get('a').event, 'A')
    assert.equal((await tagsOf(ctx, 'a')).event, 'A')
    assert.equal(ctx.box.calls.some((c) => c.name === 'put'), false)
    await assert.rejects(readdir(path.join(ctx.data, 'backup')), /ENOENT/)
  } finally {
    await ctx.close()
  }
})

test('edit: the box going away after the upload leaves the old record, and a scan sorts it out', async () => {
  const ctx = await boot()
  try {
    let hashed = 0
    const original_hashes = ctx.box.hashes
    ctx.box.hashes = (...args) => (++hashed === 2 ? Promise.reject(new StorageError('storage_unreachable')) : original_hashes(...args))
    const result = await edit(ctx, ['a'], [{ field: 'event', mode: 'set', value: 'Edited' }])
    assert.deepEqual(result.results.map((r) => r.error), ['upload_unconfirmed'])
    assert.equal(ctx.app.store.get('a').event, 'A', 'unconfirmed means the index keeps what it knew')
    assert.equal((await tagsOf(ctx, 'a')).event, 'Edited', 'although the file did arrive')
    ctx.box.hashes = original_hashes
    await ctx.app.sync.run()
    assert.equal(ctx.app.store.get('a').event, 'Edited', 'the next scan notices the changed file and reads it')
  } finally {
    await ctx.close()
  }
})

test('edit: a photo that changed on the box since it was read is refused until it is scanned again', async () => {
  const ctx = await boot()
  try {
    await ctx.metadata.write(original(ctx, 'a'), { 'XMP-iptcExt:Event': 'changed somewhere else' }) // not through us
    const result = await edit(ctx, ['a', 'b'], [{ field: 'tags', mode: 'add', value: ['x'] }])
    assert.deepEqual(result.results.map((r) => [r.id, r.status, r.error]), [['a', 'error', 'stale'], ['b', 'ok', undefined]])
    assert.equal((await tagsOf(ctx, 'a')).event, 'changed somewhere else', 'and what was there is not overwritten with an older copy')
    await ctx.app.sync.run()
    assert.equal((await edit(ctx, ['a'], [{ field: 'tags', mode: 'add', value: ['x'] }])).summary.ok, 1)
    assert.equal((await tagsOf(ctx, 'a')).event, 'changed somewhere else')
  } finally {
    await ctx.close()
  }
})

test('edit: a photo that disappeared from the box, or cannot be read, is reported for that photo only', async () => {
  const ctx = await boot()
  try {
    await rm(original(ctx, 'b'))
    ctx.app.store.upsert({ ...ctx.app.store.get('d'), status: 'unreadable' })
    const result = await edit(ctx, ['a', 'b', 'd'], [{ field: 'tags', mode: 'add', value: ['x'] }])
    assert.deepEqual(result.results.map((r) => [r.id, r.status, r.error]), [['a', 'ok', undefined], ['b', 'error', 'original_missing'], ['d', 'error', 'photo_unavailable']])
  } finally {
    await ctx.close()
  }
})

test('edit: a change the file did not take is caught before anything is uploaded', async () => {
  const ctx = await boot({ wrapMetadata: (m) => ({ ...m, write: (file, tags) => { const { Keywords, ...rest } = tags; return m.write(file, rest) } }) }) // drops the keyword list
  try {
    const before = await sha256(original(ctx, 'b'))
    const result = await edit(ctx, ['b'], [{ field: 'visibility', mode: 'set', value: 'private' }])
    assert.deepEqual(result.results.map((r) => r.error), ['not_applied'])
    assert.equal(await sha256(original(ctx, 'b')), before)
    assert.equal(ctx.box.calls.some((c) => c.name === 'put'), false)
    assert.equal(ctx.app.store.get('b').private, false)
  } finally {
    await ctx.close()
  }
})

test('edit: a write that fails is that photo\'s problem only', async () => {
  const ctx = await boot({ wrapMetadata: (m) => ({ ...m, write: (file, tags) => (file.endsWith('b.jpg') ? Promise.reject(new Error('disk says no')) : m.write(file, tags)) }) })
  try {
    const result = await edit(ctx, ['a', 'b'], [{ field: 'tags', mode: 'add', value: ['x'] }])
    assert.deepEqual(result.results.map((r) => [r.id, r.error]), [['a', undefined], ['b', 'write_failed']])
  } finally {
    await ctx.close()
  }
})

test('edit: edits queue up, and the second one starts from what the first left', async () => {
  const ctx = await boot()
  try {
    const results = await Promise.all([
      edit(ctx, ['a'], [{ field: 'people', mode: 'add', value: ['One'] }]),
      edit(ctx, ['a'], [{ field: 'people', mode: 'add', value: ['Two'] }]),
      edit(ctx, ['a'], [{ field: 'tags', mode: 'add', value: ['three'] }]),
    ])
    assert.ok(results.every((r) => r.summary.ok === 1))
    assert.deepEqual((await tagsOf(ctx, 'a')).people, ['luna', 'one', 'two'])
    assert.deepEqual((await tagsOf(ctx, 'a')).tags, ['one', 'three'])
  } finally {
    await ctx.close()
  }
})

test('edit: our own old backups and leftovers are cleared out after their time, and nothing else', async () => {
  const ctx = await boot()
  try {
    const old = new Date(Date.now() - 40 * 24 * 3600 * 1000)
    await mkdir(path.join(ctx.data, 'backup'), { recursive: true })
    await mkdir(path.join(ctx.data, 'work', 'old-run'), { recursive: true })
    await mkdir(path.join(ctx.data, 'work', 'recent-run'), { recursive: true })
    await writeFile(path.join(ctx.data, 'backup', 'ancient.jpg'), 'x')
    await writeFile(path.join(ctx.data, 'backup', 'recent.jpg'), 'x')
    await writeFile(path.join(ctx.data, 'web-keep.txt'), 'x')
    await utimes(path.join(ctx.data, 'backup', 'ancient.jpg'), old, old)
    await utimes(path.join(ctx.data, 'work', 'old-run'), old, old)
    await edit(ctx, ['a'], [{ field: 'tags', mode: 'add', value: ['x'] }])
    const backups = await readdir(path.join(ctx.data, 'backup'))
    assert.equal(backups.includes('ancient.jpg'), false)
    assert.equal(backups.includes('recent.jpg'), true)
    assert.deepEqual((await readdir(path.join(ctx.data, 'work'))).sort(), ['recent-run'])
    assert.equal((await readdir(ctx.data)).includes('web-keep.txt'), true)
  } finally {
    await ctx.close()
  }
})

test('registry: people are added, a Discord ID is set or cleared, the spelling stays, and every old copy is kept', async () => {
  const ctx = await boot()
  try {
    await ctx.app.registry.upsertPerson({ name: 'Rooni', discord: '555555555555555555' })
    await ctx.app.registry.upsertPerson({ name: 'LUNA', discord: '' }) // the same person: the name keeps its spelling, the ID goes
    assert.deepEqual(await readPeople(ctx.root), [{ name: 'luna' }, { name: 'mochi', discord: MOCHI.id }, { name: 'rooni', discord: '555555555555555555' }])
    assert.deepEqual([...ctx.app.registry.keysFor('555555555555555555')], ['rooni'])
    assert.equal(ctx.app.registry.keysFor(LUNA.id).size, 0, 'cleared')
    const history = await readdir(path.join(ctx.root, 'website', 'history', 'people'))
    assert.equal(history.filter((n) => n.startsWith('luna.')).length, 1, 'the version before the change is there')
    assert.ok(new Set(history).size === history.length)
    const rev = ctx.app.registry.rev
    await ctx.app.registry.load()
    assert.equal(ctx.app.registry.rev, rev, 'what we wrote is what a reload sees')
  } finally {
    await ctx.close()
  }
})

test('registry: with writes off nothing changes, and a damaged person file only stops changes to that person', async () => {
  const off = await startApp({ photos: PHOTOS.slice(0, 1), people: PEOPLE, writeToBox: false })
  try {
    const rev = off.app.registry.rev
    await assert.rejects(off.app.registry.upsertPerson({ name: 'Rooni', discord: '' }), (err) => err.code === 'read_only')
    await assert.rejects(off.app.registry.setAccessMany([{ id: 'a', names: ['Luna'] }]), (err) => err.code === 'read_only')
    assert.equal(off.app.registry.rev, rev)
    assert.deepEqual(off.app.registry.list().map((p) => p.name), ['luna', 'mochi'])
  } finally {
    await off.close()
  }
  const damaged = await startApp({ photos: PHOTOS.slice(0, 1), people: PEOPLE, writeToBox: true })
  try {
    const file = path.join(damaged.root, 'website', 'people', 'luna', 'person.json')
    await writeFile(file, 'oops')
    await damaged.app.refresh()
    await assert.rejects(damaged.app.registry.upsertPerson({ name: 'Luna', discord: '' }), (err) => err.status === 409 && err.code === 'person_file_damaged')
    assert.equal(await readFile(file, 'utf8'), 'oops', 'the damaged file is left for a human')
    await damaged.app.registry.upsertPerson({ name: 'Rooni', discord: '' }) // everyone else carries on
    assert.ok((await readPeople(damaged.root)).some((p) => p.name === 'rooni'))
  } finally {
    await damaged.close()
  }
})

test('edit: a photo is not looked up by anything but a plain id', async () => {
  const ctx = await boot()
  try {
    await assert.rejects(edit(ctx, ['../a'], [{ field: 'event', mode: 'set', value: 'x' }]), (err) => err.code === 'bad_id')
    await assert.rejects(edit(ctx, ['a'], [{ field: 'event', mode: 'set', value: 'x' }, { field: 'file', mode: 'set', value: 'x' }]), (err) => err.code === 'unknown_field')
    const result = await edit(ctx, ['constructor', '__proto__x'.slice(2)], [{ field: 'event', mode: 'set', value: 'x' }])
    assert.deepEqual(result.results.map((r) => r.error), ['not_found', 'not_found'])
  } finally {
    await ctx.close()
  }
})

test('edit: signing in as admin is not needed for the pipeline itself, and the viewer rules still hold afterwards', async () => {
  const ctx = await boot()
  try {
    const { cookie } = await login(ctx, ADMIN)
    assert.equal((await get(ctx, '/api/me', { cookie })).status, 200)
    await edit(ctx, ['d'], [{ field: 'visibility', mode: 'set', value: 'private' }])
    assert.deepEqual((await (await get(ctx, '/api/photos', { cookie })).json()).photos.map((p) => p.id), ['a', 'b', 'c', 'd'], 'admin still sees it')
    assert.deepEqual((await (await get(ctx, '/api/photos')).json()).photos.map((p) => p.id), ['a', 'b'])
  } finally {
    await ctx.close()
  }
})

test('edit rules: a photo that stops being public stops being a favorite', () => {
  const fav = rec({ favorite: true })
  const unlisted = run(fav, [{ field: 'visibility', mode: 'set', value: 'unlisted' }])
  assert.deepEqual([unlisted.next.favorite, fieldsOf(unlisted)], [false, ['favorite', 'visibility']])
  assert.equal(run(fav, [{ field: 'visibility', mode: 'set', value: 'private' }]).next.favorite, false)
  assert.equal(run(rec({ visibility: 'private', private: true }), [{ field: 'favorite', mode: 'set', value: true }]).next.favorite, false, 'and cannot become one while it is private')
  assert.equal(run(fav, [{ field: 'event', mode: 'set', value: 'x' }]).next.favorite, true, 'public photos keep it')
})

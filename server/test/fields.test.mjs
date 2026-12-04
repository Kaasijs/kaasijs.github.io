// The metadata side, against the real exiftool on real (generated) JPEGs: what is written is what is read back.
import assert from 'node:assert/strict'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { FIELDS } from '../../shared/fields.js'
import { cleanList, cleanText, keywordsOf, normalizeTaken, recordFromTags, tagsFor, visibilityOf } from '../photos/fields.mjs'
import { createMetadata } from '../photos/metadata.mjs'
import { cleanup, makeJpeg, tmpdir } from './helpers.mjs'

const metadata = createMetadata()
let dir
before(async () => { dir = await tmpdir() })
after(async () => {
  await metadata.end()
  await cleanup(dir)
})

const BASE = { id: 'x', file: 'x.jpg', size: 1, stamp: null, sha: '', w: 0, h: 0 }
const BLANK = { description: '', photographer: '', copyright: '', event: '', city: '', country: '', taken: '', people: [], tags: [], private: false, unlisted: false, favorite: false }
let counter = 0
async function fresh() {
  const file = path.join(dir, `p${++counter}.jpg`)
  await makeJpeg(file)
  return file
}
const read = async (file) => recordFromTags(await metadata.read(file), BASE)
const write = (file, next, keys = Object.keys(next)) => metadata.write(file, tagsFor({ ...BLANK, ...next }, keys))

test('fields: the shared list and the exiftool side cover the same fields', () => {
  const keys = FIELDS.map((f) => f.key).sort()
  assert.deepEqual(keys, ['access', 'city', 'copyright', 'country', 'description', 'event', 'favorite', 'people', 'photographer', 'tags', 'taken', 'visibility'])
  // access lives in access.json, every other field must produce at least one exiftool tag
  for (const key of keys.filter((k) => k !== 'access')) {
    const next = { ...BLANK, description: 'x', photographer: 'x', copyright: 'x', event: 'x', city: 'x', country: 'x', taken: '2026-01-01T00:00:00', people: ['x'], tags: ['x'], private: true, favorite: true }
    assert.ok(Object.keys(tagsFor(next, [key])).length > 0, key)
  }
})

test('fields: every field survives a write and a read', async () => {
  const file = await fresh()
  const next = {
    description: 'Line one\nLine two', photographer: 'Mochi', copyright: '© Kaasijs 2026', event: 'EF30',
    city: 'Hamburg', country: 'Germany', taken: '2026-11-30T14:20:05', people: ['luna', 'mochi'], tags: ['EF30', 'rain'], private: true,
  }
  await write(file, next)
  const rec = await read(file)
  for (const [key, value] of Object.entries(next)) assert.deepEqual(rec[key], value, key)
})

test('fields: text is stored exactly as typed, entities and look-alike syntax included', async () => {
  const file = await fresh()
  for (const event of ['Tom &amp; Jerry & co &lt;b&gt; &#38;', '-overwrite_original', '@/etc/passwd', '<=/etc/passwd', '${Model} $Make', 'ünï — “quoted”']) {
    await write(file, { event }, ['event'])
    assert.equal((await read(file)).event, event)
  }
})

test('fields: clearing a field removes it, a list is replaced rather than added to', async () => {
  const file = await fresh()
  await write(file, { city: 'Rome', people: ['A', 'B'], tags: ['one', 'two'], city: 'Paris' })
  await write(file, { people: ['c'], tags: [], city: '' }, ['people', 'tags', 'city'])
  const rec = await read(file)
  assert.deepEqual(rec.people, ['c'])
  assert.deepEqual(rec.tags, [])
  assert.equal(rec.city, '')
})

test('fields: numeric keywords come back as text, and the private mark and the keywords do not disturb each other', async () => {
  const file = await fresh()
  await write(file, { tags: ['2026', 'rain'], private: true }, ['tags', 'private'])
  let rec = await read(file)
  assert.deepEqual(rec.tags, ['2026', 'rain'])
  assert.equal(rec.private, true)
  await write(file, { tags: ['2026', 'rain'], private: false }, ['tags', 'private'])
  rec = await read(file)
  assert.equal(rec.private, false)
  assert.deepEqual(rec.tags, ['2026', 'rain'])
})

test('fields: "private" is recognised wherever a tool put it, in any case, and nowhere else', async () => {
  const where = [
    ['XMP only (what the editor writes)', { Keywords: ['private'] }],
    ['IPTC only', { 'IPTC:Keywords': ['Private'] }],
    ['XMP-dc:Subject', { 'XMP-dc:Subject': ['holiday', 'PRIVATE'] }],
    ["Lightroom's hierarchical tags", { 'XMP-lr:HierarchicalSubject': ['Visibility|Private'] }],
    ['Windows keywords', { XPKeywords: 'holiday;private' }],
  ]
  for (const [name, tags] of where) {
    const file = await fresh()
    await metadata.write(file, tags)
    const rec = await read(file)
    assert.equal(rec.private, true, name)
    assert.equal(rec.tags.some((tag) => tag.toLowerCase() === 'private'), false, `${name}: never shown as a tag`)
  }
  const file = await fresh()
  await metadata.write(file, { Keywords: ['private party', 'not private', 'privately'] })
  const rec = await read(file)
  assert.equal(rec.private, false)
  assert.deepEqual(rec.tags, ['private party', 'not private', 'privately'])
  assert.equal((await read(await fresh())).private, false, 'no tags at all')
})

test('fields: keywordsOf merges every source once, in order', () => {
  assert.deepEqual(keywordsOf({ Keywords: ['a', 'B'], Subject: ['b', 'c'], XPKeywords: 'c; d', HierarchicalSubject: ['x|y|e'], TagsList: 'f|g' }), ['a', 'B', 'c', 'd', 'e', 'g'])
  assert.deepEqual(keywordsOf({ Keywords: [2026, 7] }), ['2026', '7'])
  assert.deepEqual(keywordsOf({}), [])
})

test('fields: the date taken', async () => {
  assert.equal(normalizeTaken('2026-11-30'), '2026-11-30T00:00:00')
  assert.equal(normalizeTaken('2026-11-30', '2025-01-01T14:20:05'), '2026-11-30T14:20:05', 'a date alone keeps the existing time')
  assert.equal(normalizeTaken('2026-11-30T09:05'), '2026-11-30T09:05:00')
  assert.equal(normalizeTaken(' 2026-11-30 09:05:07 '), '2026-11-30T09:05:07')
  for (const bad of ['', 'yesterday', '2026-13-01', '2026-02-30', '2026-11-31', '2026-11-30T24:00', '2026-11-30T10:61', '1800-01-01', '30-11-2026', '2026-11-30T10', '2026-11-30T10:00:00+01:00']) assert.equal(normalizeTaken(bad), null, bad)
  const file = await fresh()
  await write(file, { taken: normalizeTaken('2026-11-30', '') }, ['taken'])
  assert.equal((await read(file)).taken, '2026-11-30T00:00:00')
  await write(file, { taken: '' }, ['taken'])
  assert.equal((await read(file)).taken, '', 'cleared')
})

test('fields: values are cleaned and checked before they reach a file', () => {
  const nul = String.fromCharCode(0)
  const separator = String.fromCharCode(0x2028)
  assert.equal(cleanText(`  a${nul}b\u0007c   d\te${separator}f  `, { max: 50 }), 'abc d e f')
  assert.equal(cleanText('one\r\ntwo  \n\n three', { max: 50 }), 'one two three')
  assert.equal(cleanText('one\r\ntwo  \n three', { max: 50, multiline: true }), 'one\ntwo\nthree')
  assert.equal(cleanText(null, { max: 5 }), '')
  assert.throws(() => cleanText('x'.repeat(6), { max: 5 }), (err) => err.status === 400 && err.code === 'too_long')
  assert.deepEqual(cleanList([' Luna ', 'luna', 'Mochi', '', 'ＬＵＮＡ'], { max: 5, itemMax: 10 }), ['Luna', 'Mochi'])
  assert.deepEqual(cleanList([' Luna ', 'luna', 'Mochi', '', 'ＬＵＮＡ'], { max: 5, itemMax: 10, lower: true }), ['luna', 'mochi'], 'names (lower: true) are lowercase')
  assert.throws(() => cleanList(['a', 'b', 'c'], { max: 2, itemMax: 5 }), (err) => err.code === 'too_many')
  assert.throws(() => cleanList(['x'.repeat(11)], { max: 2, itemMax: 10 }), (err) => err.code === 'too_long')
})

test('fields: unlisted and favorite are reserved keywords too, and private wins over unlisted', async () => {
  const file = await fresh()
  await write(file, { tags: ['rain'], unlisted: true, favorite: true }, ['tags', 'visibility', 'favorite'])
  let rec = await read(file)
  assert.deepEqual([rec.private, rec.unlisted, rec.favorite, rec.tags], [false, true, true, ['rain']], 'read back as flags, never as tags')
  await metadata.write(file, { Keywords: ['rain', 'Unlisted', 'PRIVATE', 'Favorite'] })
  rec = await read(file)
  assert.deepEqual([rec.private, rec.unlisted, rec.favorite, rec.tags], [true, false, true, ['rain']], 'any case, and a file that says both is private')
  await write(file, { tags: ['rain'] }, ['tags', 'visibility', 'favorite'])
  rec = await read(file)
  assert.deepEqual([rec.private, rec.unlisted, rec.favorite], [false, false, false], 'public again')
  assert.equal(visibilityOf({ private: true, unlisted: true }), 'private')
  assert.equal(visibilityOf({ unlisted: true }), 'unlisted')
  assert.equal(visibilityOf({}), 'public')
})

test('fields: only the fields that changed produce tags', () => {
  assert.deepEqual(Object.keys(tagsFor({ ...BLANK, city: 'Paris' }, ['city'])), ['City'])
  assert.deepEqual(Object.keys(tagsFor({ ...BLANK, private: true, tags: ['a'] }, ['visibility'])), ['Keywords'])
  assert.deepEqual(tagsFor({ ...BLANK, private: true, tags: ['a'] }, ['tags']).Keywords, ['a', 'private'], 'the keyword list is always written whole')
  assert.deepEqual(tagsFor(BLANK, []), {})
})

test('fields: a title typed into a photo file by other software is not part of the record, and is never written or cleared', async () => {
  const file = await fresh()
  await metadata.write(file, { 'XMP-dc:Title': 'a leftover title', 'IPTC:ObjectName': 'an object name' })
  const rec = await read(file)
  assert.equal('title' in rec, false)
  await write(file, { ...rec, city: 'Paris' }, ['city'])
  const tags = await metadata.read(file)
  assert.equal(tags.Title, 'a leftover title', 'what was already inside stays as it is')
}
)

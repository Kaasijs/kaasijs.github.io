// Moving a box from the old layout to the new one: nothing is lost, nothing is overwritten, and it can be undone.
import assert from 'node:assert/strict'
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { migrate, readOldPeople, undo } from '../migrate.mjs'
import { createLocalStorage } from '../storage/local.mjs'
import { cleanup, tmpdir } from './helpers.mjs'

// the people file as it was pasted by hand: no comma after the kaasijs block, and a placeholder where the Discord ID goes
const OLD_PEOPLE = `[
  { "name": "boy", "discord": "512951111111111111" },
  {
    "name": "Kaasijs",
    "discord": "YOUR_DISCORD_USER_ID",
    "card": { "tagline": "hi", "avatar": "0123456789abcdef.glb" }
  }
  { "name": "rooni", "discord": "211238222222222222" }
]`

async function legacyBox() {
  const root = await tmpdir()
  const put = async (file, text) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true })
    await writeFile(path.join(root, file), text)
  }
  await put('photos/originals/a.jpg', 'A')
  await put('photos/originals/b.jpg', 'B')
  await put('photos/originals/bad name.jpg', 'X') // an unusual name stays where it is
  await put('photos/web/a-480.webp', 'w')
  await put('photos/trash/old.jpg', 't')
  await put('photos/meta/index.json', '{"v":1}')
  await put('photos/meta/access.json', '{"a":["boy"]}')
  await put('photos/meta/people.json', OLD_PEOPLE)
  await put('photos/meta/history/people.1.json', 'h')
  await put('photos/avatars/0123456789abcdef.glb', 'glb')
  await put('photos/avatars/ffffffffffffffff.glb', 'orphan')
  return root
}
const tree = async (root, dir = '') => {
  const out = []
  for (const entry of await readdir(path.join(root, dir), { withFileTypes: true })) {
    const rel = path.posix.join(dir, entry.name)
    if (entry.isDirectory()) out.push(...(await tree(root, rel)))
    else out.push(rel)
  }
  return out.sort()
}

test('the old people file is read even with the missing comma, and says so', () => {
  const { entries, repaired } = readOldPeople(OLD_PEOPLE)
  assert.equal(entries.length, 3)
  assert.equal(repaired, true)
  assert.equal(readOldPeople('[{"name":"a"}]').repaired, false)
  assert.throws(() => readOldPeople('[{"name": }'), /cannot be read/)
  assert.throws(() => readOldPeople('{"name":"a"}'), /cannot be read/)
})

test('a dry run changes nothing and reports what would move', async (t) => {
  const root = await legacyBox()
  t.after(() => cleanup(root))
  const before = await tree(root)
  const report = await migrate(createLocalStorage(root))
  assert.deepEqual(await tree(root), before)
  assert.equal(report.applied, false)
  assert.equal(report.repaired, true)
  assert.equal(report.moves.length, 10, 'every file but the one with an unusual name (listed as skipped) and the new person files')
  assert.deepEqual(report.skipped.map((s) => s.reason), ['unusual file name'])
  assert.deepEqual(report.people.find((p) => p.name === 'kaasijs'), { name: 'kaasijs', folder: 'kaasijs', droppedDiscord: 'YOUR_DISCORD_USER_ID' })
})

test('applying moves everything into the new layout, keeps the avatar with its person, and writes a manifest', async (t) => {
  const root = await legacyBox()
  t.after(() => cleanup(root))
  const report = await migrate(createLocalStorage(root), { apply: true, stamp: 'T1' })
  assert.deepEqual(await tree(root), [
    'photos/originals/bad name.jpg',
    'website/history/migration-T1.json',
    'website/history/people-before-migration.json',
    'website/history/people.1.json',
    'website/people/boy/person.json',
    'website/people/kaasijs/avatar-0123456789abcdef.glb',
    'website/people/kaasijs/person.json',
    'website/people/rooni/person.json',
    'website/photos/access.json',
    'website/photos/index.json',
    'website/photos/original/a.jpg',
    'website/photos/original/b.jpg',
    'website/photos/web/a-480.webp',
    'website/trash/avatar-ffffffffffffffff.unused.glb',
    'website/trash/old.jpg',
  ])
  const kaasijs = JSON.parse(await readFile(path.join(root, 'website/people/kaasijs/person.json'), 'utf8'))
  assert.deepEqual(kaasijs, { name: 'kaasijs', card: { tagline: 'hi', avatar: '0123456789abcdef.glb' } }, 'the placeholder is not a Discord ID')
  assert.equal(JSON.parse(await readFile(path.join(root, 'website/people/boy/person.json'), 'utf8')).discord, '512951111111111111')
  assert.deepEqual(JSON.parse(await readFile(path.join(root, 'website/history/migration-T1.json'), 'utf8')).moves, report.manifest.moves)
})

test('running it twice is harmless, and undo puts every file back', async (t) => {
  const root = await legacyBox()
  t.after(() => cleanup(root))
  const storage = createLocalStorage(root)
  const before = await tree(root)
  const first = await migrate(storage, { apply: true, stamp: 'T1' })
  const second = await migrate(storage, { apply: true, stamp: 'T2' })
  assert.equal(second.moves.length, 0)
  assert.equal(second.counts.peopleFiles, 0, 'no person file is written twice')

  const back = await undo(storage, first.manifest, { apply: true })
  assert.equal(back.moves.length, first.moves.length)
  const after = (await tree(root)).filter((file) => !file.startsWith('website/people/') && !file.startsWith('website/history/migration-'))
  assert.deepEqual(after, before, 'the old layout is whole again')
})

test('an existing file at the new place is never overwritten', async (t) => {
  const root = await legacyBox()
  t.after(() => cleanup(root))
  await mkdir(path.join(root, 'website/photos/original'), { recursive: true })
  await writeFile(path.join(root, 'website/photos/original/a.jpg'), 'NEW')
  const report = await migrate(createLocalStorage(root), { apply: true, stamp: 'T1' })
  assert.equal(await readFile(path.join(root, 'website/photos/original/a.jpg'), 'utf8'), 'NEW')
  assert.equal(await readFile(path.join(root, 'photos/originals/a.jpg'), 'utf8'), 'A', 'the old one stays where it was')
  assert.ok(report.skipped.some((s) => s.from === '/photos/originals/a.jpg'))
})

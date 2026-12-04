// People live one per folder: saving never loses what is already there, one bad file hides only that person, and a card needs no Discord ID.
import assert from 'node:assert/strict'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, login, readPeople, startApp } from './helpers.mjs'

let ctx
let admin
before(async () => {
  ctx = await startApp({
    photos: [{ name: 'p1', fields: { title: 'Nova day', people: ['Nova'] } }],
    people: [{ name: 'Luna', discord: LUNA.id }],
    writeToBox: true,
  })
  admin = (await login(ctx, ADMIN)).cookie
})
after(() => ctx.close())

const send = (method, pathname, body, cookie = admin) =>
  fetch(`${ctx.url}${pathname}`, { method, headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const personFile = (folder) => path.join(ctx.root, 'website', 'people', folder, 'person.json')

test('a hand edit on the box survives the next save from the site', async () => {
  await writeFile(personFile('luna'), JSON.stringify({ name: 'Luna', discord: LUNA.id, card: { bio: 'written by hand' } }))
  assert.equal((await send('PUT', '/api/admin/cards/luna', { tagline: 'hi' })).status, 200)
  const [luna] = await readPeople(ctx.root)
  assert.deepEqual(luna, { name: 'luna', discord: LUNA.id, card: { tagline: 'hi' } }, 'the card is what was sent, the Discord ID is still there')
  assert.equal(JSON.parse(await readFile(personFile('luna'), 'utf8')).name, 'luna')
})

test('a person added by hand on the box is picked up before a save', async () => {
  await send('PUT', '/api/admin/people', { name: 'mochi' }) // makes sure there is a second person
  await writeFile(personFile('mochi'), JSON.stringify({ name: 'mochi', discord: '222222222222222222' }))
  assert.equal((await send('PUT', '/api/admin/cards/mochi', { tagline: 'x' })).status, 200)
  assert.equal((await readPeople(ctx.root)).find((p) => p.name === 'mochi').discord, '222222222222222222')
})

test('a Discord ID with stray spaces is kept', async () => {
  await writeFile(personFile('luna'), JSON.stringify({ name: 'Luna', discord: ` ${LUNA.id} ` }))
  assert.equal((await send('PUT', '/api/admin/cards/luna', { tagline: 'again' })).status, 200)
  assert.equal((await readPeople(ctx.root)).find((p) => p.name === 'luna').discord, LUNA.id)
})

test('one broken person file hides only that person and is refused for writes, with the reason listed', async () => {
  await send('PUT', '/api/admin/people', { name: 'rooni' })
  await writeFile(personFile('rooni'), '{ "name": "rooni" "discord": "1" }') // a missing comma
  await ctx.app.registry.load()
  const people = await (await fetch(`${ctx.url}/api/admin/people`, { headers: { Cookie: admin } })).json()
  assert.equal(people.problems.length, 1)
  assert.equal(people.problems[0].folder, 'rooni')
  assert.match(people.problems[0].message, /JSON/)
  assert.ok(ctx.app.registry.list().some((p) => p.name === 'luna'), 'everyone else is still there')

  assert.equal((await send('PUT', '/api/admin/people', { name: 'rooni', discord: '' })).status, 409, 'writes for that person are refused')
  assert.equal(await readFile(personFile('rooni'), 'utf8'), '{ "name": "rooni" "discord": "1" }', 'and the file is left alone')
  assert.equal((await send('PUT', '/api/admin/cards/luna', { tagline: 'still works' })).status, 200)
})

test('a name only tagged in photos has a card for the admin, and saving it adds the person without a Discord ID', async () => {
  assert.equal((await fetch(`${ctx.url}/api/cards/nova`)).status, 404, 'not public until it is saved')
  assert.equal((await fetch(`${ctx.url}/api/cards/nova`, { headers: { Cookie: admin } })).status, 200, 'but an admin can open it')

  assert.equal((await send('PUT', '/api/admin/cards/nova', { tagline: 'photo fan', sections: ['pricesheet'], prices: [{ title: 'fullbody', price: '€25' }] })).status, 200)
  assert.deepEqual((await readPeople(ctx.root)).find((p) => p.name === 'nova'), { name: 'nova', card: { tagline: 'photo fan', blocks: [{ type: 'pricesheet', items: [{ title: 'fullbody', price: '€25' }] }] } })
  assert.equal((await (await fetch(`${ctx.url}/api/cards/nova`)).json()).card.tagline, 'photo fan', 'public now')
})

test('a name nobody knows still has no card, even for an admin', async () => {
  assert.equal((await send('PUT', '/api/admin/cards/nobody', { tagline: 'x' })).status, 404)
})

test('folders are made safe and never clash', async () => {
  await send('PUT', '/api/admin/people', { name: 'Mo Chi!' })
  await send('PUT', '/api/admin/people', { name: 'mo-chi' })
  const folders = await readdir(path.join(ctx.root, 'website', 'people'))
  assert.ok(folders.includes('mo-chi') && folders.includes('mo-chi-2'), folders.join(', '))
})

// Headpets: the bot sends the petted person a direct message, at most once in a while, and a card can have a background colour.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, MOCHI, login, startApp } from './helpers.mjs'

const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }, { name: 'Rooni' }]

let ctx
let lunaCookie
before(async () => {
  ctx = await startApp({ people: PEOPLE, writeToBox: true, env: { DISCORD_BOT_TOKEN: 'test-bot', HEADPET_DM_MINUTES: '10' } })
  lunaCookie = (await login(ctx, LUNA)).cookie
})
after(() => ctx.close())

const pet = (name, { cookie, origin = ctx.origin } = {}) =>
  fetch(`${ctx.url}/api/cards/${name}/headpets`, { method: 'POST', headers: { ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}) } })
const settle = () => new Promise((resolve) => setTimeout(resolve, 50)) // the message is sent after the answer
const sent = () => ctx.discord.messages.splice(0)

test('petting a card sends its person a direct message, and says who it was when they are signed in', async () => {
  assert.equal((await pet('mochi')).status, 204)
  await settle()
  assert.deepEqual(sent(), [{ to: MOCHI.id, content: 'Someone gave your avatar headpets 💗' }])

  assert.equal((await pet('luna', { cookie: (await login(ctx, ADMIN)).cookie })).status, 204)
  await settle()
  assert.deepEqual(sent(), [{ to: LUNA.id, content: `**${ADMIN.username}** gave your avatar headpets 💗` }])
})

test('only one message per person in the cooldown, and none for petting your own avatar', async () => {
  await pet('rooni')
  await pet('luna', { cookie: lunaCookie })
  await settle()
  assert.deepEqual(sent(), [], 'rooni has no Discord account and luna petted herself')

  await pet('mochi') // Mochi was already told in the first test
  await settle()
  assert.deepEqual(sent(), [])
})

test('a pet is refused from another website, and an unknown card is not found', async () => {
  assert.equal((await pet('luna', { origin: 'https://evil.example' })).status, 403)
  assert.equal((await pet('luna', { origin: null })).status, 403)
  assert.equal((await pet('nobody')).status, 404)
})

test('without a bot token nothing is sent but the answer is the same', async () => {
  const quiet = await startApp({ people: PEOPLE })
  try {
    const res = await fetch(`${quiet.url}/api/cards/luna/headpets`, { method: 'POST', headers: { Origin: quiet.origin } })
    assert.equal(res.status, 204)
    await settle()
    assert.deepEqual(quiet.discord.messages, [])
  } finally {
    await quiet.close()
  }
})

test('a card background is a #rrggbb colour; anything else is refused and an empty one clears it', async () => {
  const cookie = (await login(ctx, ADMIN)).cookie
  const put = (background) =>
    fetch(`${ctx.url}/api/admin/cards/rooni`, { method: 'PUT', headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ background }) })

  const ok = await put('#FFD6E8')
  assert.equal((await ok.json()).card.background, '#ffd6e8')
  assert.equal((await (await fetch(`${ctx.url}/api/cards/rooni`)).json()).card.background, '#ffd6e8')

  for (const bad of ['red', '#fff', 'url(x)', 'javascript:1', 5]) assert.equal((await put(bad)).status, 400, String(bad))
  assert.equal((await (await fetch(`${ctx.url}/api/cards/rooni`)).json()).card.background, '#ffd6e8', 'a refused change changes nothing')

  assert.equal((await (await put('')).json()).card.background, '')
})

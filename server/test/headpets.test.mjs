// Headpets: the bot sends the petted person a direct message, merged when the same visitor keeps petting, and a card can have a background colour.
import assert from 'node:assert/strict'
import test, { after, before } from 'node:test'
import { ADMIN, LUNA, MOCHI, login, startApp } from './helpers.mjs'

const PEOPLE = [{ name: 'Luna', discord: LUNA.id }, { name: 'Mochi', discord: MOCHI.id }, { name: 'Rooni' }]

let ctx
let lunaCookie
before(async () => {
  ctx = await startApp({ people: PEOPLE, writeToBox: true, env: { DISCORD_BOT_TOKEN: 'test-bot', HEADPET_SECONDS: '0' } })
  lunaCookie = (await login(ctx, LUNA)).cookie
})
after(() => ctx.close())

const PAGE = () => `${ctx.origin}/card/mochi`
const pet = (name, { cookie, ip = '203.0.113.5', page = PAGE(), origin = ctx.origin } = {}) =>
  fetch(`${ctx.url}/api/cards/${name}/headpets`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(origin ? { Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify({ page }),
  })
const settle = () => new Promise((resolve) => setTimeout(resolve, 50)) // the message is sent after the answer
const sent = () => ctx.discord.messages.map(({ to, content }) => ({ to, content }))
const reset = () => ctx.discord.messages.splice(0)

test('a signed-out pet names the IP address and the page, a signed-in one the display name', async () => {
  reset()
  assert.equal((await pet('mochi')).status, 204)
  await settle()
  assert.deepEqual(sent(), [{ to: MOCHI.id, content: `**203.0.113.5** gave you headpets on ${PAGE()}` }])

  reset()
  await pet('luna', { cookie: (await login(ctx, ADMIN)).cookie, page: `${ctx.origin}/` })
  await settle()
  assert.deepEqual(sent(), [{ to: LUNA.id, content: `**${ADMIN.username}** gave you headpets on ${ctx.origin}/` }])
})

test('more pets by the same visitor on the same page edit the message instead of sending a new one', async () => {
  reset()
  for (let i = 0; i < 5; i++) await pet('mochi', { ip: '203.0.113.9' })
  await settle()
  assert.deepEqual(sent(), [{ to: MOCHI.id, content: `**203.0.113.9** gave you headpets on ${PAGE()} (5x)` }])

  await pet('mochi', { ip: '203.0.113.10' }) // somebody else: a new message
  await settle()
  assert.equal(ctx.discord.messages.length, 2)
  assert.equal(ctx.discord.messages[1].content, `**203.0.113.10** gave you headpets on ${PAGE()}`)
})

test('petting your own avatar sends a message too, and a person without a Discord ID gets none', async () => {
  reset()
  await pet('luna', { cookie: lunaCookie, page: `${ctx.origin}/card/luna` })
  await pet('rooni')
  await settle()
  assert.deepEqual(sent(), [{ to: LUNA.id, content: `**${LUNA.username}** gave you headpets on ${ctx.origin}/card/luna` }])
})

test('a page that is not on our website is replaced by our own address', async () => {
  reset()
  await pet('mochi', { ip: '203.0.113.20', page: 'https://evil.example/phish' })
  await settle()
  assert.equal(sent()[0].content, `**203.0.113.20** gave you headpets on ${ctx.origin}`)
})

test('one pet per IP address counts in the wait, the rest are dropped', async () => {
  const slow = await startApp({ people: PEOPLE, writeToBox: true, env: { DISCORD_BOT_TOKEN: 'test-bot', HEADPET_SECONDS: '60' } })
  try {
    const go = (ip) => fetch(`${slow.url}/api/cards/mochi/headpets`, { method: 'POST', headers: { Origin: slow.origin, 'Content-Type': 'application/json', 'X-Forwarded-For': ip }, body: '{}' })
    await go('198.51.100.1')
    await go('198.51.100.1')
    await go('198.51.100.2')
    await settle()
    assert.deepEqual(slow.discord.messages.map((m) => m.content.split('**')[1]), ['198.51.100.1', '198.51.100.2'])
  } finally {
    await slow.close()
  }
})

test('a pet is refused from another website, and an unknown card is not found', async () => {
  assert.equal((await pet('luna', { origin: 'https://evil.example' })).status, 403)
  assert.equal((await pet('luna', { origin: null })).status, 403)
  assert.equal((await pet('nobody')).status, 404)
})

test('without a bot token nothing is sent but the answer is the same', async () => {
  const quiet = await startApp({ people: PEOPLE })
  try {
    const res = await fetch(`${quiet.url}/api/cards/luna/headpets`, { method: 'POST', headers: { Origin: quiet.origin, 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(res.status, 204)
    await settle()
    assert.deepEqual(quiet.discord.messages, [])
  } finally {
    await quiet.close()
  }
})

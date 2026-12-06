// Registering someone fetches their Discord picture; signing in does it too for a registered person without one.
import assert from 'node:assert/strict'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import sharp from 'sharp'
import { ADMIN, LUNA, MOCHI, login, startApp } from './helpers.mjs'

const settle = () => new Promise((resolve) => setTimeout(resolve, 400)) // the picture is fetched after the answer
const register = (ctx, cookie, body) =>
  fetch(`${ctx.url}/api/admin/people`, { method: 'PUT', headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const picture = (ctx, name) => fetch(`${ctx.url}/api/profiles/${name}`)

test('registering a person with a Discord ID fetches their picture as a small WebP in their folder', async () => {
  const ctx = await startApp({ writeToBox: true, env: { DISCORD_BOT_TOKEN: 'test-bot' } })
  try {
    ctx.discord.avatars.set(LUNA.id, 'abc123')
    const cookie = (await login(ctx, ADMIN)).cookie
    assert.equal((await register(ctx, cookie, { name: 'Luna', discord: LUNA.id })).status, 200)
    await settle()
    const res = await picture(ctx, 'luna')
    assert.equal(res.status, 200)
    assert.equal(res.headers.get('content-type'), 'image/webp')
    const meta = await sharp(Buffer.from(await res.arrayBuffer())).metadata()
    assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 256, 256])
    assert.ok((await readdir(path.join(ctx.root, 'website', 'people', 'luna'))).includes('profile.webp'), 'kept on the box')
  } finally { await ctx.close() }
})

test('nothing is fetched for someone without a Discord ID, without a Discord picture, or twice', async () => {
  const ctx = await startApp({ writeToBox: true, env: { DISCORD_BOT_TOKEN: 'test-bot' } })
  try {
    ctx.discord.avatars.set(LUNA.id, 'abc123') // Mochi has none
    const cookie = (await login(ctx, ADMIN)).cookie
    await register(ctx, cookie, { name: 'Rooni' })
    await register(ctx, cookie, { name: 'Mochi', discord: MOCHI.id })
    await register(ctx, cookie, { name: 'Luna', discord: LUNA.id })
    await settle()
    assert.deepEqual(ctx.discord.downloads, [LUNA.id])
    assert.equal((await picture(ctx, 'rooni')).status, 404)
    assert.equal((await picture(ctx, 'mochi')).status, 404)

    await register(ctx, cookie, { name: 'Luna', discord: LUNA.id }) // saved again: she already has one
    await settle()
    assert.deepEqual(ctx.discord.downloads, [LUNA.id])
    assert.equal((await picture(ctx, 'nobody')).status, 404)
  } finally { await ctx.close() }
})

test('without a bot token registering fetches nothing, but signing in does for a registered person', async () => {
  const ctx = await startApp({ writeToBox: true, people: [{ name: 'Luna', discord: LUNA.id }] })
  try {
    const cookie = (await login(ctx, ADMIN)).cookie
    await register(ctx, cookie, { name: 'Mochi', discord: MOCHI.id })
    await settle()
    assert.deepEqual(ctx.discord.downloads, [])

    ctx.discord.as({ ...LUNA, avatar: 'def456' }) // the sign-in tells us the picture, no bot needed
    await login(ctx, { ...LUNA, avatar: 'def456' })
    await settle()
    assert.deepEqual(ctx.discord.downloads, [LUNA.id])
    assert.equal((await picture(ctx, 'luna')).status, 200)
  } finally { await ctx.close() }
})

test('with writes off nothing is stored', async () => {
  const ctx = await startApp({ env: { DISCORD_BOT_TOKEN: 'test-bot' } })
  try {
    ctx.discord.avatars.set(LUNA.id, 'abc123')
    const cookie = (await login(ctx, ADMIN)).cookie
    await register(ctx, cookie, { name: 'Luna', discord: LUNA.id }) // read-only server
    await settle()
    assert.equal((await picture(ctx, 'luna')).status, 404)
  } finally { await ctx.close() }
})

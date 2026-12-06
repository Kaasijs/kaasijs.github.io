// Shared by the tests: temp folders, JPEG fixtures, a mock Discord, and a whole app running in-process against a local folder
// (standing in for the Storage Box). Nothing here needs the network, the box or real credentials.
import { randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { createApp } from '../app.mjs'
import { loadConfig } from '../config.mjs'
import { folderFor } from '../layout.mjs'
import { tagsFor } from '../photos/fields.mjs'
import { createMetadata } from '../photos/metadata.mjs'
import { createLocalStorage } from '../storage/local.mjs'

// wraps a storage so every call is recorded as { name, args }; fail(name) makes that method throw from then on
export function counted(storage) {
  const calls = []
  const broken = new Map()
  const wrapped = Object.fromEntries(Object.entries(storage).map(([name, fn]) => [name, (...args) => {
    calls.push({ name, args })
    return broken.has(name) ? Promise.reject(broken.get(name)) : fn(...args)
  }]))
  return Object.assign(wrapped, { calls, fail: (name, error) => broken.set(name, error), heal: (name) => broken.delete(name), count: (name) => calls.filter((c) => c.name === name).length })
}

export const tmpdir = () => mkdtemp(path.join(os.tmpdir(), 'photo-test-'))
// temp folders: Windows sometimes holds a file a moment longer, so retry, and never fail a test over leftovers in the OS temp folder
export const cleanup = (...dirs) => Promise.all(dirs.map((dir) => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }).catch(() => {})))

export const ADMIN = { id: '999999999999999999', username: 'admin' }
export const LUNA = { id: '111111111111111111', username: 'luna' }
export const MOCHI = { id: '222222222222222222', username: 'mochi' }
export const STRANGER = { id: '333333333333333333', username: 'stranger' }

export async function makeJpeg(file, { width = 60, height = 40, color = '#cc3366' } = {}) {
  await mkdir(path.dirname(file), { recursive: true })
  await sharp({ create: { width, height, channels: 3, background: color } }).jpeg().toFile(file)
}

const BLANK = { description: '', photographer: '', copyright: '', event: '', city: '', country: '', taken: '', people: [], tags: [], private: false, unlisted: false, favorite: false }

// a JPEG in <root>/photos/originals with the given fields written into it (through the same code the editor will use)
export async function addPhoto(root, metadata, name, fields = {}, look = {}) {
  const file = path.join(root, 'website', 'photos', 'original', `${name}.jpg`)
  await makeJpeg(file, look)
  const keys = Object.keys(fields).map((key) => (key === 'private' || key === 'unlisted' ? 'visibility' : key)) // the flags are written as one field
  if (keys.length) await metadata.write(file, tagsFor({ ...BLANK, ...fields }, keys))
  return file
}

// One folder per person, like the box: /website/people/<folder>/person.json
export async function writePeople(root, people) {
  for (const person of people) await writeJson(root, `/website/people/${folderFor(person.name.toLowerCase(), new Set())}/person.json`, { ...person, name: person.name.toLowerCase() })
}
export async function readPeople(root) {
  const dir = path.join(root, 'website', 'people')
  const found = []
  for (const folder of await readdir(dir).catch(() => [])) {
    try { found.push(JSON.parse(await readFile(path.join(dir, folder, 'person.json'), 'utf8'))) } catch { /* a file that is missing or broken is not a person */ }
  }
  return found.sort((a, b) => a.name.localeCompare(b.name))
}

export async function writeJson(root, remote, data) {
  const file = path.join(root, ...remote.split('/').filter(Boolean))
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(data))
}

// A Discord that approves whoever .as() was last called with. /authorize redirects straight back with a code, like a user clicking "Authorize".
export async function startDiscord() {
  let user = LUNA
  const codes = new Map()
  const messages = []
  const avatars = new Map() // Discord ID -> avatar hash, for the bot's lookup
  const downloads = [] // the avatar pictures that were fetched: [Discord ID]
  const text = async (req) => { let body = ''; for await (const chunk of req) body += chunk; return body }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://discord.test')
    const reply = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
    if (url.pathname === '/authorize') {
      const back = new URL(url.searchParams.get('redirect_uri'))
      const code = randomUUID()
      codes.set(code, user)
      back.searchParams.set('code', code)
      back.searchParams.set('state', url.searchParams.get('state'))
      res.writeHead(302, { Location: back.href })
      return res.end()
    }
    if (url.pathname === '/api/oauth2/token') {
      let body = ''
      for await (const chunk of req) body += chunk
      const code = new URLSearchParams(body).get('code')
      return codes.has(code) ? reply(200, { access_token: `tok-${code}` }) : reply(400, { error: 'invalid_grant' })
    }
    if (url.pathname === '/api/users/@me') {
      const who = codes.get(String(req.headers.authorization ?? '').replace('Bearer tok-', ''))
      return who ? reply(200, who) : reply(401, {})
    }
    const lookup = /^\/api\/users\/(\d+)$/.exec(url.pathname)
    if (req.method === 'GET' && lookup) {
      if (req.headers.authorization !== 'Bot test-bot') return reply(401, {})
      return reply(200, { id: lookup[1], avatar: avatars.get(lookup[1]) ?? null })
    }
    const picture = /^\/cdn\/avatars\/(\d+)\/(\w+)\.png$/.exec(url.pathname)
    if (picture) {
      downloads.push(picture[1])
      const png = await sharp({ create: { width: 512, height: 512, channels: 3, background: '#3366cc' } }).png().toBuffer()
      res.writeHead(200, { 'Content-Type': 'image/png' })
      return res.end(png)
    }
    if (req.method === 'POST' && url.pathname === '/api/users/@me/channels') {
      const { recipient_id } = JSON.parse(await text(req))
      return reply(200, { id: `dm-${recipient_id}` })
    }
    const sent = /^\/api\/channels\/dm-(\d+)\/messages$/.exec(url.pathname)
    if (req.method === 'POST' && sent) {
      if (req.headers.authorization !== 'Bot test-bot') return reply(401, {})
      messages.push({ id: `m${messages.length + 1}`, to: sent[1], content: JSON.parse(await text(req)).content })
      return reply(200, { id: messages.at(-1).id })
    }
    const edited = /^\/api\/channels\/dm-(\d+)\/messages\/(m\d+)$/.exec(url.pathname)
    if (req.method === 'PATCH' && edited) {
      const message = messages.find((m) => m.id === edited[2])
      if (req.headers.authorization !== 'Bot test-bot' || !message) return reply(404, {})
      message.content = JSON.parse(await text(req)).content
      return reply(200, { id: message.id })
    }
    reply(404, {})
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return {
    avatars, // set(discordId, hash) to give someone a picture
    downloads, // whose pictures were fetched
    messages, // what the bot sent: [{ to: Discord ID, content }]
    origin: `http://127.0.0.1:${server.address().port}`,
    as(next) { user = next },
    close() { server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)) },
  }
}

// options: photos [{ name, fields }], people [{ name, discord }], access { photoId: [names] }, env (config overrides), writeToBox,
// wrapStorage / wrapMetadata (decorate them, to count calls or make them fail), load: false (leave the app before its first sync)
export async function startApp({ photos = [], people, access, env = {}, writeToBox = false, wrapStorage = (s) => s, wrapMetadata = (m) => m, load = true } = {}) {
  const root = await tmpdir()
  const data = await tmpdir()
  const metadata = createMetadata()
  for (const photo of photos) await addPhoto(root, metadata, photo.name, photo.fields)
  if (people) await writePeople(root, people)
  if (access) await writeJson(root, '/website/photos/access.json', access)

  const discord = await startDiscord()
  let handler = (req, res) => { res.writeHead(503); res.end() }
  const server = createServer((req, res) => handler(req, res))
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const url = `http://127.0.0.1:${server.address().port}`

  const cfg = loadConfig({
    SESSION_SECRET: 's'.repeat(40),
    DISCORD_CLIENT_ID: 'client',
    DISCORD_CLIENT_SECRET: 'secret',
    ADMIN_DISCORD_IDS: ADMIN.id,
    BASE_URL: url,
    LOCAL_STORAGE_DIR: root,
    DATA_DIR: data,
    DISCORD_API: `${discord.origin}/api`,
    DISCORD_CDN: `${discord.origin}/cdn`,
    DISCORD_AUTHORIZE_URL: `${discord.origin}/authorize`,
    WRITE_TO_BOX: writeToBox ? '1' : '0',
    ...env,
  })
  const logs = []
  const app = createApp(cfg, { metadata: wrapMetadata(metadata), storage: wrapStorage(createLocalStorage(root)), log: (event) => logs.push(event) })
  handler = app.handle
  if (load) {
    await Promise.all([app.registry.load(), app.store.load()])
    await app.sync.run()
  }

  return {
    url, cfg, app, root, data, discord, metadata, logs,
    origin: cfg.siteOrigins[0], // an Origin header the server accepts
    async close() {
      server.closeAllConnections()
      await new Promise((resolve) => server.close(resolve))
      await discord.close()
      await app.close()
      await cleanup(root, data)
    },
  }
}

// "name=value; name2=value2" from a response's Set-Cookie headers (attributes dropped, expired cookies left out)
export const cookiesOf = (res) => res.headers.getSetCookie().filter((line) => !/Max-Age=0(;|$)/i.test(line)).map((line) => line.split(';')[0]).join('; ')

// Signs in as the given Discord user, the way a browser does (login -> Discord -> callback).
// -> { cookie, response }: the Cookie header to send afterwards, and the callback's own response.
export async function login(ctx, user, returnTo = `${ctx.origin}/gallery`) {
  ctx.discord.as(user)
  const first = await fetch(`${ctx.url}/auth/login?return=${encodeURIComponent(returnTo)}`, { redirect: 'manual' })
  const toDiscord = await fetch(first.headers.get('location'), { redirect: 'manual' })
  const response = await fetch(toDiscord.headers.get('location'), { redirect: 'manual', headers: { Cookie: cookiesOf(first) } })
  return { cookie: cookiesOf(response), response }
}

export const get = (ctx, pathname, { cookie, headers = {} } = {}) =>
  fetch(`${ctx.url}${pathname}`, { redirect: 'manual', headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers } })

import assert from 'node:assert/strict'
import test from 'node:test'
import { loadConfig, nativePath } from '../config.mjs'
import { fileToId, isSafe, parseImageName } from '../ids.mjs'
import { createQueue } from '../queue.mjs'

const good = {
  SESSION_SECRET: 's'.repeat(32), DISCORD_CLIENT_ID: 'id', DISCORD_CLIENT_SECRET: 'secret', ADMIN_DISCORD_IDS: '123456789012345678',
  HETZNER_HOST: 'h', HETZNER_USER: 'u', HETZNER_SSH_KEY_PATH: 'k',
}

test('config: defaults are safe ones', () => {
  const cfg = loadConfig(good)
  assert.equal(cfg.host, '127.0.0.1', 'only reachable from this machine, a tunnel connects locally')
  assert.equal(cfg.writeToBox, false)
  assert.equal(cfg.syncMinutes, 10)
  assert.equal(cfg.baseUrl, 'http://localhost:8787')
  assert.deepEqual([...cfg.siteOrigins], ['http://localhost:8080'])
  assert.equal(cfg.secure, false)
  assert.ok(Object.isFrozen(cfg))
})

test('config: production settings', () => {
  const cfg = loadConfig({ ...good, BASE_URL: 'https://api.example.com/', SITE_ORIGINS: 'https://example.com/gallery, https://www.example.com', WRITE_TO_BOX: '1' })
  assert.equal(cfg.baseUrl, 'https://api.example.com')
  assert.equal(cfg.secure, true)
  assert.deepEqual([...cfg.siteOrigins], ['https://example.com', 'https://www.example.com'])
  assert.equal(cfg.writeToBox, true)
})

test('config: every problem is listed at once, and secrets are never printed', () => {
  assert.throws(() => loadConfig({ SESSION_SECRET: 'short', BASE_URL: 'https://api.example.com' }), (err) => {
    for (const text of ['SESSION_SECRET must be at least 32', 'DISCORD_CLIENT_ID is not set', 'ADMIN_DISCORD_IDS is not set', 'SITE_ORIGINS is not set', 'HETZNER_HOST is not set']) assert.match(err.message, new RegExp(text))
    assert.doesNotMatch(err.message, /short/)
    return true
  })
})

test('config: the old ALLOWED_DISCORD_IDS stops startup with a way forward', () => {
  assert.throws(() => loadConfig({ ...good, ALLOWED_DISCORD_IDS: '123456789012345678' }), /rename it to ADMIN_DISCORD_IDS/)
  assert.doesNotThrow(() => loadConfig({ ...good, ALLOWED_DISCORD_IDS: '' }))
  assert.throws(() => loadConfig({ ...good, ADMIN_DISCORD_IDS: 'me' }), /not a Discord ID/)
})

test('config: on Windows a Git-Bash style key path (/c/Users/...) is turned into one ssh.exe can open, and nothing else is touched', () => {
  assert.equal(nativePath('/c/Users/me/.ssh/key', 'win32'), 'C:/Users/me/.ssh/key')
  assert.equal(nativePath('/D/keys/id', 'win32'), 'D:/keys/id')
  for (const same of ['C:/Users/me/key', 'C:\\Users\\me\\key', '~/.ssh/key', '/keys/id', '/cx/key', 'key']) assert.equal(nativePath(same, 'win32'), same, same)
  assert.equal(nativePath('/c/Users/me/key', 'linux'), '/c/Users/me/key', 'only Windows needs it')
  assert.equal(loadConfig({ ...good, HETZNER_SSH_KEY_PATH: '/c/k' }).box.keyPath, process.platform === 'win32' ? 'C:/k' : '/c/k')
})

test('ids: only plain names get through', () => {
  for (const ok of ['a', 'IMG_0001', '30-11-2026_x_0003', 'a.b', 'DSC02402']) assert.equal(isSafe(ok), true, ok)
  for (const bad of ['', '.hidden', '..', 'a b', 'a/b', 'a\\b', 'a"b', 'a;b', 'a\nb', '-rf', 'x'.repeat(121), null, 5]) assert.equal(isSafe(bad), false, String(bad))
  assert.equal(fileToId('photo.v2.JPG'), 'photo.v2')
})

test('ids: image names', () => {
  assert.deepEqual(parseImageName('IMG_1-480.webp'), { id: 'IMG_1', w: 480 })
  assert.deepEqual(parseImageName('a-480-2400.webp'), { id: 'a-480', w: 2400 })
  for (const bad of ['IMG_1-500.webp', 'IMG_1-480.png', '-480.webp', 'a b-480.webp', '../x-480.webp', 'x-480.webp.tmp', '']) assert.equal(parseImageName(bad), null, bad)
})

test('queue: jobs run one at a time in order, a failure does not stop the next, and a full queue says busy', async () => {
  const queue = createQueue({ max: 3 })
  const log = []
  const job = (name, ms, fail) => () => new Promise((resolve, reject) => {
    log.push(`start ${name}`)
    setTimeout(() => { log.push(`end ${name}`); fail ? reject(new Error(name)) : resolve(name) }, ms)
  })
  const a = queue.run(job('a', 20))
  const b = queue.run(job('b', 5, true))
  const c = queue.run(job('c', 1))
  await assert.rejects(queue.run(job('d', 1)), (err) => err.status === 429 && err.code === 'busy')
  assert.equal(await a, 'a')
  await assert.rejects(b, /b/)
  assert.equal(await c, 'c')
  assert.deepEqual(log, ['start a', 'end a', 'start b', 'end b', 'start c', 'end c'])
  assert.equal(await queue.run(job('e', 1)), 'e', 'room again')
})

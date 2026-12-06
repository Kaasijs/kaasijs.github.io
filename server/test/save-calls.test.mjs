// How much the box is asked for during a save: each call is a login, so a save should not read the same file twice.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { ADMIN, LUNA, counted, login, startApp } from './helpers.mjs'

test('saving a card reads the person file once and reuses that text as the history copy', async () => {
  let box
  const ctx = await startApp({ people: [{ name: 'Luna', discord: LUNA.id }], writeToBox: true, wrapStorage: (storage) => (box = counted(storage)) })
  try {
    const cookie = (await login(ctx, ADMIN)).cookie
    const send = (method, pathname, body) => fetch(`${ctx.url}${pathname}`, { method, headers: { Origin: ctx.origin, Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const before = await readFile(path.join(ctx.root, 'website', 'people', 'luna', 'person.json'), 'utf8')

    box.calls.length = 0
    assert.equal((await send('PUT', '/api/admin/cards/luna', { tagline: 'hi' })).status, 200)
    assert.deepEqual(box.calls.map((c) => c.name), ['readText', 'writeText'], 'one read to be sure of the file, one write')
    const [, , options] = box.calls[1].args
    assert.equal(options.previous, before, 'the text just read is the copy for the history')
    assert.match(options.backupTo, /^\/website\/history\/people\/luna\./)

    // someone new has no file yet: nothing to read for the history, and nothing to keep
    box.calls.length = 0
    assert.equal((await send('PUT', '/api/admin/people', { name: 'Nova' })).status, 200)
    const write = box.calls.find((c) => c.name === 'writeText')
    assert.equal(write.args[2].previous, null)
  } finally {
    await ctx.close()
  }
})

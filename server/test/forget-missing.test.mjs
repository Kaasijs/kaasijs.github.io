// Photos whose file is gone from the box: a scan marks them missing, and an admin removes them from the library with one button.
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { ADMIN, LUNA, login, startApp } from './helpers.mjs'

test('removing the missing photos drops only those, for admins only', async () => {
  const ctx = await startApp({ writeToBox: true, people: [{ name: 'Luna', discord: LUNA.id }], photos: [{ name: 'keep', fields: { event: 'x' } }, { name: 'gone', fields: { event: 'x' } }] })
  try {
    const admin = (await login(ctx, ADMIN)).cookie
    const luna = (await login(ctx, LUNA)).cookie
    const call = (method, p, cookie) => fetch(`${ctx.url}${p}`, { method, headers: { Origin: ctx.origin, ...(cookie ? { Cookie: cookie } : {}), 'Content-Type': 'application/json' }, ...(method === 'POST' ? { body: '{}' } : {}) })

    await rm(path.join(ctx.root, 'website', 'photos', 'original', 'gone.jpg'))
    await ctx.app.sync.run()
    assert.equal((await (await call('GET', '/api/admin/sync', admin)).json()).missing, 1)

    assert.equal((await call('POST', '/api/admin/forget-missing', luna)).status, 403)
    assert.equal((await call('POST', '/api/admin/forget-missing')).status, 401)
    assert.equal(ctx.app.store.get('gone').status, 'missing', 'refused requests change nothing')

    const res = await call('POST', '/api/admin/forget-missing', admin)
    assert.deepEqual(await res.json(), { removed: 1 })
    assert.equal(ctx.app.store.get('gone'), undefined)
    assert.equal(ctx.app.store.get('keep').status, 'ok')
    assert.equal((await (await call('GET', '/api/admin/sync', admin)).json()).missing, 0)
    assert.deepEqual(await (await call('POST', '/api/admin/forget-missing', admin)).json(), { removed: 0 })
  } finally { await ctx.close() }
})

// GET /api/profiles/:name: the profile picture taken from someone's Discord. Public, like their card; 404 when there is none.
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { HttpError } from '../errors.mjs'
import { normName } from '../policy.mjs'

export function profileRoutes({ route }, { registry, profiles }) {
  route('GET', /^\/api\/profiles\/([^/]+)$/, async ({ res, params }) => {
    let key = ''
    try { key = normName(decodeURIComponent(params[0])) } catch { /* a broken name is just unknown */ }
    const person = registry.list().find((p) => normName(p.name) === key)
    const file = person ? await profiles.fileOf(person) : ''
    if (!file) throw new HttpError(404, 'not_found')
    const { size } = await stat(file)
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': size, 'Cache-Control': 'public, max-age=3600' })
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  })
}

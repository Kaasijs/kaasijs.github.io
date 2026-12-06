// Signing in with Discord. Anyone with a Discord account may sign in; what they can see or do is decided later, per request.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { authorizeUrl, fetchUser, safeReturn } from '../auth/discord.mjs'
import { cookie, parseCookies, seal, unseal, WEEK } from '../auth/session.mjs'
import { HttpError } from '../errors.mjs'

const sameText = (a, b) => {
  const x = Buffer.from(String(a))
  const y = Buffer.from(String(b))
  return x.length === y.length && timingSafeEqual(x, y)
}
const inSeconds = (s) => Math.floor(Date.now() / 1000) + s

export function authRoutes({ route, json, guardOrigin }, { cfg, registry, profiles }) {
  const home = `${cfg.siteOrigins[0]}/`

  // /auth/login?return=<page on the website>: remember where to send people back to, then go to Discord
  route('GET', '/auth/login', ({ res, url }) => {
    const back = safeReturn(url.searchParams.get('return'), cfg.siteOrigins) ?? home
    const state = randomBytes(16).toString('hex')
    res.writeHead(302, {
      Location: authorizeUrl(cfg, state),
      'Set-Cookie': cookie(cfg, 'state', seal(cfg.sessionSecret, { s: state, r: back, exp: inSeconds(600) }), 600, '/auth'),
      'Cache-Control': 'no-store',
    })
    res.end()
  })

  route('GET', '/auth/callback', async ({ req, res, url }) => {
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    const pending = unseal(cfg.sessionSecret, parseCookies(req.headers.cookie).get('state'))
    if (!code || !state || !pending || !sameText(pending.s, state)) throw new HttpError(400, 'login_failed')
    const user = await fetchUser(cfg, code)
    const person = registry.list().find((p) => p.discord === user.id)
    if (person) profiles.ensure(person, user.avatar) // a registered person with no picture yet gets their Discord one; in the background
    const session = seal(cfg.sessionSecret, { id: user.id, name: user.name, exp: inSeconds(WEEK) })
    res.writeHead(302, {
      Location: safeReturn(pending.r, cfg.siteOrigins) ?? home,
      'Set-Cookie': [cookie(cfg, 'session', session, WEEK), cookie(cfg, 'state', '', 0, '/auth')],
      'Cache-Control': 'no-store',
    })
    res.end()
  })

  // a POST from our own website, so another site cannot sign you out
  route('POST', '/auth/logout', ({ req, res }) => {
    guardOrigin(req)
    json(res, 204, undefined, { 'Set-Cookie': cookie(cfg, 'session', '', 0) })
  })
}

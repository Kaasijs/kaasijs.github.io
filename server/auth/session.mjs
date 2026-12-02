// Sessions are a signed cookie, so the server keeps no state: the cookie holds who you are (Discord ID and name) and when it
// expires, with an HMAC over it. Whether you are an admin, and what you may see, is worked out again on every request.
import { createHmac, timingSafeEqual } from 'node:crypto'

export const WEEK = 7 * 24 * 3600
const mac = (secret, text) => createHmac('sha256', secret).update(text).digest('base64url')

export function seal(secret, data) {
  const body = Buffer.from(JSON.stringify(data)).toString('base64url')
  return `${body}.${mac(secret, body)}`
}

// The data inside, or null for anything malformed, tampered with or expired.
export function unseal(secret, token) {
  if (typeof token !== 'string') return null
  const parts = token.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null
  const want = Buffer.from(mac(secret, parts[0]))
  const have = Buffer.from(parts[1])
  if (want.length !== have.length || !timingSafeEqual(want, have)) return null
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'))
    return data && typeof data === 'object' && data.exp > Date.now() / 1000 ? data : null
  } catch {
    return null
  }
}

export function parseCookies(header = '') {
  const jar = new Map()
  for (const part of String(header).split(/;\s*/)) {
    const i = part.indexOf('=')
    if (i > 0) jar.set(part.slice(0, i), part.slice(i + 1))
  }
  return jar
}

// Host-only on purpose (no Domain attribute): the cookie goes to this server and nowhere else, GitHub Pages never sees it.
export const cookie = (cfg, name, value, maxAge, path = '/') =>
  `${name}=${value}; Path=${path}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${cfg.secure ? '; Secure' : ''}`

// Who is asking: null when signed out, else { id, name, person, admin, keys }: person is the registry name of this Discord account
// ('' when it is nobody we know) and keys are all the registry people it is.
export function viewerFrom(req, cfg, registry) {
  const data = unseal(cfg.sessionSecret, parseCookies(req.headers.cookie).get('session'))
  if (!data || typeof data.id !== 'string') return null
  return { id: data.id, name: String(data.name ?? ''), person: registry.personOf(data.id), admin: cfg.adminIds.has(data.id), keys: registry.keysFor(data.id) }
}

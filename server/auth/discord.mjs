// Discord OAuth2 (scope identify): send people to Discord, then trade the code they come back with for who they are.
import { HttpError } from '../errors.mjs'

export function authorizeUrl(cfg, state) {
  const query = new URLSearchParams({
    client_id: cfg.discord.clientId,
    redirect_uri: `${cfg.baseUrl}/auth/callback`,
    response_type: 'code',
    scope: 'identify',
    state,
  })
  return `${cfg.discord.authorize}?${query}`
}

async function ask(url, init) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(10_000) })
  } catch {
    throw new HttpError(502, 'discord_unavailable')
  }
}
const refused = (res) => new HttpError(res.status >= 500 ? 502 : 400, res.status >= 500 ? 'discord_unavailable' : 'login_failed')

// -> { id, name } for the Discord account that approved the login
export async function fetchUser(cfg, code) {
  const tokenRes = await ask(`${cfg.discord.api}/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: cfg.discord.clientId,
      client_secret: cfg.discord.clientSecret,
      grant_type: 'authorization_code',
      code,
      redirect_uri: `${cfg.baseUrl}/auth/callback`,
    }),
  })
  if (!tokenRes.ok) throw refused(tokenRes)
  const token = await tokenRes.json().catch(() => null)
  if (typeof token?.access_token !== 'string') throw new HttpError(400, 'login_failed')

  const meRes = await ask(`${cfg.discord.api}/users/@me`, { headers: { Authorization: `Bearer ${token.access_token}` } })
  if (!meRes.ok) throw refused(meRes)
  const me = await meRes.json().catch(() => null)
  if (!/^\d{15,25}$/.test(String(me?.id))) throw new HttpError(400, 'login_failed') // a Discord snowflake, nothing else
  return { id: String(me.id), name: String(me.global_name || me.username || 'Discord user').slice(0, 80), avatar: typeof me.avatar === 'string' ? me.avatar : '' }
}

// Where to send people back to after signing in: only http(s) addresses on one of the allowed website origins, rebuilt from
// the parsed URL. Anything else gets null, so the login can never be used as an open redirect.
export function safeReturn(raw, origins) {
  try {
    const url = new URL(raw)
    if (!/^https?:$/.test(url.protocol) || !origins.includes(url.origin)) return null
    url.username = ''
    url.password = ''
    return url.href
  } catch {
    return null
  }
}

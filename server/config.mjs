// Reads the environment once and hands back a frozen, checked config. Nothing else in the server touches process.env.
import path from 'node:path'

export function loadDotEnv(file = '.env') {
  try { process.loadEnvFile(file) } catch {} // no .env is fine when the variables are already set
}

const list = (value) => String(value ?? '').split(',').map((s) => s.trim()).filter(Boolean)

// Git Bash writes C:\Users\me\key as /c/Users/me/key, which the Windows ssh.exe cannot open; C:/Users/me/key works for both kinds of ssh
export const nativePath = (file, platform = process.platform) => (platform === 'win32' ? file.replace(/^\/([a-zA-Z])\//, (_, drive) => `${drive.toUpperCase()}:/`) : file)

export function loadConfig(env = process.env) {
  const problems = []
  const need = (name) => {
    if (!env[name]) problems.push(`${name} is not set (see .env.example)`)
    return env[name] ?? ''
  }

  const port = Number(env.PORT || 8787)
  const baseUrl = (env.BASE_URL || `http://localhost:${port}`).replace(/\/+$/, '') // the public address of this server
  const secure = baseUrl.startsWith('https:')
  let apiOrigin = ''
  try { apiOrigin = new URL(baseUrl).origin } catch { problems.push(`BASE_URL is not an address: ${baseUrl}`) }

  // the website(s) allowed to call this API with the login cookie; during development that is the Vite server
  const siteOrigins = []
  for (const value of list(env.SITE_ORIGINS)) {
    try { siteOrigins.push(new URL(value).origin) } catch { problems.push(`SITE_ORIGINS has an invalid address: ${value}`) }
  }
  if (!siteOrigins.length) {
    if (secure) problems.push('SITE_ORIGINS is not set (the address of the website, for example https://example.com)')
    else siteOrigins.push('http://localhost:8080')
  }

  const sessionSecret = need('SESSION_SECRET')
  if (sessionSecret && sessionSecret.length < 32) problems.push('SESSION_SECRET must be at least 32 characters')

  if (env.ALLOWED_DISCORD_IDS?.trim()) problems.push('ALLOWED_DISCORD_IDS is gone: rename it to ADMIN_DISCORD_IDS (it now lists the admins, anyone may sign in)')
  const adminIds = new Set(list(env.ADMIN_DISCORD_IDS))
  if (!adminIds.size) problems.push('ADMIN_DISCORD_IDS is not set (comma separated Discord user IDs)')
  for (const id of adminIds) if (!/^\d{15,25}$/.test(id)) problems.push(`ADMIN_DISCORD_IDS has something that is not a Discord ID: ${id}`)

  const discord = {
    clientId: need('DISCORD_CLIENT_ID'),
    clientSecret: need('DISCORD_CLIENT_SECRET'),
    api: env.DISCORD_API || 'https://discord.com/api', // overridden by the tests, which run a mock Discord
    cdn: env.DISCORD_CDN || 'https://cdn.discordapp.com', // where avatars are fetched from (the tests use their own)
    authorize: env.DISCORD_AUTHORIZE_URL || 'https://discord.com/oauth2/authorize',
    botToken: env.DISCORD_BOT_TOKEN || '', // optional: the bot that sends direct messages
  }

  const headpetSeconds = Number(env.HEADPET_SECONDS || 10) // one pet per IP address in this time counts, the others are ignored
  if (!(headpetSeconds >= 0)) problems.push('HEADPET_SECONDS must be a number of at least 0')

  // LOCAL_STORAGE_DIR swaps the Storage Box for a folder (tests, offline development)
  const storageDir = env.LOCAL_STORAGE_DIR ? path.resolve(env.LOCAL_STORAGE_DIR) : ''
  const box = storageDir ? null : { host: need('HETZNER_HOST'), user: need('HETZNER_USER'), keyPath: nativePath(need('HETZNER_SSH_KEY_PATH')) }

  const syncMinutes = Number(env.SYNC_MINUTES || 10)
  if (!(syncMinutes >= 1)) problems.push('SYNC_MINUTES must be a number of at least 1')

  if (problems.length) throw new Error(`The server is not configured yet:\n- ${problems.join('\n- ')}`)

  return Object.freeze({
    port,
    host: env.HOST || '127.0.0.1', // behind a tunnel nothing else needs to reach it
    baseUrl,
    apiOrigin,
    secure,
    siteOrigins: Object.freeze(siteOrigins),
    sessionSecret,
    adminIds,
    discord: Object.freeze(discord),
    headpetSeconds,
    dataDir: path.resolve(env.DATA_DIR || '.cache'),
    writeToBox: env.WRITE_TO_BOX === '1', // nothing is written to the Storage Box until this is switched on
    syncMinutes,
    storageDir,
    box: box && Object.freeze(box),
  })
}

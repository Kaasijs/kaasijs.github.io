// A person's profile picture, taken from their Discord account when they are registered (or when they sign in): resized to a small
// WebP and kept in their folder on the box as profile.webp, with a copy in our data folder. A picture that is already there is never
// fetched again, and a Discord without a picture of its own (only the default one) gets none.
import { copyFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { personDir } from './layout.mjs'

export const PROFILE_FILE = 'profile.webp'
const SIZE = 256
const MAX_BYTES = 4 * 1024 * 1024

export function createProfiles({ cfg, registry, storage, queue, log = () => {} }) {
  const cacheDir = (folder) => path.join(cfg.dataDir, 'profiles', folder)
  const trying = new Set() // people being fetched right now

  const cached = (folder) => stat(path.join(cacheDir(folder), PROFILE_FILE)).then(() => true, () => false)
  const onBox = async (folder) => ((await storage.stat(personDir(folder)).catch(() => null)) ?? []).some((row) => row.name === PROFILE_FILE)

  // the avatar hash of a Discord user: given when they just signed in, otherwise asked of the bot (which needs DISCORD_BOT_TOKEN)
  async function hashOf(discordId) {
    if (!cfg.discord.botToken) return ''
    const res = await fetch(`${cfg.discord.api}/users/${discordId}`, { headers: { Authorization: `Bot ${cfg.discord.botToken}` }, signal: AbortSignal.timeout(10_000) })
    if (!res.ok) return ''
    const user = await res.json().catch(() => null)
    return typeof user?.avatar === 'string' ? user.avatar : ''
  }

  // -> true when a picture was stored
  async function ensure(person, hash = '') {
    if (!cfg.writeToBox || !person?.discord || trying.has(person.name)) return false
    trying.add(person.name)
    try {
      const folder = registry.plannedFolder(person.name)
      if ((await cached(folder)) || (await onBox(folder))) return false
      const avatar = hash || (await hashOf(person.discord))
      if (!/^[a-z0-9_]+$/i.test(avatar)) return false // none, or something that is not a hash
      const res = await fetch(`${cfg.discord.cdn}/avatars/${person.discord}/${avatar}.png?size=${SIZE}`, { signal: AbortSignal.timeout(10_000) })
      if (!res.ok) return false
      const bytes = Buffer.from(await res.arrayBuffer())
      if (bytes.length > MAX_BYTES) return false
      const dir = cacheDir(folder)
      await mkdir(dir, { recursive: true })
      const file = path.join(dir, PROFILE_FILE)
      await sharp(bytes).resize(SIZE, SIZE, { fit: 'cover' }).webp({ quality: 88 }).toFile(file)
      await queue.run(() => storage.put([{ local: file, remote: `${personDir(folder)}/${PROFILE_FILE}` }]))
      return true
    } catch (err) {
      log({ op: 'profile', error: err?.code ?? err?.name ?? 'error' })
      return false
    } finally {
      trying.delete(person.name)
    }
  }

  // the stored picture of a person as a local file, or '' (it is fetched from the box the first time)
  async function fileOf(person) {
    const folder = registry.plannedFolder(person.name)
    const file = path.join(cacheDir(folder), PROFILE_FILE)
    if (await cached(folder)) return file
    await storage.get(personDir(folder), [PROFILE_FILE], cacheDir(folder)).catch(() => {})
    return (await cached(folder)) ? file : ''
  }

  return { ensure, fileOf }
}

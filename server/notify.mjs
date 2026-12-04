// Direct messages from the Discord bot. Without DISCORD_BOT_TOKEN nothing is ever sent.
import { normName } from './policy.mjs'

const MERGE_MS = 10 * 60_000 // a pet by the same visitor on the same page within this time edits the last message instead of sending a new one

const plain = (text) => text.replace(/[\\*_~`|>]/g, '\\$&') // a name must not turn into formatting

export function createNotifier(cfg, { registry, log = () => {} }) {
  const channels = new Map() // Discord ID -> the id of our DM channel with them
  const lastSent = new Map() // Discord ID -> { who, page, count, messageId, at }: the message we may still edit
  const lastPet = new Map() // IP address -> when it last got through

  async function call(method, path, body) {
    const res = await fetch(`${cfg.discord.api}${path}`, {
      method,
      headers: { Authorization: `Bot ${cfg.discord.botToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`discord answered ${res.status}`)
    return res.json()
  }

  const text = ({ who, page, count }) => `${who} gave you headpets on ${page}${count > 1 ? ` (${count}x)` : ''}`

  // One IP gets through every few seconds, the rest are dropped
  function allowed(ip) {
    const now = Date.now()
    if (now - (lastPet.get(ip) ?? 0) < cfg.headpetSeconds * 1000) return false
    lastPet.set(ip, now)
    for (const [key, at] of lastPet) if (now - at > 60_000) lastPet.delete(key)
    return true
  }

  async function send(discordId, entry) {
    const previous = lastSent.get(discordId)
    const same = previous && previous.who === entry.who && previous.page === entry.page && Date.now() - previous.at < MERGE_MS
    const next = same ? { ...previous, count: previous.count + 1, at: Date.now() } : { ...entry, count: 1, at: Date.now() }
    if (same) {
      await call('PATCH', `/channels/${channels.get(discordId)}/messages/${previous.messageId}`, { content: text(next), allowed_mentions: { parse: [] } })
      next.messageId = previous.messageId
    } else {
      if (!channels.has(discordId)) channels.set(discordId, (await call('POST', '/users/@me/channels', { recipient_id: discordId })).id)
      next.messageId = (await call('POST', `/channels/${channels.get(discordId)}/messages`, { content: text(next), allowed_mentions: { parse: [] } })).id
    }
    lastSent.set(discordId, next)
  }

  // Someone petted the avatar of the person called `name`, on `page`. `viewer` is who was petting, or null when signed out (then the IP is shown).
  async function headpets({ name, viewer, ip, page }) {
    if (!cfg.discord.botToken || !allowed(ip)) return false
    const person = registry.list().find((p) => normName(p.name) === normName(name))
    if (!person?.discord) return false

    try {
      await send(person.discord, { who: `**${plain(viewer?.name || ip)}**`, page })
      return true
    } catch (err) {
      channels.delete(person.discord)
      lastSent.delete(person.discord)
      log({ op: 'notify', error: err.message })
      return false
    }
  }

  return { headpets }
}

// Direct messages from the Discord bot. Without DISCORD_BOT_TOKEN nothing is ever sent.
import { normName } from './policy.mjs'

const plain = (text) => text.replace(/[\\*_~`|>]/g, '\\$&') // a display name must not turn into formatting

export function createNotifier(cfg, { registry, log = () => {} }) {
  const channels = new Map() // Discord ID -> the id of our DM channel with them
  const lastHeadpets = new Map() // Discord ID -> when we last told them

  async function post(path, body) {
    const res = await fetch(`${cfg.discord.api}${path}`, {
      method: 'POST',
      headers: { Authorization: `Bot ${cfg.discord.botToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) throw new Error(`discord answered ${res.status}`)
    return res.json()
  }

  async function dm(discordId, content) {
    if (!channels.has(discordId)) channels.set(discordId, (await post('/users/@me/channels', { recipient_id: discordId })).id)
    await post(`/channels/${channels.get(discordId)}/messages`, { content, allowed_mentions: { parse: [] } })
  }

  // Someone petted the avatar of the person called `name`. `viewer` is who was petting, or null when signed out.
  // At most one message per person every few minutes, and never for petting your own avatar.
  async function headpets(name, viewer) {
    if (!cfg.discord.botToken) return false
    const person = registry.list().find((p) => normName(p.name) === normName(name))
    if (!person?.discord) return false
    if (viewer?.person && normName(viewer.person) === normName(person.name)) return false

    const wait = cfg.headpetMinutes * 60_000
    if (Date.now() - (lastHeadpets.get(person.discord) ?? 0) < wait) return false
    lastHeadpets.set(person.discord, Date.now())

    const who = viewer ? `**${plain(viewer.name)}**` : 'Someone'
    try {
      await dm(person.discord, `${who} gave your avatar headpets 💗`)
      return true
    } catch (err) {
      channels.delete(person.discord)
      lastHeadpets.delete(person.discord) // the next pet may try again
      log({ op: 'notify', error: err.message })
      return false
    }
  }

  return { headpets }
}

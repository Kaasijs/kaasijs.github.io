// A person's card: a tagline, a biography, links to their social media and, optionally, their own 3D avatar (a GLB file).
// cleanCard is the one place that decides what a card may hold. Strict (what a person sends) it refuses what is wrong with a 400;
// lenient (what people.json holds) it drops what is wrong, so a hand-edited file can never break the site.
import { open } from 'node:fs/promises'
import { PLATFORMS } from '../shared/platforms.js'
import { HttpError } from './errors.mjs'

export const MAX_AVATAR = 10 * 1024 * 1024 // bytes
export const AVATAR_FILE = /^[0-9a-f]{16}\.glb$/
const COLOR = /^#[0-9a-f]{6}$/ // the card's background, like #ffd6e8
const MAX = { tagline: 80, bio: 600, links: 12, label: 40, url: 300 }

function link(raw, strict) {
  const bad = () => { if (strict) throw new HttpError(400, 'bad_link'); return null }
  if (!raw || typeof raw !== 'object' || !PLATFORMS.includes(raw.platform)) return bad()
  const label = raw.label === undefined || raw.label === null ? '' : raw.label
  if (typeof label !== 'string' || label.trim().length > MAX.label || /[\r\n]/.test(label)) return bad()
  let url
  try { url = new URL(String(raw.url ?? '').trim()) } catch { return bad() }
  if (!['http:', 'https:'].includes(url.protocol) || url.href.length > MAX.url) return bad()
  return { platform: raw.platform, ...(label.trim() ? { label: label.trim() } : {}), url: url.href }
}

// raw: { tagline?, bio?, links?, background?, avatar? } -> the same, cleaned (an empty field is left out), or undefined when nothing is left
export function cleanCard(raw, { strict = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (strict) throw new HttpError(400, 'bad_json')
    return undefined
  }
  const card = {}
  const text = (key, max, oneLine) => {
    const value = raw[key] === undefined || raw[key] === null ? '' : raw[key]
    const clean = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : null
    if (clean === null || clean.length > max || (oneLine && clean.includes('\n'))) {
      if (strict) throw new HttpError(400, key === 'tagline' ? 'bad_tagline' : 'bad_bio')
      return
    }
    if (clean) card[key] = clean
  }
  text('tagline', MAX.tagline, true)
  text('bio', MAX.bio, false)
  const links = raw.links === undefined || raw.links === null ? [] : raw.links
  if (!Array.isArray(links) || links.length > MAX.links) {
    if (strict) throw new HttpError(400, 'bad_links')
  } else {
    const clean = links.map((item) => link(item, strict)).filter(Boolean)
    if (clean.length) card.links = clean
  }
  const background = typeof raw.background === 'string' ? raw.background.trim().toLowerCase() : ''
  if (COLOR.test(background)) card.background = background
  else if (strict && raw.background) throw new HttpError(400, 'bad_background')
  if (typeof raw.avatar === 'string' && AVATAR_FILE.test(raw.avatar) && !strict) card.avatar = raw.avatar
  return Object.keys(card).length ? card : undefined
}

// A glTF binary: "glTF", version 2, and the length it declares is the file's length. Whatever else is wrong with it, the browser's
// loader will say; this only makes sure the file is what it claims to be and that nothing odd is stored.
export async function checkGlb(file, size) {
  if (size > MAX_AVATAR) throw new HttpError(413, 'too_big')
  if (!(size > 12)) throw new HttpError(415, 'not_glb')
  const head = Buffer.alloc(12)
  const handle = await open(file, 'r')
  try { await handle.read(head, 0, 12, 0) } finally { await handle.close() }
  if (head.toString('latin1', 0, 4) !== 'glTF' || head.readUInt32LE(4) !== 2 || head.readUInt32LE(8) !== size) throw new HttpError(415, 'not_glb')
}

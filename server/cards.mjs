// A person's card: a tagline, blocks (biography, socials, pricesheet; as many as they like, in their order, each with an optional heading), a background picture and, optionally, their own 3D avatar (a GLB file).
// cleanCard is the one place that decides what a card may hold. Strict (what a person sends) it refuses what is wrong with a 400;
// lenient (what people.json holds) it drops what is wrong, so a hand-edited file can never break the site.
import { open } from 'node:fs/promises'
import sharp from 'sharp'
import { PLATFORMS } from '../shared/platforms.js'
import { HttpError } from './errors.mjs'

export const MAX_AVATAR = 32 * 1024 * 1024 // bytes
export const AVATAR_FILE = /^[0-9a-f]{16}\.glb$/
export const IMAGE_FILE = /^[0-9a-f]{16}\.webp$/ // the background and the pricesheet pictures
export const MAX_IMAGE = 5 * 1024 * 1024 // bytes
export const BACKGROUND_SIZE = 754 // pixels, width and height
export const SECTIONS = ['heading', 'text', 'spacer', 'bio', 'socials', 'pricesheet', 'projects']
export const SPACERS = ['small', 'medium', 'large'] // the kinds of block a card can have
const MAX = { tagline: 80, blocks: 2048, heading: 80, bio: 3200, links: 12, label: 40, url: 300, prices: 24, title: 60, price: 20, projects: 12, about: 300, tag: 30, button: 30 }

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

function priceItem(raw, strict) {
  const bad = () => { if (strict) throw new HttpError(400, 'bad_prices'); return null }
  if (!raw || typeof raw !== 'object') return bad()
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  const price = raw.price === undefined || raw.price === null ? '' : raw.price
  if (!title || title.length > MAX.title || typeof price !== 'string' || price.trim().length > MAX.price || /\p{Cc}/u.test(title + price)) return bad() // no line breaks or other control characters
  const image = typeof raw.image === 'string' && IMAGE_FILE.test(raw.image) ? raw.image : ''
  if (raw.image && !image) return bad()
  return { title, ...(price.trim() ? { price: price.trim() } : {}), ...(image ? { image } : {}) }
}

const oneLine = (value, max) => {
  const clean = typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : null
  return clean === null || clean.length > max || clean.includes('\n') ? null : clean
}

// A project: what someone is building, with a link to it. { title, text?, tag?, url, label?, platform? }
// tag is the little chip above the title ("in development"); platform picks the icon on the button.
function projectItem(raw, strict) {
  const bad = () => { if (strict) throw new HttpError(400, 'bad_projects'); return null }
  if (!raw || typeof raw !== 'object') return bad()
  const [title, text, tag, label] = [oneLine(raw.title, MAX.title), oneLine(raw.text ?? '', MAX.about), oneLine(raw.tag ?? '', MAX.tag), oneLine(raw.label ?? '', MAX.button)]
  let url
  try { url = new URL(String(raw.url ?? '').trim()) } catch { return bad() }
  const platform = raw.platform === undefined || raw.platform === null || raw.platform === '' ? '' : raw.platform
  if (!title || text === null || tag === null || label === null || !['http:', 'https:'].includes(url.protocol) || url.href.length > MAX.url || (platform && !PLATFORMS.includes(platform))) return bad()
  return { title, ...(text ? { text } : {}), ...(tag ? { tag } : {}), url: url.href, ...(label ? { label } : {}), ...(platform ? { platform } : {}) }
}

// A list of at most `max` items, each cleaned by `item` (lenient: the bad ones are dropped)
function list(raw, max, item, code, strict) {
  const items = raw === undefined || raw === null ? [] : raw
  if (!Array.isArray(items) || items.length > max) {
    if (strict) throw new HttpError(400, code)
    return []
  }
  return items.map((one) => item(one, strict)).filter(Boolean)
}

// One block of the card: { type: 'heading', text } | { type: 'text' | 'bio', text } | { type: 'spacer', size } | { type: 'socials', links }
// | { type: 'pricesheet', items } | { type: 'projects', items }. A heading is a big line of text, a spacer is empty room, text is plain
// writing, and the biography is the same writing in a box.
function block(raw, strict) {
  const bad = (code) => { if (strict) throw new HttpError(400, code); return null }
  if (!raw || typeof raw !== 'object' || !SECTIONS.includes(raw.type)) return bad('bad_blocks')
  const head = { type: raw.type }
  if (raw.type === 'heading') {
    const text = raw.text === undefined || raw.text === null ? '' : oneLine(raw.text, MAX.heading)
    return text === null ? bad('bad_heading') : { ...head, text }
  }
  if (raw.type === 'spacer') {
    const size = raw.size === undefined || raw.size === null || raw.size === '' ? 'medium' : raw.size
    return SPACERS.includes(size) ? { ...head, size } : bad('bad_spacer')
  }
  if (raw.type === 'bio' || raw.type === 'text') {
    const text = raw.text === undefined || raw.text === null ? '' : typeof raw.text === 'string' ? raw.text.replace(/\r\n?/g, '\n').trim() : null
    return text === null || text.length > MAX.bio ? bad('bad_bio') : { ...head, text }
  }
  if (raw.type === 'socials') return { ...head, links: list(raw.links, MAX.links, link, 'bad_links', strict) }
  if (raw.type === 'projects') return { ...head, items: list(raw.items, MAX.projects, projectItem, 'bad_projects', strict) }
  return { ...head, items: list(raw.items, MAX.prices, priceItem, 'bad_prices', strict) }
}

const isEmpty = (one) => !(one.text || one.links?.length || one.items?.length)

// A block saved with a heading of its own (how cards used to be) becomes a heading block in front of it, so nothing written is lost.
const withOwnHeadings = (blocks) => (Array.isArray(blocks) ? blocks.flatMap((one) => (typeof one?.title === 'string' && one.title.trim() && one.type !== 'heading' ? [{ type: 'heading', text: one.title.trim() }, one] : [one])) : blocks)

// raw: { tagline?, blocks?, background?, avatar? } -> the same, cleaned (an empty field is left out), or undefined when nothing is left.
// A card as it was before blocks ({ bio?, links?, prices?, sections? }) is turned into blocks, so old people files keep working.
export function cleanCard(raw, { strict = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (strict) throw new HttpError(400, 'bad_json')
    return undefined
  }
  const card = {}
  const tagline = raw.tagline === undefined || raw.tagline === null ? '' : oneLine(raw.tagline, MAX.tagline)
  if (tagline === null) { if (strict) throw new HttpError(400, 'bad_tagline') } else if (tagline) card.tagline = tagline

  let blocks
  if (raw.blocks !== undefined && raw.blocks !== null) {
    if (strict && Array.isArray(raw.blocks) && raw.blocks.length > MAX.blocks) throw new HttpError(400, 'too_many_blocks')
    blocks = list(withOwnHeadings(raw.blocks), MAX.blocks, block, 'bad_blocks', strict)
  } else {
    let order = ['bio', 'socials']
    if (Array.isArray(raw.sections) && raw.sections.every((section) => SECTIONS.includes(section))) order = [...new Set(raw.sections)]
    else if (strict && raw.sections !== undefined && raw.sections !== null) throw new HttpError(400, 'bad_sections')
    const old = { bio: { type: 'bio', text: raw.bio }, socials: { type: 'socials', links: raw.links }, pricesheet: { type: 'pricesheet', items: raw.prices } }
    blocks = order.map((type) => block(old[type], strict)).filter((one) => one && !isEmpty(one))
  }
  if (blocks.length) card.blocks = blocks

  const background = typeof raw.background === 'string' ? raw.background.trim() : ''
  if (IMAGE_FILE.test(background)) card.background = background
  else if (strict && background) throw new HttpError(400, 'bad_background') // an old #colour in people.json is simply dropped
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

// An uploaded picture checked and re-encoded as WebP (which also drops whatever metadata it carried). The background must be exactly
// 754 x 754; a pricesheet picture is shrunk to fit 800 pixels. Writes `to`, returns nothing.
export async function prepareImage(from, to, kind) {
  let info
  try { info = await sharp(from).metadata() } catch { throw new HttpError(415, 'not_image') }
  if (!['jpeg', 'png', 'webp'].includes(info.format) || !info.width || !info.height) throw new HttpError(415, 'not_image')
  if (kind === 'background') {
    if (info.width !== BACKGROUND_SIZE || info.height !== BACKGROUND_SIZE) throw new HttpError(422, 'bad_background_size')
    await sharp(from).webp({ quality: 90 }).toFile(to)
  } else {
    await sharp(from).rotate().resize({ width: 800, height: 800, fit: 'inside', withoutEnlargement: true }).webp({ quality: 85 }).toFile(to)
  }
}

// Person cards: a public page per registry person (tagline, biography, social links, optionally their own 3D avatar). A person edits
// their own card; an admin edits every card and is the only one who adds or removes avatars. Nothing here ever shows a Discord ID.
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import { checkGlb, cleanCard, MAX_AVATAR, MAX_IMAGE, prepareImage } from '../cards.mjs'
import { HttpError } from '../errors.mjs'
import { avatarName, imageName, personDir, TRASH } from '../layout.mjs'
import { sha256 } from '../photos/hash.mjs'
import { knownPeople } from '../people.mjs'
import { normName } from '../policy.mjs'

const stamp = () => new Date().toISOString().replace(/[-:.]/g, '')

// The proxy in front of the API puts the visitor's address first in X-Forwarded-For.
const clientIp = (req) => String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket.remoteAddress || 'unknown'

// The page the visitor was on, only when it is really one of our own pages
const pageOnOurSite = (page, siteOrigins) => {
  try { return siteOrigins.includes(new URL(page).origin) ? new URL(page).href : siteOrigins[0] } catch { return siteOrigins[0] }
}

export function cardRoutes({ route, json, readJson, saveBody, guardOrigin, guardMember, guardAvatar, guardImage, guardMutation }, { cfg, registry, queue, storage, notifier, store }) {
  const avatarDir = path.join(cfg.dataDir, 'avatars') // our copy of the avatars, so the box is asked only once
  const imageDir = path.join(cfg.dataDir, 'card-images') // and of the card pictures
  let receiving = 0

  const keyOf = (raw) => { try { return normName(decodeURIComponent(raw)) } catch { return '' } }
  // A card belongs to someone in the registry, with or without a Discord ID. An admin can also open the card of a name that is only
  // tagged in photos; saving it adds that name to the registry.
  const find = (key, viewer) => {
    const person = registry.list().find((p) => normName(p.name) === key)
    if (person || !viewer?.admin) return person
    return knownPeople(store.all(), registry).find((p) => normName(p.name) === key)
  }
  const view = (person) => ({
    name: person.name,
    tagline: person.card?.tagline ?? '',
    blocks: person.card?.blocks ?? [],
    background: person.card?.background ?? '', // the file name: the picture is at /card-images/<file>
    avatar: person.card?.avatar ? `${cfg.baseUrl}/avatars/${person.card.avatar}` : '',
  })
  const objectOf = (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_json')
    return body
  }

  // GET /api/cards/:name -> { card: { name, tagline, bio, links, avatar } }, for anyone
  route('GET', /^\/api\/cards\/([^/]+)$/, ({ res, params, viewer }) => {
    const person = find(keyOf(params[0]), viewer)
    if (!person) throw new HttpError(404, 'not_found')
    json(res, 200, { card: view(person) })
  })

  // POST /api/cards/:name/headpets, from our own website, signed in or not: the bot tells that person on Discord. Always 204, so the
  // answer never reveals who has a Discord account linked or whether a message went out.
  route('POST', /^\/api\/cards\/([^/]+)\/headpets$/, async ({ req, res, params, viewer }) => {
    guardOrigin(req)
    const person = find(keyOf(params[0]))
    if (!person) throw new HttpError(404, 'not_found')
    const { page } = await readJson(req, 4096)
    notifier.headpets({ name: person.name, viewer, ip: clientIp(req), page: pageOnOurSite(page, cfg.siteOrigins) })
    json(res, 204)
  })

  // PUT /api/admin/cards/:name { tagline?, bio?, links?, background? }: a person's own card, or any card for an admin. Another person's card is a 403
  // whether or not that person exists.
  route('PUT', /^\/api\/admin\/cards\/([^/]+)$/, async (ctx) => {
    guardMember(ctx)
    const key = keyOf(ctx.params[0])
    if (!ctx.viewer.admin && normName(ctx.viewer.person) !== key) throw new HttpError(403, 'forbidden')
    const person = find(key, ctx.viewer)
    if (!person) throw new HttpError(404, 'not_found')
    const card = cleanCard(objectOf(await readJson(ctx.req, 8 * 1024 * 1024)), { strict: true })
    json(ctx.res, 200, { card: view(await queue.run(() => registry.setCard(person.name, card))) })
  })

  // The avatar file: any card that uses it makes it public, nothing else is served from here.
  route('GET', /^\/avatars\/([0-9a-f]{16}\.glb)$/, async ({ res, params }) => {
    const name = params[0]
    if (!registry.usesAvatar(name)) throw new HttpError(404, 'not_found')
    const file = path.join(avatarDir, avatarName(name))
    let info = await stat(file).catch(() => null)
    if (!info) {
      await storage.get(personDir(registry.avatarFolder(name)), [avatarName(name)], avatarDir).catch(() => {})
      info = await stat(file).catch(() => null)
    }
    if (!info) throw new HttpError(404, 'not_found')
    res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': info.size, 'Cache-Control': 'public, max-age=31536000, immutable' })
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  })

  const trashAvatar = (folder, name) => storage.move(`${personDir(folder)}/${avatarName(name)}`, `${TRASH}/${avatarName(name).slice(0, -4)}.${stamp()}.glb`).catch(() => {}) // moved, never deleted

  // POST /api/admin/cards/:name/avatar, body = the GLB (admin only): checked, put on the box, confirmed by its hash, then set on the card
  route('POST', /^\/api\/admin\/cards\/([^/]+)\/avatar$/, async (ctx) => {
    guardAvatar(ctx)
    const person = find(keyOf(ctx.params[0]), ctx.viewer)
    if (!person) throw new HttpError(404, 'not_found')
    if (!cfg.writeToBox) throw new HttpError(503, 'read_only')
    if (receiving >= 2) throw new HttpError(429, 'busy', { 'Retry-After': '5' })
    receiving++
    const dir = path.join(cfg.dataDir, 'tmp', randomUUID())
    const file = path.join(dir, 'avatar.glb')
    try {
      await mkdir(dir, { recursive: true })
      await checkGlb(file, await saveBody(ctx.req, file, MAX_AVATAR))
      const sha = await sha256(file)
      const name = `${sha.slice(0, 16)}.glb`
      const folder = registry.plannedFolder(person.name)
      await storage.put([{ local: file, remote: `${personDir(folder)}/${avatarName(name)}` }])
      if ((await storage.hashes(personDir(folder), [avatarName(name)])).get(avatarName(name)) !== sha) throw new HttpError(502, 'upload_failed')
      await mkdir(avatarDir, { recursive: true })
      await copyFile(file, path.join(avatarDir, avatarName(name)))
      const before = person.card?.avatar
      const saved = await queue.run(() => registry.setAvatar(person.name, name))
      if (before && before !== name) await trashAvatar(folder, before)
      json(ctx.res, 200, { card: view(saved) })
    } finally {
      receiving--
      await rm(dir, { recursive: true, force: true })
    }
  })

  // POST /api/admin/cards/:name/avatar/remove (admin only): off the card, the file moved to /website/trash
  route('POST', /^\/api\/admin\/cards\/([^/]+)\/avatar\/remove$/, async (ctx) => {
    guardMutation(ctx)
    const person = find(keyOf(ctx.params[0]), ctx.viewer)
    if (!person) throw new HttpError(404, 'not_found')
    const before = person.card?.avatar
    const saved = await queue.run(() => registry.setAvatar(person.name, ''))
    if (before) await trashAvatar(registry.plannedFolder(person.name), before)
    json(ctx.res, 200, { card: view(saved) })
  })

  // The card pictures: any card that uses one makes it public, nothing else is served from here.
  route('GET', /^\/card-images\/([0-9a-f]{16}\.webp)$/, async ({ res, params }) => {
    const name = params[0]
    if (!registry.imageFolder(name)) throw new HttpError(404, 'not_found')
    const file = path.join(imageDir, imageName(name))
    let info = await stat(file).catch(() => null)
    if (!info) {
      await storage.get(personDir(registry.imageFolder(name)), [imageName(name)], imageDir).catch(() => {})
      info = await stat(file).catch(() => null)
    }
    if (!info) throw new HttpError(404, 'not_found')
    res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': info.size, 'Cache-Control': 'public, max-age=31536000, immutable' })
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  })

  // POST /api/admin/cards/:name/image?kind=background|price, body = the picture (JPEG, PNG or WebP): the person themselves or an admin.
  // It is checked, stored as WebP in the person's folder and answered as { image: '<file>' }; the card only uses it once it is saved with it.
  route('POST', /^\/api\/admin\/cards\/([^/]+)\/image$/, async (ctx) => {
    guardImage(ctx)
    const key = keyOf(ctx.params[0])
    if (!ctx.viewer.admin && normName(ctx.viewer.person) !== key) throw new HttpError(403, 'forbidden')
    const person = find(key, ctx.viewer)
    if (!person) throw new HttpError(404, 'not_found')
    if (!cfg.writeToBox) throw new HttpError(503, 'read_only')
    const kind = ctx.url.searchParams.get('kind') === 'background' ? 'background' : 'price'
    if (receiving >= 2) throw new HttpError(429, 'busy', { 'Retry-After': '5' })
    receiving++
    const dir = path.join(cfg.dataDir, 'tmp', randomUUID())
    try {
      await mkdir(dir, { recursive: true })
      await saveBody(ctx.req, path.join(dir, 'upload'), MAX_IMAGE)
      await prepareImage(path.join(dir, 'upload'), path.join(dir, 'image.webp'), kind)
      const sha = await sha256(path.join(dir, 'image.webp'))
      const image = `${sha.slice(0, 16)}.webp`
      const folder = registry.plannedFolder(person.name)
      await storage.put([{ local: path.join(dir, 'image.webp'), remote: `${personDir(folder)}/${imageName(image)}` }])
      if ((await storage.hashes(personDir(folder), [imageName(image)])).get(imageName(image)) !== sha) throw new HttpError(502, 'upload_failed')
      await mkdir(imageDir, { recursive: true })
      await copyFile(path.join(dir, 'image.webp'), path.join(imageDir, imageName(image)))
      json(ctx.res, 200, { image })
    } finally {
      receiving--
      await rm(dir, { recursive: true, force: true })
    }
  })
}

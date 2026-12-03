// Person cards: a public page per registry person (tagline, biography, social links, optionally their own 3D avatar). A person edits
// their own card; an admin edits every card and is the only one who adds or removes avatars. Nothing here ever shows a Discord ID.
import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, rm, stat } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import path from 'node:path'
import { checkGlb, cleanCard, MAX_AVATAR } from '../cards.mjs'
import { HttpError } from '../errors.mjs'
import { sha256 } from '../photos/hash.mjs'
import { normName } from '../policy.mjs'

const AVATARS = '/photos/avatars' // on the box, named by content so nothing is ever overwritten
const TRASH = '/photos/trash'
const stamp = () => new Date().toISOString().replace(/[-:.]/g, '')

export function cardRoutes({ route, json, readJson, saveBody, guardMember, guardAvatar, guardMutation }, { cfg, registry, queue, storage }) {
  const avatarDir = path.join(cfg.dataDir, 'avatars') // our copy of the avatars, so the box is asked only once
  let receiving = 0

  const keyOf = (raw) => { try { return normName(decodeURIComponent(raw)) } catch { return '' } }
  const find = (key) => registry.list().find((person) => normName(person.name) === key)
  const view = (person) => ({
    name: person.name,
    tagline: person.card?.tagline ?? '',
    bio: person.card?.bio ?? '',
    links: person.card?.links ?? [],
    avatar: person.card?.avatar ? `${cfg.baseUrl}/avatars/${person.card.avatar}` : '',
  })
  const objectOf = (body) => {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_json')
    return body
  }

  // GET /api/cards/:name -> { card: { name, tagline, bio, links, avatar } }, for anyone
  route('GET', /^\/api\/cards\/([^/]+)$/, ({ res, params }) => {
    const person = find(keyOf(params[0]))
    if (!person) throw new HttpError(404, 'not_found')
    json(res, 200, { card: view(person) })
  })

  // PUT /api/admin/cards/:name { tagline?, bio?, links? }: a person's own card, or any card for an admin. Another person's card is a 403
  // whether or not that person exists.
  route('PUT', /^\/api\/admin\/cards\/([^/]+)$/, async (ctx) => {
    guardMember(ctx)
    const key = keyOf(ctx.params[0])
    if (!ctx.viewer.admin && normName(ctx.viewer.person) !== key) throw new HttpError(403, 'forbidden')
    const person = find(key)
    if (!person) throw new HttpError(404, 'not_found')
    const card = cleanCard(objectOf(await readJson(ctx.req)), { strict: true })
    json(ctx.res, 200, { card: view(await queue.run(() => registry.setCard(person.name, card))) })
  })

  // The avatar file: any card that uses it makes it public, nothing else is served from here.
  route('GET', /^\/avatars\/([0-9a-f]{16}\.glb)$/, async ({ res, params }) => {
    const name = params[0]
    if (!registry.usesAvatar(name)) throw new HttpError(404, 'not_found')
    const file = path.join(avatarDir, name)
    let info = await stat(file).catch(() => null)
    if (!info) {
      await storage.get(AVATARS, [name], avatarDir).catch(() => {})
      info = await stat(file).catch(() => null)
    }
    if (!info) throw new HttpError(404, 'not_found')
    res.writeHead(200, { 'Content-Type': 'model/gltf-binary', 'Content-Length': info.size, 'Cache-Control': 'public, max-age=31536000, immutable' })
    createReadStream(file).on('error', () => res.destroy()).pipe(res)
  })

  const trashAvatar = (name) => storage.move(`${AVATARS}/${name}`, `${TRASH}/avatar-${name.slice(0, -4)}.${stamp()}.glb`).catch(() => {}) // moved, never deleted

  // POST /api/admin/cards/:name/avatar, body = the GLB (admin only): checked, put on the box, confirmed by its hash, then set on the card
  route('POST', /^\/api\/admin\/cards\/([^/]+)\/avatar$/, async (ctx) => {
    guardAvatar(ctx)
    const person = find(keyOf(ctx.params[0]))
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
      await storage.put([{ local: file, remote: `${AVATARS}/${name}` }])
      if ((await storage.hashes(AVATARS, [name])).get(name) !== sha) throw new HttpError(502, 'upload_failed')
      await mkdir(avatarDir, { recursive: true })
      await copyFile(file, path.join(avatarDir, name))
      const before = person.card?.avatar
      const saved = await queue.run(() => registry.setAvatar(person.name, name))
      if (before && before !== name) await trashAvatar(before)
      json(ctx.res, 200, { card: view(saved) })
    } finally {
      receiving--
      await rm(dir, { recursive: true, force: true })
    }
  })

  // POST /api/admin/cards/:name/avatar/remove (admin only): off the card, the file moved to /photos/trash
  route('POST', /^\/api\/admin\/cards\/([^/]+)\/avatar\/remove$/, async (ctx) => {
    guardMutation(ctx)
    const person = find(keyOf(ctx.params[0]))
    if (!person) throw new HttpError(404, 'not_found')
    const before = person.card?.avatar
    const saved = await queue.run(() => registry.setAvatar(person.name, ''))
    if (before) await trashAvatar(before)
    json(ctx.res, 200, { card: view(saved) })
  })
}

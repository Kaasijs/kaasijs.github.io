// What admins get: the photo list for the editor, bulk edits, the people registry and the sync. Everything here needs an admin
// session (401 signed out, 403 for anyone else); changes also need to come from our own website (see guardMutation).
import { HttpError } from '../errors.mjs'
import { appendVary } from '../http.mjs'
import { cleanText } from '../photos/fields.mjs'
import { findDuplicates } from '../photos/duplicates.mjs'
import { filterPhotos, pageOf } from '../photos/search.mjs'
import { adminRecord } from '../photos/views.mjs'
import { knownPeople } from '../people.mjs'

const needAdmin = ({ viewer }) => {
  if (!viewer) throw new HttpError(401, 'sign_in')
  if (!viewer.admin) throw new HttpError(403, 'forbidden')
}
const objectOf = (body) => {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'bad_json')
  return body
}

export function adminRoutes({ route, json, readJson, guardMutation, guardUpload }, { cfg, store, registry, editor, sync, queue, trash, uploader }) {
  const syncStatus = () => {
    const { errors, skipped, ...rest } = sync.status
    return { ...rest, errors: errors.length, skipped: skipped.length, problems: [...errors.slice(0, 50), ...skipped.slice(0, 50)], queued: queue.size }
  }
  const personView = (person) => {
    const [entry] = knownPeople(store.all(), registry).filter((known) => known.name === person.name)
    return entry
  }

  // GET /api/admin/photos?limit=60&cursor=...&q=...&person=...&visibility=public|unlisted|private&incomplete=1 -> { items, next, total }
  route('GET', '/api/admin/photos', (ctx) => {
    needAdmin(ctx)
    const { searchParams } = ctx.url
    const asked = Number.parseInt(searchParams.get('limit') ?? '', 10)
    const limit = asked >= 1 ? Math.min(asked, 200) : 60
    const visibility = searchParams.get('visibility') ?? ''
    const matches = filterPhotos(store.all(), {
      q: (searchParams.get('q') ?? '').slice(0, 100),
      person: (searchParams.get('person') ?? '').slice(0, 100),
      visibility: ['public', 'unlisted', 'private'].includes(visibility) ? visibility : '',
      incomplete: searchParams.get('incomplete') === '1',
    })
    const { items, next } = pageOf(matches, { limit, cursor: searchParams.get('cursor') })
    appendVary(ctx.res, 'Cookie')
    json(ctx.res, 200, { items: items.map((photo) => adminRecord(photo, cfg.baseUrl, registry.accessNamesOf(photo.id))), next, total: matches.length })
  })

  // PATCH /api/admin/photos { ids, ops, dryRun? } -> { dryRun, summary, results, rev }
  route('PATCH', '/api/admin/photos', async (ctx) => {
    guardMutation(ctx)
    json(ctx.res, 200, await editor.edit(objectOf(await readJson(ctx.req))))
  })

  // GET /api/admin/duplicates -> { groups: [{ kind: 'same' | 'similar', items: [photo] }], pending }: pending is how many photos have no
  // fingerprint yet, so are not compared by look (they still are by file)
  route('GET', '/api/admin/duplicates', (ctx) => {
    needAdmin(ctx)
    const groups = findDuplicates(store.all()).map(({ kind, ids }) => ({ kind, items: ids.map((id) => adminRecord(store.get(id), cfg.baseUrl, registry.accessNamesOf(id))) }))
    appendVary(ctx.res, 'Cookie')
    json(ctx.res, 200, { groups, pending: sync.pendingFingerprints() })
  })

  // POST /api/admin/trash { ids } -> { results }: moves the originals to /photos/trash on the box and drops the photos from the library
  route('POST', '/api/admin/trash', async (ctx) => {
    guardMutation(ctx)
    json(ctx.res, 200, await trash.run(objectOf(await readJson(ctx.req))))
  })

  // POST /api/admin/upload?name=IMG_1.jpg, body = the JPEG -> { photo, similar }: added private, under a free name
  route('POST', '/api/admin/upload', async (ctx) => {
    guardUpload(ctx)
    const { photo, similar } = await uploader.add(ctx.req, ctx.url.searchParams.get('name') ?? '')
    json(ctx.res, 200, { photo: adminRecord(photo, cfg.baseUrl, registry.accessNamesOf(photo.id)), similar })
  })

  route('GET', '/api/admin/people', (ctx) => {
    needAdmin(ctx)
    appendVary(ctx.res, 'Cookie')
    json(ctx.res, 200, { people: knownPeople(store.all(), registry) })
  })

  // PUT /api/admin/people { name, discord? }: adds a person, or sets (or clears) the Discord ID of one we know. No delete, no rename.
  route('PUT', '/api/admin/people', async (ctx) => {
    guardMutation(ctx)
    const body = objectOf(await readJson(ctx.req))
    const name = cleanText(body.name, { max: 100 })
    if (!name) throw new HttpError(400, 'bad_name')
    const discord = body.discord === undefined || body.discord === null || body.discord === '' ? '' : String(body.discord).trim()
    if (discord && !/^\d{15,25}$/.test(discord)) throw new HttpError(400, 'bad_discord_id')
    const person = await queue.run(() => registry.upsertPerson({ name, discord }))
    json(ctx.res, 200, { person: personView(person) })
  })

  route('GET', '/api/admin/sync', (ctx) => {
    needAdmin(ctx)
    json(ctx.res, 200, syncStatus())
  })

  // starts a scan and answers at once; the editor asks GET /api/admin/sync how it is going
  route('POST', '/api/admin/sync', (ctx) => {
    guardMutation(ctx)
    sync.run()
    json(ctx.res, 202, syncStatus())
  })
}

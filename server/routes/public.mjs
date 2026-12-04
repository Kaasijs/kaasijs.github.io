// What visitors get: the photo list, the images, and who they are signed in as. Everything is filtered through policy.mjs.
import { createHash } from 'node:crypto'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { HttpError } from '../errors.mjs'
import { appendVary } from '../http.mjs'
import { isSafe, parseImageName } from '../ids.mjs'
import { ORIGINAL } from '../layout.mjs'
import { viewerRecord } from '../photos/views.mjs'
import { canView, listedTo, peopleFacets } from '../policy.mjs'

// who is asking, as a short word: it goes into the ETag so one person's cached answer is never reused for another
const viewerClass = (viewer) => (!viewer ? 'anon' : viewer.admin ? 'admin' : createHash('sha1').update(`${viewer.id}|${[...viewer.keys].sort().join('|')}`).digest('hex').slice(0, 12))

const MAX_DOWNLOADS = 3 // originals being fetched from the box at the same moment

export function publicRoutes({ route, json }, { cfg, store, registry, images, sync, storage }) {
  let downloading = 0
  route('GET', '/api/me', ({ res, viewer }) => json(res, 200, viewer ? { signedIn: true, name: viewer.name, person: viewer.person, admin: viewer.admin } : { signedIn: false }))

  const notReady = () => (!store.loaded || (!store.size && sync.status.state !== 'idle')) && new HttpError(503, sync.status.state === 'offline' ? 'storage_unreachable' : 'starting')

  // The photos this viewer may see and the site lists (newest first), who is in them, and who the viewer is.
  // ?limit=10 gives just the newest few, ?favorite=1 only the favorites.
  route('GET', '/api/photos', ({ req, res, url, viewer }) => {
    const waiting = notReady()
    if (waiting) throw waiting
    const wanted = Number.parseInt(url.searchParams.get('limit') ?? '', 10)
    const limit = wanted >= 1 ? Math.min(wanted, 5000) : Infinity
    const onlyFavorites = url.searchParams.get('favorite') === '1'
    appendVary(res, 'Cookie')
    const etag = `W/"${store.rev}.${registry.rev}.${viewerClass(viewer)}.${limit}.${onlyFavorites ? 'f' : 'a'}"`
    const headers = { 'Cache-Control': 'private, no-cache', ETag: etag } // always asked again, but a 304 is cheap
    if (req.headers['if-none-match']?.split(/\s*,\s*/).includes(etag)) {
      res.writeHead(304, headers)
      return res.end()
    }
    const visible = listedTo(store.all(), viewer, registry.access) // the site only lists photos that work, and not the unlisted ones
    const shown = onlyFavorites ? visible.filter((photo) => photo.favorite && !photo.private) : visible // only public photos are favorites
    json(res, 200, {
      viewer: viewer ? { name: viewer.name, person: viewer.person, admin: viewer.admin } : null,
      total: shown.length,
      people: peopleFacets(visible), // from the visible photos only, so nobody learns a name from a photo they cannot see
      cards: registry.list().map((person) => person.name), // who has a card to open (cards are public)
      photos: shown.slice(0, limit).map((photo) => viewerRecord(photo, cfg.baseUrl)),
    }, headers)
  })

  // One photo by its id, for a link to it (an unlisted photo is in no list but opens from its link). Not allowed and not there are
  // the same 404, like the images.
  route('GET', /^\/api\/photos\/([^/]+)$/, ({ res, params, viewer }) => {
    const waiting = notReady()
    if (waiting) throw waiting
    let id = ''
    try { id = decodeURIComponent(params[0]) } catch {}
    const photo = isSafe(id) && store.get(id)
    if (!photo || photo.status !== 'ok' || !canView(photo, viewer, registry.access)) throw new HttpError(404, 'not_found')
    appendVary(res, 'Cookie')
    json(res, 200, { photo: viewerRecord(photo, cfg.baseUrl) }, { 'Cache-Control': 'private, no-store' })
  })

  // The original JPEG, untouched (so with every bit of metadata in it, a GPS position included), for anyone who may see the photo. It
  // comes from the box into a temp folder that is removed when the response is over. Not allowed and not there are the same 404.
  route('GET', /^\/api\/photos\/([^/]+)\/download$/, async ({ res, params, viewer }) => {
    let id = ''
    try { id = decodeURIComponent(params[0]) } catch {}
    const photo = isSafe(id) && store.get(id)
    if (!photo || photo.status !== 'ok' || !canView(photo, viewer, registry.access)) throw new HttpError(404, 'not_found')
    if (downloading >= MAX_DOWNLOADS) throw new HttpError(429, 'busy', { 'Retry-After': '5' })
    downloading++
    const dir = path.join(cfg.dataDir, 'tmp', randomUUID())
    let released = false
    const release = () => { if (!released) { released = true; downloading--; rm(dir, { recursive: true, force: true }).catch(() => {}) } }
    try {
      const { ok } = await storage.get(ORIGINAL, [photo.file], dir)
      if (!ok.includes(photo.file)) throw new HttpError(404, 'not_found') // gone from the box since the last scan
      const file = path.join(dir, photo.file)
      res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Content-Length': (await stat(file)).size, 'Content-Disposition': `attachment; filename="${photo.file}"`, 'Cache-Control': 'private, no-store' })
      res.on('close', release)
      createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch (err) {
      release()
      throw err
    }
  })

  // A photo that does not exist, one that is private to this viewer and a malformed name all get the very same 404, decided
  // before anything is read, so the answer reveals nothing about which photos exist.
  route('GET', /^\/img\/([^/]+)$/, async ({ req, res, params, viewer }) => {
    let name = ''
    try { name = decodeURIComponent(params[0]) } catch {}
    const parsed = parseImageName(name)
    const photo = parsed && store.get(parsed.id)
    if (!photo || !canView(photo, viewer, registry.access)) throw new HttpError(404, 'not_found')
    const image = await images.get(parsed.id, parsed.w)
    if (!image) throw new HttpError(404, 'not_found')

    // Public photos may be kept by browsers and shared caches for a few minutes (a photo can turn private). Private ones never are.
    const open = !photo.private
    const headers = open ? { 'Cache-Control': 'public, max-age=300', ETag: image.etag } : { 'Cache-Control': 'private, no-store' }
    if (open && req.headers['if-none-match'] === image.etag) {
      res.writeHead(304, headers)
      return res.end()
    }
    res.writeHead(200, { ...headers, 'Content-Type': 'image/webp', 'Content-Length': image.size })
    createReadStream(image.path).on('error', () => res.destroy()).pipe(res)
  })
}

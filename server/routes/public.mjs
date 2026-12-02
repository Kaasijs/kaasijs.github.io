// What visitors get: the photo list, the images, and who they are signed in as. Everything is filtered through policy.mjs.
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { HttpError } from '../errors.mjs'
import { appendVary } from '../http.mjs'
import { parseImageName } from '../ids.mjs'
import { viewerRecord } from '../photos/views.mjs'
import { canView, peopleFacets } from '../policy.mjs'

// who is asking, as a short word: it goes into the ETag so one person's cached answer is never reused for another
const viewerClass = (viewer) => (!viewer ? 'anon' : viewer.admin ? 'admin' : createHash('sha1').update(`${viewer.id}|${[...viewer.keys].sort().join('|')}`).digest('hex').slice(0, 12))

export function publicRoutes({ route, json }, { cfg, store, registry, images, sync }) {
  route('GET', '/api/me', ({ res, viewer }) => json(res, 200, viewer ? { signedIn: true, name: viewer.name, admin: viewer.admin } : { signedIn: false }))

  // The photos this viewer may see (newest first), who is in them, and who the viewer is. ?limit=10 gives just the newest few.
  route('GET', '/api/photos', ({ req, res, url, viewer }) => {
    if (!store.loaded || (!store.size && sync.status.state !== 'idle')) throw new HttpError(503, sync.status.state === 'offline' ? 'storage_unreachable' : 'starting')
    const wanted = Number.parseInt(url.searchParams.get('limit') ?? '', 10)
    const limit = wanted >= 1 ? Math.min(wanted, 5000) : Infinity
    appendVary(res, 'Cookie')
    const etag = `W/"${store.rev}.${registry.rev}.${viewerClass(viewer)}.${limit}"`
    const headers = { 'Cache-Control': 'private, no-cache', ETag: etag } // always asked again, but a 304 is cheap
    if (req.headers['if-none-match']?.split(/\s*,\s*/).includes(etag)) {
      res.writeHead(304, headers)
      return res.end()
    }
    const visible = store.all().filter((photo) => photo.status === 'ok' && canView(photo, viewer, registry.access)) // the site only lists photos that work
    json(res, 200, {
      viewer: viewer ? { name: viewer.name, admin: viewer.admin } : null,
      total: visible.length,
      people: peopleFacets(visible), // from the visible photos only, so nobody learns a name from a photo they cannot see
      photos: visible.slice(0, limit).map((photo) => viewerRecord(photo, cfg.baseUrl)),
    }, headers)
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

// The HTTP plumbing: a small route table, JSON helpers, CORS and the checks every state-changing request has to pass.
import { createWriteStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { HttpError } from './errors.mjs'

export function appendVary(res, value) {
  const have = String(res.getHeader('Vary') ?? '').split(/\s*,\s*/).filter(Boolean)
  if (!have.some((v) => v.toLowerCase() === value.toLowerCase())) have.push(value)
  res.setHeader('Vary', have.join(', '))
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

export function createHttp(cfg, { viewerFrom, log = () => {} }) {
  const routes = []
  const origins = new Set([...cfg.siteOrigins, cfg.apiOrigin]) // the website, and this server's own address
  // route('GET', '/api/photos', handler) or route('GET', /^\/img\/([^/]+)$/, handler); regex groups arrive as params
  const route = (method, pattern, handler) =>
    routes.push({ method, pattern: pattern instanceof RegExp ? pattern : new RegExp(`^${escapeRegExp(pattern)}$`), handler })

  function json(res, status, body, headers = {}) {
    if (status === 204) {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...headers })
      return res.end()
    }
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers })
    res.end(JSON.stringify(body))
  }

  async function readJson(req, max = 64 * 1024) {
    let size = 0
    const chunks = []
    for await (const chunk of req) {
      size += chunk.length
      if (size > max) throw new HttpError(413, 'too_big', { Connection: 'close' })
      chunks.push(chunk)
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') } catch { throw new HttpError(400, 'bad_json') }
  }

  // State-changing requests must come from our own website: an allowed Origin (a missing one is refused too) and, where
  // the browser sends it, a same-site Sec-Fetch-Site. Lax cookies alone would still be sent from a sibling subdomain.
  function guardOrigin(req) {
    if (!origins.has(req.headers.origin)) throw new HttpError(403, 'forbidden_origin')
    const site = req.headers['sec-fetch-site']
    if (site && !['same-origin', 'same-site', 'none'].includes(site)) throw new HttpError(403, 'forbidden_origin')
  }

  // Admin-only mutations: signed in (401), admin (403), our own website, and JSON (which forces a CORS preflight).
  function guardMutation({ req, viewer }) {
    if (!viewer) throw new HttpError(401, 'sign_in')
    if (!viewer.admin) throw new HttpError(403, 'forbidden')
    guardOrigin(req)
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'json_only')
  }

  // Mutations a signed-in registry person may make too (their own card, the visibility of the photos they are in); the route narrows it down.
  function guardMember({ req, viewer }) {
    if (!viewer) throw new HttpError(401, 'sign_in')
    if (!viewer.admin && !viewer.person) throw new HttpError(403, 'forbidden')
    guardOrigin(req)
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'json_only')
  }

  // An avatar upload is admin-only; its body is the GLB itself.
  function guardAvatar({ req, viewer }) {
    if (!viewer) throw new HttpError(401, 'sign_in')
    if (!viewer.admin) throw new HttpError(403, 'forbidden')
    guardOrigin(req)
    if (!/^model\/gltf-binary(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'glb_only')
  }

  // A card picture: from the person whose card it is, or an admin (the route checks whose). The body is the image itself.
  function guardImage({ req, viewer }) {
    if (!viewer) throw new HttpError(401, 'sign_in')
    if (!viewer.admin && !viewer.person) throw new HttpError(403, 'forbidden')
    guardOrigin(req)
    if (!/^image\/(?:jpeg|png|webp)(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'image_only')
  }

  // An upload is admin-only like a change, but its body is the image itself (image/jpeg, which also forces a CORS preflight).
  function guardUpload({ req, viewer }) {
    if (!viewer) throw new HttpError(401, 'sign_in')
    if (!viewer.admin) throw new HttpError(403, 'forbidden')
    guardOrigin(req)
    if (!/^image\/jpeg(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'jpeg_only')
  }

  // Streams the request body into a file, refusing anything over max bytes (the size is checked up front and again while it arrives).
  async function saveBody(req, file, max) {
    const length = Number(req.headers['content-length'])
    if (!(length > 0)) throw new HttpError(411, 'length_required', { Connection: 'close' })
    if (length > max) throw new HttpError(413, 'too_big', { Connection: 'close' })
    let size = 0
    await pipeline(req, async function* count(chunks) {
      for await (const chunk of chunks) {
        size += chunk.length
        if (size > max) throw new HttpError(413, 'too_big', { Connection: 'close' })
        yield chunk
      }
    }, createWriteStream(file))
    return size
  }

  async function handle(req, res) {
    let url
    let viewer = null
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.on('finish', () => log({ op: 'request', method: req.method, path: url?.pathname ?? '?', status: res.statusCode, who: viewer ? (viewer.admin ? 'admin' : 'user') : 'anon' }))
    try {
      url = new URL(req.url, cfg.baseUrl)
      appendVary(res, 'Origin')
      const origin = req.headers.origin
      const allowed = origins.has(origin)
      if (allowed) {
        res.setHeader('Access-Control-Allow-Origin', origin) // only ever an exact, allow-listed origin
        res.setHeader('Access-Control-Allow-Credentials', 'true')
      }
      if (req.method === 'OPTIONS') {
        if (!allowed) throw new HttpError(403, 'forbidden_origin')
        return json(res, 204, undefined, { 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '600' })
      }
      viewer = viewerFrom(req)
      for (const r of routes) {
        const match = r.method === req.method ? r.pattern.exec(url.pathname) : null
        if (match) return await r.handler({ req, res, url, params: match.slice(1), viewer })
      }
      throw new HttpError(404, 'not_found')
    } catch (err) {
      const known = err instanceof HttpError
      if (!known) log({ op: 'error', code: err?.code ?? err?.name ?? 'error' }) // never the message: it can hold hosts and key paths
      if (res.headersSent) return res.end()
      json(res, known ? err.status : 500, { error: known ? err.code : 'server_error', ...(known ? err.detail : {}) }, err.headers)
    }
  }

  return { route, handle, json, readJson, saveBody, guardOrigin, guardMutation, guardMember, guardAvatar, guardImage, guardUpload }
}

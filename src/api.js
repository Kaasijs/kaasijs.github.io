// Talks to the photo API (the server/ folder). Every call carries the login cookie. A failed call throws an ApiError holding the
// server's error code, or 'offline' when the server could not be reached at all.
export const API = (import.meta.env.VITE_API_URL ?? '').replace(/\/$/, '')

export class ApiError extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

async function call(path, { method = 'GET', body } = {}) {
  let res
  try {
    res = await fetch(`${API}${path}`, {
      method,
      credentials: 'include',
      headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' }, // JSON is also what the server insists on for changes
      body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
    })
  } catch {
    throw new ApiError(0, 'offline')
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'error')
  return data
}

// ?a=1&b=2 from an object, leaving out what is empty
const query = (params) => new URLSearchParams(Object.entries(params).filter(([, value]) => value !== '' && value !== undefined && value !== null)).toString()

export const signInUrl = (back = location.href) => `${API}/auth/login?return=${encodeURIComponent(back)}`
export const signOut = () => call('/auth/logout', { method: 'POST' })
export const me = () => call('/api/me') // { signedIn, name?, admin? }
export const photos = (params = {}) => call(`/api/photos?${query(params)}`) // the photos this visitor may see and the site lists: { viewer, total, people, photos }
export const downloadUrl = (id) => `${API}/api/photos/${encodeURIComponent(id)}/download` // the original JPEG, as a file to save
export const photo = (id) => call(`/api/photos/${encodeURIComponent(id)}`) // one photo for a link to it, unlisted ones too: { photo }

export const card = (name) => call(`/api/cards/${encodeURIComponent(name)}`) // { card: { name, tagline, bio, links, background, avatar } }, for anyone

export const profilePicture = (name) => `${API}/api/profiles/${encodeURIComponent(name.toLowerCase())}` // the picture taken from their Discord
export const cardImage = (file) => `${API}/card-images/${file}` // a card's background or pricesheet picture

export const headpets = (name) => call(`/api/cards/${encodeURIComponent(name)}/headpets`, { method: 'POST', body: { page: location.href } }) // tells that person on Discord, and where it happened

export const admin = {
  photo: (id) => call(`/api/admin/photos/${encodeURIComponent(id)}`), // { photo }
  saveCard: (name, card) => call(`/api/admin/cards/${encodeURIComponent(name)}`, { method: 'PUT', body: card }), // { card }
  removeAvatar: (name) => call(`/api/admin/cards/${encodeURIComponent(name)}/avatar/remove`, { method: 'POST' }),
  async uploadImage(name, file, kind) { // a card picture (kind: 'background' or 'price') is the body -> { image }, the file name to save on the card
    let res
    try {
      res = await fetch(`${API}/api/admin/cards/${encodeURIComponent(name)}/image?kind=${kind}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': file.type }, body: file })
    } catch {
      throw new ApiError(0, 'offline')
    }
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(res.status, data?.error ?? 'error')
    return data
  },
  async uploadAvatar(name, file) { // the GLB itself is the body -> { card }
    let res
    try {
      res = await fetch(`${API}/api/admin/cards/${encodeURIComponent(name)}/avatar`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'model/gltf-binary' }, body: file })
    } catch {
      throw new ApiError(0, 'offline')
    }
    const data = await res.json().catch(() => null)
    if (!res.ok) throw new ApiError(res.status, data?.error ?? 'error')
    return data
  },
  photos: (params) => call(`/api/admin/photos?${query(params)}`), // { items, next, total }
  edit: (ids, ops, dryRun = false) => call('/api/admin/photos', { method: 'PATCH', body: { ids, ops, dryRun } }), // { dryRun, summary, results }
  people: () => call('/api/admin/people'), // { people: [{ name, discord?, photos, registered }] }
  savePerson: (person) => call('/api/admin/people', { method: 'PUT', body: person }), // { person }
  scan: () => call('/api/admin/sync', { method: 'POST' }),
  scanStatus: () => call('/api/admin/sync'),
  forgetMissing: () => call('/api/admin/forget-missing', { method: 'POST' }), // { removed }: the photos whose file is gone from the box
  trash: (ids) => call('/api/admin/trash', { method: 'POST', body: { ids } }), // { results: [{ id, status, error? }] }
  // One JPEG, sent as it is (the file itself is the body). -> { photo, similar }. An ApiError carries `of`, the photo it repeats, for 'duplicate'.
  async upload(file) {
    let res
    try {
      res = await fetch(`${API}/api/admin/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', credentials: 'include', headers: { 'Content-Type': 'image/jpeg' }, body: file })
    } catch {
      throw new ApiError(0, 'offline')
    }
    const data = await res.json().catch(() => null)
    if (!res.ok) throw Object.assign(new ApiError(res.status, data?.error ?? 'error'), { of: data?.of })
    return data
  },
}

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
export const photos = (params = {}) => call(`/api/photos?${query(params)}`) // the photos this visitor may see: { viewer, total, people, photos }

export const admin = {
  photos: (params) => call(`/api/admin/photos?${query(params)}`), // { items, next, total }
  edit: (ids, ops, dryRun = false) => call('/api/admin/photos', { method: 'PATCH', body: { ids, ops, dryRun } }), // { dryRun, summary, results }
  people: () => call('/api/admin/people'), // { people: [{ name, discord?, photos, registered }] }
  savePerson: (person) => call('/api/admin/people', { method: 'PUT', body: person }), // { person }
  scan: () => call('/api/admin/sync', { method: 'POST' }),
  scanStatus: () => call('/api/admin/sync'),
}

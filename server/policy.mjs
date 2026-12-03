// Who may see which photo. This file is the only place that decides it; every route that returns a photo, its details or
// anything derived from it (people lists, counts) goes through here.
//
//   a photo is visible when it is readable and (it is not private, or the viewer is an admin, or the viewer is a registry
//   person who is tagged in the photo or on its access list). Admins also see unreadable and missing photos.
//   unlisted photos are visible like public ones, but no list contains them (listedTo).

// People's names are lowercase everywhere (lowerName); they are matched ignoring case, spacing and look-alike characters ("Ｌuna" = "luna").
export const lowerName = (name) => String(name).trim().toLocaleLowerCase('en-US')
export const normName = (name) => String(name).normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US')

// photo: a stored record, viewer: { admin, keys } or null, access: Map(photo id -> Set of normalized names)
export function canView(photo, viewer, access) {
  if (viewer?.admin) return true
  if (photo.status !== 'ok') return false
  if (!photo.private) return true
  if (!viewer?.keys.size) return false
  if (photo.people.some((name) => viewer.keys.has(normName(name)))) return true
  for (const key of access.get(photo.id) ?? []) if (viewer.keys.has(key)) return true
  return false
}

// the member scope: a signed-in registry person sees and edits (visibility only) the readable photos they are tagged in
export const taggedIn = (photo, viewer) => photo.status === 'ok' && !!viewer?.keys.size && photo.people.some((name) => viewer.keys.has(normName(name)))

export const visibleTo = (photos, viewer, access) => photos.filter((photo) => canView(photo, viewer, access))

// What the site lists (gallery, home, people filter): what the viewer may see, readable, and not unlisted. An unlisted photo can be
// viewed (canView) by anyone who has its link, but it is in no list for anyone, admins included.
export const listedTo = (photos, viewer, access) => photos.filter((photo) => photo.status === 'ok' && !photo.unlisted && canView(photo, viewer, access))

// The people filter and its counts, from the photos the viewer may see and nothing else.
export function peopleFacets(visible) {
  const found = new Map()
  for (const photo of visible) {
    for (const name of photo.people) {
      const key = normName(name)
      const entry = found.get(key) ?? { name, count: 0 }
      entry.count++
      found.set(key, entry)
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

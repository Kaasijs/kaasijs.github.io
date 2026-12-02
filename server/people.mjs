// The people an admin can pick from: everyone in the registry plus every name found in a photo, with how many photos each is in.
// (Admins only: it counts private photos too.)
import { normName } from './policy.mjs'

export function knownPeople(photos, registry) {
  const found = new Map()
  for (const person of registry.list()) {
    found.set(normName(person.name), { name: person.name, ...(person.discord ? { discord: person.discord } : {}), photos: 0, registered: true })
  }
  for (const photo of photos) {
    for (const name of photo.people) {
      const key = normName(name)
      if (!found.has(key)) found.set(key, { name, photos: 0, registered: false })
      found.get(key).photos++
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name))
}

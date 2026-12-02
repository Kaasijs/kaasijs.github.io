// Finding the same photo more than once. Two photos are linked when they are the same file (equal sha256) or look alike (fingerprints
// within LIKE bits, and about the same shape); linked photos form a group. Pure: records in, groups out.
import { distance, informative, LIKE } from './fingerprint.mjs'

const shape = (rec) => (rec.h ? rec.w / rec.h : 0)
const sameShape = (a, b) => Math.abs(shape(a) - shape(b)) <= 0.03 * Math.max(shape(a), shape(b), 1)

// is b a copy of a, by file or by look?
export const linked = (a, b) =>
  (a.sha !== '' && a.sha === b.sha) || (informative(a.dh) && informative(b.dh) && sameShape(a, b) && distance(a.dh, b.dh) <= LIKE)

// -> [{ kind: 'same' | 'similar', ids: [...] }], the biggest file of each group first. Only readable photos count.
export function findDuplicates(records) {
  const photos = records.filter((rec) => rec.status === 'ok')
  const parent = photos.map((_, i) => i)
  const root = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i }
  for (let i = 0; i < photos.length; i++) {
    for (let j = i + 1; j < photos.length; j++) if (linked(photos[i], photos[j])) parent[root(j)] = root(i)
  }
  const groups = new Map()
  photos.forEach((rec, i) => groups.set(root(i), [...(groups.get(root(i)) ?? []), rec]))
  return [...groups.values()]
    .filter((members) => members.length > 1)
    .map((members) => {
      members.sort((a, b) => b.size - a.size || a.id.localeCompare(b.id))
      return { kind: members.every((rec) => rec.sha !== '' && rec.sha === members[0].sha) ? 'same' : 'similar', ids: members.map((rec) => rec.id) }
    })
    .sort((a, b) => a.ids[0].localeCompare(b.ids[0]))
}

// the other photos that look like or are copies of this one
export const similarTo = (rec, records) => records.filter((other) => other.id !== rec.id && other.status === 'ok' && linked(rec, other)).map((other) => other.id)

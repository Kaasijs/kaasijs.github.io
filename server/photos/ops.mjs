// What a list of changes means. validateIds and validateOps check what the editor sent before anything happens; applyOps is the
// pure part: what the changes do to one photo, and which fields that touches. No I/O in here.
import { FIELDS, modesOf } from '../../shared/fields.js'
import { HttpError } from '../errors.mjs'
import { isSafe } from '../ids.mjs'
import { normName } from '../policy.mjs'
import { cleanList, cleanText, FIELD, normalizeTaken, RESERVED_TAGS, visibilityOf } from './fields.mjs'

const MAX_IDS = 25 // photos per request (the editor sends bigger selections in chunks)
const MAX_OPS = 20

export function validateIds(ids) {
  if (!Array.isArray(ids) || !ids.length) throw new HttpError(400, 'no_ids')
  if (ids.length > MAX_IDS) throw new HttpError(400, 'too_many_ids')
  if (ids.some((id) => !isSafe(id))) throw new HttpError(400, 'bad_id')
  return [...new Set(ids)]
}

// ops: [{ field, mode: 'set' | 'add' | 'remove', value }] -> the same with every value cleaned. Throws a 400 for anything not allowed.
export function validateOps(ops) {
  if (!Array.isArray(ops) || !ops.length) throw new HttpError(400, 'no_ops')
  if (ops.length > MAX_OPS) throw new HttpError(400, 'too_many_ops')
  return ops.map((op) => {
    const field = FIELD.get(op?.field)
    if (!field) throw new HttpError(400, 'unknown_field')
    if (!modesOf(field).includes(op.mode)) throw new HttpError(400, 'bad_mode')
    return { field: field.key, mode: op.mode, value: cleanValue(field, op.value) }
  })
}

function cleanValue(field, value) {
  const bad = () => new HttpError(400, 'bad_value')
  switch (field.type) {
    case 'bool':
      if (typeof value !== 'boolean') throw bad()
      return value
    case 'enum':
      if (!field.options.includes(value)) throw bad()
      return value
    case 'date':
      if (value === null || value === '') return ''
      if (typeof value !== 'string') throw bad()
      if (normalizeTaken(value) === null) throw new HttpError(400, 'invalid_date')
      return value
    case 'list': {
      if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) throw bad()
      const list = cleanList(value, field)
      if (field.key === 'tags' && list.some((item) => RESERVED_TAGS.includes(normName(item)))) throw new HttpError(400, 'reserved_keyword') // those are the visibility and favorite switches
      return list
    }
    default:
      if (value !== null && typeof value !== 'string') throw bad()
      return cleanText(value, field)
  }
}

export const sameList = (a, b) => a.length === b.length && a.every((item, i) => item === b[i])
const sameNames = (a, b) => {
  const x = new Set(a.map(normName))
  const y = new Set(b.map(normName))
  return x.size === y.size && [...x].every((key) => y.has(key))
}
function mergeList(current, mode, values) {
  const has = (list, item) => list.some((other) => normName(other) === normName(item))
  if (mode === 'set') return values
  if (mode === 'add') return [...current, ...values.filter((item) => !has(current, item))]
  return current.filter((item) => !has(values, item)) // remove
}

// rec: the stored record, accessNames: who it is shared with, ops: validated. -> { next, changes: [{ field, before, after }], keys }
export function applyOps(rec, accessNames, ops) {
  const before = { ...rec, access: accessNames, visibility: visibilityOf(rec) }
  const next = { ...before, people: [...rec.people], tags: [...rec.tags], access: [...accessNames] }
  for (const op of ops) {
    const field = FIELD.get(op.field)
    if (field.type === 'list') next[field.key] = mergeList(next[field.key], op.mode, op.value)
    else if (field.type === 'date') next.taken = op.value === '' ? '' : normalizeTaken(op.value, next.taken) // a date alone keeps the time
    else next[field.key] = op.value
  }
  if (next.visibility !== 'public') next.favorite = false // only public photos can be favorites
  next.private = next.visibility === 'private' // the record keeps both: the field the editor sets and the flags the rules read
  next.unlisted = next.visibility === 'unlisted'
  const changes = []
  for (const field of FIELDS) {
    const was = before[field.key]
    const now = next[field.key]
    const same = field.key === 'access' ? sameNames(was, now) : field.type === 'list' ? sameList(was, now) : was === now
    if (!same) changes.push({ field: field.key, before: was, after: now })
  }
  return { next, changes, keys: changes.map((change) => change.field) }
}

// Does a file, read back after the write, say what the next record says? (keywords, the visibility and the favorite mark share one
// list in the file, so they are checked together)
export function tookTheChange(after, next, keys) {
  const check = new Set(keys)
  if (['tags', 'visibility', 'favorite'].some((key) => check.has(key))) ['tags', 'private', 'unlisted', 'favorite'].forEach((key) => check.add(key))
  check.delete('visibility') // the file has no such key: its flags (private, unlisted) are what is read back
  return [...check].every((key) => (Array.isArray(after[key]) ? sameList(after[key], next[key]) : after[key] === next[key]))
}

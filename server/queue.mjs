// One job at a time, in the order they arrive. Sync and edits share one queue because both change the shared index and
// both talk to the box. When too many are waiting the next one is refused instead of piling up.
import { HttpError } from './errors.mjs'

export function createQueue({ max = 100 } = {}) {
  let tail = Promise.resolve()
  let waiting = 0
  return {
    get size() { return waiting },
    run(job) {
      if (waiting >= max) return Promise.reject(new HttpError(429, 'busy', { 'Retry-After': '5' }))
      waiting++
      const result = tail.then(job)
      tail = result.then(() => {}, () => {}).then(() => { waiting-- }) // the chain itself never rejects
      return result
    },
  }
}

import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'

// sha256 of a local file, streamed
export const sha256 = (file) => new Promise((resolve, reject) => {
  const hash = createHash('sha256')
  createReadStream(file).on('data', (chunk) => hash.update(chunk)).on('end', () => resolve(hash.digest('hex'))).on('error', reject)
})

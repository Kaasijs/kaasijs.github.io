// A picture's fingerprint, to find the same photo saved twice in different ways (resized, re-exported, edited). It is a 64-bit
// "difference hash": the picture as 9x8 grey squares, one bit for each square that is brighter than the one to its right. Two pictures
// that look alike differ in only a few bits, whatever their size or file format.
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

export const LIKE = 6 // bits that may differ for two photos to count as look-alikes

// file -> 16 hex digits. It is made from the small WebP, so the original never has to be read for it.
// The file is read into memory first: on Windows sharp would otherwise keep it open and it could not be removed afterwards.
export async function dhash(file) {
  const grid = await sharp(await readFile(file)).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer()
  let bits = ''
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits += grid[y * 9 + x] > grid[y * 9 + x + 1] ? '1' : '0'
  return BigInt(`0b${bits}`).toString(16).padStart(16, '0')
}

const ones = (n) => { // bits set in a 32-bit number
  n -= (n >>> 1) & 0x55555555
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return (((n + (n >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24
}
const halves = (hash) => [Number.parseInt(hash.slice(0, 8), 16), Number.parseInt(hash.slice(8), 16)]
export const distance = (a, b) => {
  const [ah, al] = halves(a)
  const [bh, bl] = halves(b)
  return ones((ah ^ bh) >>> 0) + ones((al ^ bl) >>> 0)
}

// A flat or almost flat picture says nothing (every flat picture has the same fingerprint), so it is never matched by look.
export const informative = (hash) => {
  if (!/^[0-9a-f]{16}$/.test(hash ?? '')) return false
  const [high, low] = halves(hash)
  const set = ones(high) + ones(low)
  return set >= 8 && set <= 56
}

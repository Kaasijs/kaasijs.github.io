// The WebP sizes the site loads, made with sharp. sharp drops metadata unless told to keep it, so no GPS position leaves the box.
import { randomUUID } from 'node:crypto'
import { mkdir, rename } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { SIZES, webName } from '../ids.mjs'

// { w, h } of a photo as it is shown (EXIF rotation applied)
export async function dimsOf(src) {
  const { width, height, orientation = 1 } = await sharp(src).metadata()
  return orientation >= 5 ? { w: height, h: width } : { w: width, h: height } // 5-8 are the sideways orientations
}

// Makes <id>-<width>.webp in outDir for every size -> { w, h }.
// Each file is written under a temp name and renamed, so a half-written image is never served.
export async function makeWebps(src, outDir, id, sizes = SIZES) {
  await mkdir(outDir, { recursive: true })
  for (const size of sizes) {
    const out = path.join(outDir, webName(id, size))
    const part = `${out}.${randomUUID()}.part.webp`
    await sharp(src).rotate().resize({ width: size, withoutEnlargement: true }).webp({ quality: 78 }).toFile(part)
    await rename(part, out)
  }
  return dimsOf(src)
}

// File and photo names end up in sftp batches and exiftool calls, so only plain names get through:
// no spaces, quotes or slashes, and not a run of dots. Anything else on the box is skipped and reported, never escaped.
export const SAFE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/
export const SIZES = [480, 1200, 2400] // WebP widths in px

export const isSafe = (name) => typeof name === 'string' && SAFE.test(name)
export const isJpeg = (name) => /\.jpe?g$/i.test(name)
export const fileToId = (file) => file.replace(/\.[^.]+$/, '') // the id is the file name without its extension
export const webName = (id, width) => `${id}-${width}.webp`

// '<id>-<width>.webp' -> { id, w }, or null when it is not one of our image names
export function parseImageName(name) {
  const m = /^(.+)-(480|1200|2400)\.webp$/.exec(String(name))
  return m && isSafe(m[1]) ? { id: m[1], w: Number(m[2]) } : null
}

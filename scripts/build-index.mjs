// Reads the metadata written into each photo (people, date, place, camera) and writes what the site loads:
//   src/photos.json  every photo, newest first (the gallery)
//   src/recent.json  the newest few (the home page strip)
//   src/people.json  everyone in the photos, with a profile picture if public/profiles has one
// Tagging a photo is all it takes to add it.
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises'
import { exiftool } from 'exiftool-vendored'
import sharp from 'sharp'

const RECENT = 10
// Web-size copies are made here (.cache/web/, which Vite serves at /web/ and copies into dist/web/) so the site never loads the multi-megabyte originals.
// To serve them from a CDN or bucket instead, upload .cache/web/ there and build with PHOTO_BASE=https://your.cdn
const SIZES = { thumb: 480, medium: 1200, large: 2400 } // widths in px
const BASE = (process.env.PHOTO_BASE ?? '').replace(/\/$/, '')
const exists = (file) => stat(file).then(() => true, () => false)
async function resize(file, id) {
  const urls = {}
  for (const [name, width] of Object.entries(SIZES)) {
    const out = `.cache/web/${id}-${width}.webp`
    if (!(await exists(out)) || (await stat(out)).mtimeMs < (await stat(`public/photos/${file}`)).mtimeMs) {
      await sharp(`public/photos/${file}`).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toFile(out)
    }
    urls[name] = `${BASE}/web/${encodeURIComponent(id)}-${width}.webp`
  }
  return urls
}
const list = (v) => [].concat(v || []) // a tag may hold one value or many
const slug = (name) => name.toLowerCase().replace(/\s+/g, '-') // profile pictures are public/profiles/<slug>.webp (or .png)
const write = (file, data) => writeFile(`src/${file}.json`, JSON.stringify(data, null, 2))

try {
  const files = (await readdir('public/photos').catch(() => [])).filter((f) => /\.jpe?g$/i.test(f))
  await mkdir('.cache/web', { recursive: true })
  const photos = await Promise.all(files.map(async (file) => {
    const t = await exiftool.read(`public/photos/${file}`)
    const id = file.replace(/\.[^.]+$/, '') // stable identity for links: #photo-<id>
    const date = t.DateTimeOriginal
    const when = date && typeof date !== 'string' ? date.toString() : '' // e.g. 2026-11-30T14:20:00+01:00; an unreadable date counts as undated
    return {
      id,
      ...(await resize(file, id)), // thumb, medium, large
      title: t.Title || t.ObjectName || file,
      people: list(t.PersonInImage),
      tags: list(t.Keywords),
      location: [t.City, t.Country].filter(Boolean).join(', '),
      photographer: t.Artist || t.Creator || '',
      camera: t.Model?.startsWith(t.Make) ? t.Model : [t.Make, t.Model].filter(Boolean).join(' '),
      lens: t.LensModel || '',
      settings: [t.FocalLength?.replace('.0 ', ' '), t.FNumber && `f/${t.FNumber}`, t.ExposureTime && `${t.ExposureTime}s`, t.ISO && `ISO ${t.ISO}`].filter(Boolean).join(' · '),
      when,
      date: when.slice(0, 10),
      month: when.slice(0, 7),
    }
  }))
  // newest first; undated photos last
  photos.sort((a, b) => b.when.localeCompare(a.when) || a.id.localeCompare(b.id))

  const profiles = new Set(await readdir('public/profiles').catch(() => []))
  const people = [...new Set(photos.flatMap((p) => p.people))]
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, profile: ['webp', 'png'].map((ext) => `${slug(name)}.${ext}`).find((f) => profiles.has(f))?.replace(/^/, '/profiles/') ?? '' }))

  await Promise.all([write('photos', photos), write('recent', photos.slice(0, RECENT)), write('people', people)])
  console.log(`indexed ${photos.length} photos, ${people.length} people`)
  const incomplete = photos.filter((p) => !p.date || !p.people.length)
  if (incomplete.length) console.warn(`${incomplete.length} photos have no date or no people tag, for example ${incomplete.slice(0, 3).map((p) => p.id).join(', ')}`)
} finally {
  await exiftool.end()
}

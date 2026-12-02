// What a stored record looks like to the outside. Visitors get the viewer record: only what the site shows, with absolute image
// addresses, and a `private` flag only when they are allowed to see that photo at all (so it never says anything to anyone else).
// Admins get the admin record: every editable field as it is in the file (an empty title stays empty), plus who it is shared with.
import { visibilityOf } from './fields.mjs'

const imageUrl = (baseUrl, id, width) => `${baseUrl}/img/${id}-${width}.webp`

export function adminRecord(rec, baseUrl, access) {
  return {
    id: rec.id, file: rec.file, size: rec.size, status: rec.status,
    title: rec.title, description: rec.description, photographer: rec.photographer, copyright: rec.copyright, event: rec.event,
    city: rec.city, country: rec.country, taken: rec.taken, people: rec.people, tags: rec.tags, visibility: visibilityOf(rec), favorite: rec.favorite, access,
    camera: rec.camera, lens: rec.lens, settings: rec.settings, w: rec.w, h: rec.h,
    thumb: imageUrl(baseUrl, rec.id, 480), medium: imageUrl(baseUrl, rec.id, 1200), large: imageUrl(baseUrl, rec.id, 2400),
  }
}

export function viewerRecord(rec, baseUrl) {
  const image = (width) => imageUrl(baseUrl, rec.id, width)
  return {
    id: rec.id,
    title: rec.title || rec.id,
    description: rec.description,
    people: rec.people,
    tags: rec.tags,
    location: [rec.city, rec.country].filter(Boolean).join(', '),
    photographer: rec.photographer,
    copyright: rec.copyright,
    event: rec.event,
    camera: rec.camera,
    lens: rec.lens,
    settings: rec.settings,
    taken: rec.taken,
    date: rec.taken.slice(0, 10),
    month: rec.taken.slice(0, 7),
    thumb: image(480),
    medium: image(1200),
    large: image(2400),
    w: rec.w,
    h: rec.h,
    ...(rec.private ? { private: true } : {}),
    ...(rec.unlisted ? { unlisted: true } : {}),
    ...(rec.favorite ? { favorite: true } : {}),
  }
}

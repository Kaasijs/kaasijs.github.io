// Where everything lives on the Storage Box. This is the only file that knows; change a path here and nowhere else.
//
//   /website/photos/original/<id>.jpg           the photos, with their metadata inside
//   /website/photos/web/<id>-<width>.webp       what the site loads
//   /website/photos/index.json                  a cache of the photos, rebuilt from the originals when missing
//   /website/photos/access.json                 who may see which private photo
//   /website/people/<folder>/person.json        one person: name, Discord ID, card
//   /website/people/<folder>/avatar-<hash>.glb  their 3D avatar
//   /website/people/<folder>/img-<hash>.webp    the card's background and pricesheet pictures
//   /website/trash/                             what the server removes is moved here, never deleted
//   /website/history/                           the previous copy of a file the server overwrote
export const ROOT = '/website'
export const ORIGINAL = `${ROOT}/photos/original`
export const WEB = `${ROOT}/photos/web`
export const PHOTO_INDEX = `${ROOT}/photos/index.json`
export const PHOTO_ACCESS = `${ROOT}/photos/access.json`
export const PEOPLE = `${ROOT}/people`
export const TRASH = `${ROOT}/trash`
export const HISTORY = `${ROOT}/history`

export const personDir = (folder) => `${PEOPLE}/${folder}`
export const personFile = (folder) => `${personDir(folder)}/person.json`
export const avatarName = (avatar) => `avatar-${avatar}` // avatar is the card's value: <16 hex>.glb
export const imageName = (image) => `img-${image}` // image is the card's value: <16 hex>.webp (the background and the pricesheet pictures)

// The folder of a person: their name made safe for the box (letters, digits . _ -), and a number when two names come out the same.
export function folderFor(name, taken) {
  const base = name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '') || 'person'
  let folder = base
  for (let n = 2; taken.has(folder); n++) folder = `${base}-${n}`
  return folder
}

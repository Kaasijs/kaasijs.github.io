// Profile pictures are plain files in public/profiles: the name in lowercase, spaces as dashes, as .webp (kaasijs.webp).
export const slug = (name) => name.toLowerCase().replace(/\s+/g, '-')
export const profileUrl = (name) => `/profiles/${slug(name)}.webp`

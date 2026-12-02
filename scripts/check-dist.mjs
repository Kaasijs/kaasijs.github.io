// Runs after every build (npm's postbuild). Nothing from the photo library may be published: photos only ever come from the photo server,
// which checks who is asking. This looks for the ways a photo or its details could still end up inside dist/ and stops the build if so.
import { readdirSync } from 'node:fs'
import path from 'node:path'

const DIST = 'dist'
const OWN = ['assets', 'profiles'] // the site's own pictures (backgrounds, logos, avatars) live here and may be images

const found = []
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name)
    const top = path.relative(DIST, file).split(path.sep)[0]
    if (entry.isDirectory()) {
      if (path.dirname(file) === DIST && ['photos', 'web'].includes(entry.name)) found.push(`${file}/ (a photo folder)`)
      else walk(file)
    } else if (/\.(jpe?g|heic|avif|tiff?)$/i.test(entry.name) && top !== 'assets') found.push(file)
    else if (/\.webp$/i.test(entry.name) && !OWN.includes(top)) found.push(file)
    else if (/\.json$/i.test(entry.name) && top !== 'assets') found.push(`${file} (data files could carry photo details)`)
  }
}

try {
  walk(DIST)
} catch (err) {
  console.error(`check-dist: cannot read ${DIST}/ (${err.code ?? err.message}). Run the build first.`)
  process.exit(1)
}

if (found.length) {
  console.error(`check-dist: ${DIST}/ must not hold photos or their details, but it has:\n  ${found.join('\n  ')}`)
  process.exit(1)
}
console.log(`check-dist: ${DIST}/ holds no photos`)

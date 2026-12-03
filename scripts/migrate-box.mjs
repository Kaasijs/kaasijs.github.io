// npm run migrate-box              shows what would move (changes nothing)
// npm run migrate-box -- --apply   moves the Storage Box to the new layout (stop the photo server first)
// npm run migrate-box -- --undo <manifest.json> [--apply]   moves everything back
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadConfig, loadDotEnv } from '../server/config.mjs'
import { migrate, undo } from '../server/migrate.mjs'
import { createStorage } from '../server/storage/index.mjs'

loadDotEnv()
const cfg = loadConfig()
const args = process.argv.slice(2)
const apply = args.includes('--apply')
const manifestFile = args.includes('--undo') ? args[args.indexOf('--undo') + 1] : ''

if (apply && !cfg.writeToBox) {
  console.error('WRITE_TO_BOX is not 1, so nothing can be moved. Set it in .env and run again.')
  process.exit(1)
}
const storage = createStorage(cfg)

if (manifestFile) {
  const result = await undo(storage, JSON.parse(await readFile(manifestFile, 'utf8')), { apply })
  console.log(`${apply ? 'Moved back' : 'Would move back'}: ${result.moves.length} files.${apply ? '' : ' Add --apply to do it.'}`)
} else {
  const report = await migrate(storage, { apply })
  const counts = Object.entries(report.counts).map(([what, n]) => `${what}: ${n}`).join(', ')
  console.log(`${apply ? 'Moved' : 'Would move'} ${report.moves.length} files (${counts}).`)
  if (report.repaired) console.log('The old people file had a missing comma between two people. That was repaired while reading it.')
  for (const person of report.people) {
    console.log(`  person ${person.name} -> /website/people/${person.folder}${person.already ? ' (already there)' : ''}`)
    if (person.droppedDiscord) console.log(`    not a Discord ID, left out: ${person.droppedDiscord}`)
  }
  for (const skipped of report.skipped) console.log(`  skipped ${skipped.from}: ${skipped.reason}`)
  if (apply && report.manifest) {
    const file = path.join(cfg.dataDir, `migration-${report.manifest.stamp}.json`)
    await mkdir(cfg.dataDir, { recursive: true })
    await writeFile(file, JSON.stringify(report.manifest, null, 2))
    console.log(`Done. Every move is written in ${file} (and on the box in /website/history). To go back: npm run migrate-box -- --undo ${file} --apply`)
  } else if (!apply) {
    console.log('Nothing was changed. Add --apply to do it.')
  }
}

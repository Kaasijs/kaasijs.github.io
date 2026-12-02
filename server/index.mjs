// The photo API. Run from the project root with `npm run edit`; settings come from .env (see .env.example).
// It reads photos from the Storage Box, decides who may see them, and (once WRITE_TO_BOX=1) lets admins edit them.
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { createApp } from './app.mjs'
import { loadConfig, loadDotEnv } from './config.mjs'

loadDotEnv()
let cfg
try {
  cfg = loadConfig()
} catch (err) {
  console.error(err.message)
  process.exit(1)
}
// the commonest setup mistake, said plainly once instead of as "storage_unreachable" every few minutes (ssh itself expands a leading ~)
if (cfg.box && !cfg.box.keyPath.startsWith('~') && !existsSync(cfg.box.keyPath)) console.warn('HETZNER_SSH_KEY_PATH: there is no file at that path, so the Storage Box cannot be reached')

const log = (event) => console.log(JSON.stringify({ t: new Date().toISOString(), ...event }))
const app = createApp(cfg, { log })
const server = createServer(app.handle)
server.listen(cfg.port, cfg.host, () => {
  console.log(`photo API for ${cfg.baseUrl} on ${cfg.host}:${cfg.port}; writes to the Storage Box ${cfg.writeToBox ? 'ON' : 'off'}`)
  console.log(`this is only the API, it has no page of its own: the editor is part of the site, at ${cfg.siteOrigins[0]}/admin/gallery (npm run dev serves the site while developing)`)
})

app.init({ rebuild: process.argv.includes('--rebuild') }).catch((err) => log({ op: 'init', error: err?.code ?? 'error' }))
const timer = setInterval(() => app.refresh().catch(() => {}), cfg.syncMinutes * 60_000)
timer.unref()

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    clearInterval(timer)
    server.close()
    await app.close() // ends the exiftool processes
    process.exit(0)
  })
}

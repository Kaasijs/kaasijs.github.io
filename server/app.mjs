// Wires the server together. createApp builds everything but opens no port, so the tests can run it in-process with a
// local-folder storage and a mock Discord.
import { viewerFrom } from './auth/session.mjs'
import { createHttp } from './http.mjs'
import { createImages } from './images.mjs'
import { createEditor } from './photos/edit.mjs'
import { createMetadata } from './photos/metadata.mjs'
import { createStore } from './photos/store.mjs'
import { createSync } from './photos/sync.mjs'
import { createQueue } from './queue.mjs'
import { createRegistry } from './registry.mjs'
import { adminRoutes } from './routes/admin.mjs'
import { authRoutes } from './routes/auth.mjs'
import { publicRoutes } from './routes/public.mjs'
import { createStorage, guardWrites } from './storage/index.mjs'

// deps (all optional, for tests): storage, metadata, log
export function createApp(cfg, deps = {}) {
  const log = deps.log ?? (() => {})
  const storage = guardWrites(deps.storage ?? createStorage(cfg), cfg.writeToBox)
  const metadata = deps.metadata ?? createMetadata()
  const queue = createQueue()
  const registry = createRegistry({ storage, dataDir: cfg.dataDir })
  const store = createStore({ storage, dataDir: cfg.dataDir })
  const images = createImages({ storage, dataDir: cfg.dataDir })
  const sync = createSync({ storage, store, metadata, queue, dataDir: cfg.dataDir, writeToBox: cfg.writeToBox, log })
  const editor = createEditor({ store, registry, storage, metadata, queue, dataDir: cfg.dataDir, writeToBox: cfg.writeToBox, log })
  const http = createHttp(cfg, { viewerFrom: (req) => viewerFrom(req, cfg, registry), log })

  publicRoutes(http, { cfg, store, registry, images, sync })
  authRoutes(http, { cfg })
  adminRoutes(http, { cfg, store, registry, editor, sync, queue })

  return {
    handle: http.handle,
    store,
    registry,
    sync,
    queue,
    editor,
    // Loads what is on disk and on the box, then starts the first sync in the background (rebuild: read every photo again).
    async init({ rebuild = false } = {}) {
      await Promise.all([registry.load(), store.load()])
      sync.run({ full: rebuild }).catch((err) => log({ op: 'sync', error: err?.code ?? 'error' }))
    },
    // The periodic job: pick up hand edits to the registry files on the box, then look for new or changed photos.
    async refresh() {
      await registry.load().catch(() => {}) // a box outage keeps the registry we have
      await sync.run()
    },
    close: () => metadata.end(),
  }
}

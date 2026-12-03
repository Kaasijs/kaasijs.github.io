// Picks the storage the server talks to, and makes sure nothing is written to the box until WRITE_TO_BOX=1.
import path from 'node:path'
import { StorageError } from '../errors.mjs'
import { createBoxStorage } from './box.mjs'
import { createLocalStorage } from './local.mjs'

export const createStorage = (cfg) =>
  cfg.storageDir ? createLocalStorage(cfg.storageDir) : createBoxStorage(cfg.box, { tmpDir: path.join(cfg.dataDir, 'tmp') })

// The app only ever sees this wrapped copy: with writes off, put and writeText refuse, so no code path can reach the box.
export function guardWrites(storage, allowed) {
  if (allowed) return storage
  const refuse = async () => { throw new StorageError('read_only') }
  return { ...storage, put: refuse, writeText: refuse, move: refuse, moveAll: refuse }
}

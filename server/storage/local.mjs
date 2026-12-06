// The same interface as the Storage Box adapter, over a plain folder: for tests and for developing without the box.
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readdir, readFile, rename, stat as fsStat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { StorageError } from '../errors.mjs'
import { isSafe } from '../ids.mjs'
import { remotePath } from './paths.mjs'

const stampOf = (ms) => `${new Date(ms).toISOString().slice(0, 19).replace('T', ' ')} +0000` // same shape as the box's listing
const missing = (err) => err?.code === 'ENOENT'
const assertName = (name) => { if (!isSafe(name)) throw new StorageError('unsafe_name') }

export function createLocalStorage(root) {
  const abs = (file) => path.join(root, ...remotePath(file).split('/'))

  async function stat(dir) {
    let entries
    try {
      entries = await readdir(abs(dir), { withFileTypes: true })
    } catch (err) {
      if (missing(err)) return null
      throw new StorageError('storage_failed')
    }
    const rows = []
    for (const entry of entries) {
      if (!entry.isFile()) continue
      const info = await fsStat(path.join(abs(dir), entry.name))
      rows.push({ name: entry.name, size: info.size, stamp: stampOf(info.mtimeMs) })
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name))
  }

  async function dirs(dir) {
    try {
      return (await readdir(abs(dir), { withFileTypes: true })).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort()
    } catch (err) {
      if (missing(err)) return null
      throw new StorageError('storage_failed')
    }
  }

  async function get(dir, names, toDir, expect = {}) {
    names.forEach(assertName)
    await mkdir(toDir, { recursive: true })
    const ok = []
    const gone = []
    for (const name of names) {
      try {
        await copyFile(path.join(abs(dir), name), path.join(toDir, name))
        const size = (await fsStat(path.join(toDir, name))).size
        if (expect[name] === undefined || expect[name] === size) ok.push(name)
        else gone.push(name)
      } catch (err) {
        if (!missing(err)) throw new StorageError('storage_failed')
        gone.push(name)
      }
    }
    return { ok, missing: gone }
  }

  async function put(items) { // like the box: written under a temp name, then renamed into place
    for (const item of items) {
      const to = abs(item.remote)
      await mkdir(path.dirname(to), { recursive: true })
      await copyFile(item.local, `${to}.part`)
      await rename(`${to}.part`, to)
    }
  }

  async function move(from, to) { // a rename inside the box; the caller picks a name that is not taken
    try {
      await mkdir(path.dirname(abs(to)), { recursive: true })
      await rename(abs(from), abs(to))
    } catch (err) {
      throw new StorageError(missing(err) ? 'not_found' : 'storage_failed')
    }
  }

  async function moveAll(pairs) {
    for (const [from, to] of pairs) await move(from, to)
  }

  async function hashes(dir, names) {
    names.forEach(assertName)
    const found = new Map()
    for (const name of names) {
      try { found.set(name, createHash('sha256').update(await readFile(path.join(abs(dir), name))).digest('hex')) } catch (err) { if (!missing(err)) throw new StorageError('storage_failed') }
    }
    return found
  }

  async function readText(file) {
    try {
      return await readFile(abs(file), 'utf8')
    } catch (err) {
      if (missing(err)) return null
      throw new StorageError('storage_failed')
    }
  }

  async function writeText(file, text, { backupTo, previous } = {}) {
    if (backupTo) {
      const before = previous === undefined ? await readText(file) : previous
      if (before !== null) {
        await mkdir(path.dirname(abs(backupTo)), { recursive: true })
        await writeFile(abs(backupTo), before)
      }
    }
    await mkdir(path.dirname(abs(file)), { recursive: true })
    await writeFile(abs(file), text)
  }

  return { stat, dirs, get, put, move, moveAll, hashes, readText, writeText }
}

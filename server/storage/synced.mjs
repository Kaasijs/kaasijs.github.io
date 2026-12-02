// Reads a small JSON file from the box and keeps a local copy of it. When the box has no such file, or cannot be reached,
// the last local copy is used, so the server still starts during an outage.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

export async function readSynced(storage, remote, local) {
  try {
    const text = await storage.readText(remote)
    if (text !== null) {
      await mkdir(path.dirname(local), { recursive: true })
      await writeFile(local, text)
      return text
    }
  } catch {}
  try { return await readFile(local, 'utf8') } catch { return null }
}

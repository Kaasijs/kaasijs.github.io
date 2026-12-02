// exiftool, kept in one place: reading a file's tags, and writing tags back with a retry and a check on what exiftool says.
import { ExifTool } from 'exiftool-vendored'
import { HttpError } from '../errors.mjs'

export function createMetadata({ tool = new ExifTool({ maxProcs: 2, taskTimeoutMillis: 30_000 }) } = {}) {
  // exiftool only warns about some bad values ("Nothing to write" is harmless), so every other warning counts as a failure
  async function attempt(file, tags) {
    const result = await tool.write(file, tags, { writeArgs: ['-overwrite_original'] })
    if ((result.warnings ?? []).some((warning) => !/nothing to (write|do)/i.test(warning))) throw new HttpError(400, 'exiftool_warning')
  }

  return {
    read: (file) => tool.read(file),
    // The library never retries a write by itself. The writes are set-semantics (the same value again), so once more is safe.
    async write(file, tags) {
      try {
        await attempt(file, tags)
      } catch (err) {
        if (err instanceof HttpError) throw err
        await attempt(file, tags)
      }
    },
    end: () => tool.end(),
  }
}

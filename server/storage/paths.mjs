// Shared by the storage adapters: remote paths and what `ls -l` prints.
import { StorageError } from '../errors.mjs'

// '/website/photos/original/x.jpg' -> 'website/photos/original/x.jpg'. The box logs in at /home, so paths are used relative to it. Every segment
// is plain (letters, digits, . _ -) and never a run of dots, so nothing can climb out of a folder or reach a shell.
const SEGMENT = /^[A-Za-z0-9._-]+$/
export function remotePath(path) {
  const parts = String(path).split('/').filter(Boolean)
  if (!parts.length || parts.some((part) => !SEGMENT.test(part) || /^\.+$/.test(part))) throw new StorageError('unsafe_name')
  return parts.join('/')
}

// -rw-r--r-- 1 user group  605618 2026-12-01 19:48:32.000000000 +0000 20260821_135657.jpg   (ls -l --time-style=full-iso)
// The stamp keeps the zone, so it reads the same however old the file gets. Folders, links and the "total" line are skipped.
const LS_LINE = /^-[-rwxsStT]{9}[.+@]?\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(?:\.\d+)?\s+([+-]\d{4})\s+(.+)$/
export function parseLs(text) {
  const rows = []
  for (const line of String(text).split('\n')) {
    const m = LS_LINE.exec(line.replace(/\r$/, ''))
    if (m) rows.push({ name: m[4], size: Number(m[1]), stamp: `${m[2]} ${m[3]}` })
  }
  return rows
}

// The folders in the same listing: only the names of plain folders, the kind this server could have made.
const DIR_LINE = /^d[-rwxsStT]{9}[.+@]?\s+\d+\s+\S+\s+\S+\s+\d+\s+\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d+)?\s+[+-]\d{4}\s+(.+)$/
export function parseDirs(text) {
  const names = []
  for (const line of String(text).split(String.fromCharCode(10))) {
    const m = DIR_LINE.exec(line.replace(/\r$/, ''))
    if (m && SEGMENT.test(m[1]) && !/^\.+$/.test(m[1])) names.push(m[1])
  }
  return names
}

// The Hetzner Storage Box over the OpenSSH tools that ship with Windows, macOS and Linux (no dependency).
// Key login only: BatchMode never falls back to a password prompt. What the real box does (probed read-only): over ssh it allows
// `ls -l --time-style=full-iso`, `cat` and a `sha256sum` of several files; in an sftp batch a command starting with "-" may fail
// without stopping the rest.
// There is deliberately no delete: this adapter can list, read, copy either way, hash and overwrite a file, nothing more.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { mkdir, rm, stat as fsStat, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { StorageError } from '../errors.mjs'
import { isSafe } from '../ids.mjs'
import { parseDirs, parseLs, remotePath } from './paths.mjs'

const GONE = /No such file or directory|not found/i
// ssh exits 255 when it could not connect or log in, and its own warnings can say "No such file or directory" (about a key it cannot open),
// so only a failure of the remote command itself may mean "that does not exist". Anything else is an outage, never an empty library.
const gone = (res) => res.exitCode !== 255 && GONE.test(res.stderr)
const UNREACHABLE = /Could not resolve|Connection (refused|timed out|reset|closed)|Permission denied|kex_exchange|Host key|Network is unreachable/i

// at most `max` ssh/sftp processes at once, so a burst of requests cannot flood the box with logins
function limiter(max) {
  let active = 0
  const waiting = []
  const next = () => {
    while (active < max && waiting.length) {
      active++
      waiting.shift()()
    }
  }
  return (task) => new Promise((resolve, reject) => {
    waiting.push(() => task().then(resolve, reject).finally(() => { active--; next() }))
    next()
  })
}

const assertName = (name) => { if (!isSafe(name)) throw new StorageError('unsafe_name') }
const local = (file) => { // local paths sit inside double quotes in a batch line, so a quote or a line break must never get in
  const text = String(file).replaceAll('\\', '/')
  if (/["\r\n]/.test(text)) throw new StorageError('unsafe_name')
  return text
}
// Why ssh gave up, as a sentence that cannot leak the host, user or key path (ssh's own text can name all three). It ends up in the log
// and the editor, so a setup mistake is named instead of every failure being "unreachable".
const HINTS = [
  [/UNPROTECTED PRIVATE KEY|bad permissions|too open/i, 'ssh refuses the key file because other accounts can read it'],
  [/Identity file .* not accessible|no such identity|Load key .*(No such file|invalid format)/i, 'ssh cannot open the key file (check HETZNER_SSH_KEY_PATH)'],
  [/Permission denied \(publickey/i, 'the Storage Box did not accept the key (is its public half added to the box?)'],
  [/Could not resolve hostname/i, 'the Storage Box address cannot be found (check HETZNER_HOST)'],
]
const failure = (res) => new StorageError(
  res.exitCode === 255 || UNREACHABLE.test(res.stderr) ? 'storage_unreachable' : 'storage_failed',
  HINTS.find(([pattern]) => pattern.test(res.stderr))?.[1],
)

// Every ssh or sftp call is a new login, which costs about half a second (a second for sftp) however small the job. Where OpenSSH can share one
// connection between its processes (Linux and macOS, not Windows) all calls ride on one that stays open for two minutes: about 0.07 s per ssh call.
const SHARE_FOR = 120 // seconds an unused shared connection stays open
const SOCKET_PATH_MAX = 56 // a unix socket path is limited to about 100 characters, and the file name takes 44 of them
const MUX_ERROR = /mux_client|mux_listener|ControlSocket|ControlPath|control socket/i // what ssh says when sharing does not work here

// box: { host, user, keyPath }; tmpDir: where sftp batch files and uploads in flight are kept; share: share one connection (when the system can)
export function createBoxStorage(box, { exec = promisify(execFile), tmpDir, share = process.platform !== 'win32' }) {
  const target = `${box.user}@${box.host}`
  const options = ['-i', box.keyPath, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=3']
  const socketDir = share ? [tmpDir, path.join(os.tmpdir(), 'kaasijs-ssh')].find((dir) => dir && dir.length <= SOCKET_PATH_MAX) : undefined
  let sharing = false
  if (socketDir) {
    try { mkdirSync(socketDir, { recursive: true, mode: 0o700 }); sharing = true } catch { /* no place for the socket: one connection per call, as before */ }
  }
  const sharedOptions = sharing ? ['-o', 'ControlMaster=auto', '-o', `ControlPath=${socketDir}/cm-%C`, '-o', `ControlPersist=${SHARE_FOR}`] : []
  const optionsNow = () => (sharing ? [...options, ...sharedOptions] : options)
  const sshArgs = () => ['-p', '23', ...optionsNow()] // Storage Boxes take ssh on port 23
  const sftpArgs = () => ['-P', '23', ...optionsNow()]
  const limit = limiter(3)

  const attempt = (file, makeArgs) => limit(async () => {
    try {
      const { stdout, stderr } = await exec(file, makeArgs(), { maxBuffer: 64 * 1024 * 1024, timeout: 10 * 60_000, killSignal: 'SIGKILL', windowsHide: true })
      return { stdout, stderr, exitCode: 0 }
    } catch (err) {
      if (err?.killed) throw new StorageError('storage_timeout')
      if (typeof err?.code === 'number') return { stdout: err.stdout ?? '', stderr: err.stderr ?? '', exitCode: err.code }
      throw new StorageError('storage_unreachable') // ssh itself could not be started
    }
  })

  // Never throws for a non-zero exit: the callers read the exit code and stderr. Errors carry only a code, never the command line.
  async function call(file, makeArgs) {
    const res = await attempt(file, makeArgs)
    if (sharing && res.exitCode !== 0 && MUX_ERROR.test(res.stderr)) { // this system cannot share a connection after all: carry on with one each
      sharing = false
      return attempt(file, makeArgs)
    }
    return res
  }
  const ssh = (command) => call('ssh', () => [...sshArgs(), target, command])

  // One sftp session for many files. The batch file has a random name: a pid + time name can collide under concurrency.
  async function batch(lines) {
    await mkdir(tmpDir, { recursive: true })
    const file = path.join(tmpDir, `${randomUUID()}.sftp`)
    await writeFile(file, `${lines.join('\n')}\n`)
    try {
      const res = await call('sftp', () => [...sftpArgs(), '-b', file, target])
      if (res.exitCode !== 0) throw failure(res)
    } finally {
      await rm(file, { force: true })
    }
  }

  // -> [{ name, size, stamp }] for the files in a folder, or null when the folder does not exist
  async function stat(dir) {
    const res = await ssh(`ls -l --time-style=full-iso ${remotePath(dir)}`)
    if (res.exitCode === 0) return parseLs(res.stdout)
    if (gone(res)) return null
    throw failure(res)
  }

  // -> the names of the folders inside a folder, or null when it does not exist
  async function dirs(dir) {
    const res = await ssh(`ls -l --time-style=full-iso ${remotePath(dir)}`)
    if (res.exitCode === 0) return parseDirs(res.stdout)
    if (gone(res)) return null
    throw failure(res)
  }

  // Copies the named files into a local folder -> { ok, missing }. A missing file does not stop the others ("-get");
  // expect = { name: size } also counts a copy of the wrong size as missing.
  async function get(dir, names, toDir, expect = {}) {
    const from = remotePath(dir)
    names.forEach(assertName)
    await mkdir(toDir, { recursive: true })
    if (names.length) await batch(names.map((name) => `-get "${from}/${name}" "${local(path.join(toDir, name))}"`))
    const ok = []
    const missing = []
    for (const name of names) {
      const size = await fsStat(path.join(toDir, name)).then((s) => s.size, () => -1)
      if (size >= 0 && (expect[name] === undefined || expect[name] === size)) ok.push(name)
      else missing.push(name)
    }
    return { ok, missing }
  }

  const madeFolders = new Set()

  // items: [{ local, remote }]. Missing folders are created; an existing file with the same name is replaced.
  // Each file is uploaded as "<name>.part" and then renamed over the real name, so a connection that drops half way can never leave
  // a half-written file in its place (checked on the real box: put overwrites exactly and rename replaces an existing file).
  // A failing file stops the batch, so the caller verifies what arrived (hashes) before it trusts the upload.
  async function put(items) {
    if (!items.length) return
    const jobs = items.map((item) => ({ from: local(item.local), to: remotePath(item.remote) }))
    const folders = new Set(jobs.flatMap((job) => {
      const parts = path.posix.dirname(job.to).split('/')
      return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
    }))
    folders.delete('.')
    const transfers = jobs.flatMap((job) => [`put "${job.from}" "${job.to}.part"`, `rename "${job.to}.part" "${job.to}"`])
    const send = (making) => batch([...making.map((folder) => `-mkdir "${folder}"`), ...transfers])
    // a folder this adapter has already made (or found) is not asked for again: each -mkdir is a round trip to the box
    const making = [...folders].filter((folder) => !madeFolders.has(folder))
    try {
      await send(making)
    } catch (err) {
      if (making.length === folders.size || err.code !== 'storage_failed') throw err // nothing was skipped, or the box is not answering: a real failure
      madeFolders.clear() // a folder we counted on is gone: once more, making all of them
      await send([...folders])
    }
    for (const folder of folders) madeFolders.add(folder)
  }

  // Moves a file inside the box (an sftp rename; the target folder is created). The caller picks a name that is not taken.
  async function move(from, to) {
    const source = remotePath(from)
    const target = remotePath(to)
    await batch([`-mkdir "${path.posix.dirname(target)}"`, `rename "${source}" "${target}"`])
  }

  // Many moves in one sftp session: pairs of [from, to]. Target folders are created; the caller picks names that are not taken.
  async function moveAll(pairs) {
    if (!pairs.length) return
    const jobs = pairs.map(([from, to]) => ({ from: remotePath(from), to: remotePath(to) }))
    const folders = new Set(jobs.flatMap((job) => {
      const parts = path.posix.dirname(job.to).split('/')
      return parts.map((_, i) => parts.slice(0, i + 1).join('/'))
    }))
    await batch([...[...folders].map((folder) => `-mkdir "${folder}"`), ...jobs.map((job) => `rename "${job.from}" "${job.to}"`)])
  }

  // sha256 of files on the box -> Map(name -> hash); files that do not exist are left out
  async function hashes(dir, names) {
    const from = remotePath(dir)
    names.forEach(assertName)
    const found = new Map()
    for (let i = 0; i < names.length; i += 20) {
      const res = await ssh(`sha256sum ${names.slice(i, i + 20).map((name) => `${from}/${name}`).join(' ')}`)
      if (res.exitCode === 255 || (res.exitCode !== 0 && !res.stdout && !gone(res))) throw failure(res)
      for (const m of res.stdout.matchAll(/^([0-9a-f]{64}) [ *](.+)$/gm)) found.set(path.posix.basename(m[2]), m[1])
    }
    return found
  }

  // the text of a small file, or null when it does not exist
  async function readText(file) {
    const res = await ssh(`cat ${remotePath(file)}`)
    if (res.exitCode === 0) return res.stdout
    if (gone(res)) return null
    throw failure(res)
  }

  // Replaces a small file. With backupTo, the old content is copied there first, in the same sftp session.
  // previous: the text the caller has just read (null: it is known not to exist). Without it the old text is read from the box first.
  async function writeText(file, text, { backupTo, previous } = {}) {
    await mkdir(tmpDir, { recursive: true })
    const fresh = path.join(tmpDir, `${randomUUID()}.new`)
    const old = path.join(tmpDir, `${randomUUID()}.old`)
    try {
      const items = []
      if (backupTo) {
        const before = previous === undefined ? await readText(file) : previous
        if (before !== null) {
          await writeFile(old, before)
          items.push({ local: old, remote: backupTo })
        }
      }
      await writeFile(fresh, text)
      items.push({ local: fresh, remote: file })
      await put(items)
    } finally {
      await rm(fresh, { force: true })
      await rm(old, { force: true })
    }
  }

  return { stat, dirs, get, put, move, moveAll, hashes, readText, writeText }
}

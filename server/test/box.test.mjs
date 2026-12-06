import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import test from 'node:test'
import { StorageError } from '../errors.mjs'
import { createBoxStorage } from '../storage/box.mjs'
import { guardWrites } from '../storage/index.mjs'
import { parseDirs, parseLs, remotePath } from '../storage/paths.mjs'
import { cleanup, tmpdir } from './helpers.mjs'

// what `ls -l --time-style=full-iso` printed on the real box
const REAL_LS = `total 7547
-rw-r--r-- 1 u1 u1  605618 2026-12-01 19:48:32.000000000 +0000 20260821_135657.jpg
-rw-r--r-- 1 u1 u1   80394 2026-12-01 20:45:53.000000000 +0000 30-11-2026_KaasijsAtEF3_0000.jpg
drwxr-xr-x 2 u1 u1    4096 2026-12-01 20:45:53.000000000 +0000 sub
lrwxrwxrwx 1 u1 u1       3 2026-12-01 20:45:53.000000000 +0000 link
-rw-r--r-- 1 u1 u1     120 2026-12-01 20:45:53.000000000 +0000 a name with spaces.jpg
`
const BOX = { host: 'secret-host.example', user: 'u123', keyPath: '/keys/private-key' }

// A pretend ssh/sftp: remote is a Map(path -> Buffer). It records every call, and runs sftp batches against the map.
function fakeBox(remote = new Map(), { dropOn } = {}) { // dropOn: a remote path whose upload "loses the connection" half way
  const calls = []
  const exec = async (file, args) => {
    const call = { file, args }
    calls.push(call)
    if (file === 'ssh') {
      const command = args.at(-1)
      call.command = command
      if (command.startsWith('ls -l')) return remote.size ? { stdout: REAL_LS, stderr: '' } : Promise.reject(Object.assign(new Error('x'), { code: 2, stdout: '', stderr: "ls: cannot access 'x': No such file or directory" }))
      if (command.startsWith('cat ')) {
        const text = remote.get(command.slice(4))
        return text ? { stdout: text.toString(), stderr: '' } : Promise.reject(Object.assign(new Error('x'), { code: 1, stdout: '', stderr: 'cat: x: No such file or directory' }))
      }
      if (command.startsWith('sha256sum ')) {
        const lines = command.slice(10).split(' ').filter((p) => remote.has(p)).map((p) => `${'ab'.repeat(32)}  ${p}`)
        return { stdout: `${lines.join('\n')}\n`, stderr: '' }
      }
    }
    if (file === 'sftp') {
      call.batch = (await readFile(args[args.indexOf('-b') + 1], 'utf8')).trim().split('\n')
      for (const line of call.batch) {
        const get = /^-?get "([^"]+)" "([^"]+)"$/.exec(line)
        if (get && remote.has(get[1])) await writeFile(get[2], remote.get(get[1]))
        const put = /^put "([^"]+)" "([^"]+)"$/.exec(line)
        if (put && dropOn && put[2].startsWith(dropOn)) { // half the bytes arrive, then the connection drops: sftp exits non-zero
          remote.set(put[2], (await readFile(put[1])).subarray(0, 2))
          throw Object.assign(new Error('x'), { code: 255, stdout: '', stderr: 'Connection closed' })
        }
        if (put) remote.set(put[2], await readFile(put[1]))
        const rename = /^rename "([^"]+)" "([^"]+)"$/.exec(line)
        if (rename) {
          remote.set(rename[2], remote.get(rename[1])) // over an existing file, like the real box
          remote.delete(rename[1])
        }
      }
      return { stdout: '', stderr: '' }
    }
    throw new Error(`unexpected ${file}`)
  }
  return { exec, calls, remote }
}

test('box: remote paths cannot climb out or reach a shell', () => {
  assert.equal(remotePath('/photos/originals'), 'photos/originals')
  assert.equal(remotePath('photos//meta/.probe'), 'photos/meta/.probe')
  for (const bad of ['', '/', '..', '/photos/../etc', 'a b', 'a;rm', '$(x)', '`x`', 'a|b', 'a"b', "a'b", 'a\nb', '...', '/photos/./x']) assert.throws(() => remotePath(bad), StorageError, JSON.stringify(bad))
})

test('box: ls -l output is parsed (files only, name with spaces kept)', () => {
  assert.deepEqual(parseLs(REAL_LS), [
    { name: '20260821_135657.jpg', size: 605618, stamp: '2026-12-01 19:48:32 +0000' },
    { name: '30-11-2026_KaasijsAtEF3_0000.jpg', size: 80394, stamp: '2026-12-01 20:45:53 +0000' },
    { name: 'a name with spaces.jpg', size: 120, stamp: '2026-12-01 20:45:53 +0000' },
  ])
  assert.deepEqual(parseLs(''), [])
  assert.deepEqual(parseLs('garbage\nmore garbage'), [])
})

test('box: the adapter can list, read, copy, hash and overwrite, and has no way to delete', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const storage = createBoxStorage(BOX, { exec: fakeBox().exec, tmpDir: tmp })
  assert.deepEqual(Object.keys(storage).sort(), ['dirs', 'get', 'hashes', 'move', 'moveAll', 'put', 'readText', 'stat', 'writeText'])
})

test('box: stat asks for stable time stamps, and a missing folder is null rather than an error', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const full = fakeBox(new Map([['x', Buffer.from('')]]))
  const rows = await createBoxStorage(BOX, { exec: full.exec, tmpDir: tmp }).stat('/photos/originals')
  assert.equal(rows.length, 3)
  assert.equal(full.calls[0].command, 'ls -l --time-style=full-iso photos/originals')
  assert.deepEqual(full.calls[0].args.slice(0, 3), ['-p', '23', '-i'], 'ssh port 23, key login')
  assert.ok(full.calls[0].args.includes('BatchMode=yes'), 'never asks for a password')
  assert.equal(await createBoxStorage(BOX, { exec: fakeBox().exec, tmpDir: tmp }).stat('/photos/meta'), null)
})

test('box: an outage is an error, never an empty library, and the error does not leak the host, user or key', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  for (const [failure, code] of [
    [{ code: 255, stdout: '', stderr: 'ssh: Could not resolve hostname secret-host.example' }, 'storage_unreachable'],
    [{ code: 1, stdout: '', stderr: 'something else with u123 and /keys/private-key' }, 'storage_failed'],
    [{ killed: true }, 'storage_timeout'],
    [{ code: 'ENOENT' }, 'storage_unreachable'],
  ]) {
    const storage = createBoxStorage(BOX, { exec: async () => { throw Object.assign(new Error('boom u123'), failure) }, tmpDir: tmp })
    await assert.rejects(storage.stat('/photos/originals'), (err) => {
      assert.equal(err.code, code)
      assert.ok(err instanceof StorageError)
      assert.doesNotMatch(`${err.message} ${JSON.stringify(err)} ${err.stack}`.replace(/at .*\(.*\)/g, ''), /secret-host|u123|private-key/)
      return true
    })
  }
})

test('box: a login that fails is an outage even when ssh complains "No such file" about its key, so nothing reads as an empty library', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  // what Windows ssh printed when the key path in .env was written the Git-Bash way (/c/Users/...)
  const stderr = 'Warning: Identity file /c/keys/k not accessible: No such file or directory.\nu123@secret-host.example: Permission denied (publickey,password).'
  const storage = createBoxStorage(BOX, { exec: async () => { throw Object.assign(new Error('x'), { code: 255, stdout: '', stderr }) }, tmpDir: tmp })
  for (const [what, run] of [
    ['stat', () => storage.stat('/photos/originals')],
    ['readText', () => storage.readText('/photos/meta/index.json')],
    ['hashes', () => storage.hashes('/photos/originals', ['a.jpg'])],
  ]) {
    await assert.rejects(run(), (err) => err.code === 'storage_unreachable', what)
  }
})

test('box: an outage says why in a fixed sentence, never in ssh\'s own words (those can name the host, user and key)', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  for (const [stderr, hint] of [
    ['Permissions for \'/k/private-key\' are too open.\nLoad key "/k/private-key": bad permissions\nu123@secret-host.example: Permission denied (publickey,password).', /other accounts can read it/],
    ['Warning: Identity file /k/private-key not accessible: No such file or directory.\nu123@secret-host.example: Permission denied (publickey).', /cannot open the key file/],
    ['u123@secret-host.example: Permission denied (publickey,password).', /did not accept the key/],
    ['ssh: Could not resolve hostname secret-host.example: No such host is known.', /address cannot be found/],
    ['Connection timed out during banner exchange', undefined],
  ]) {
    const storage = createBoxStorage(BOX, { exec: async () => { throw Object.assign(new Error('x'), { code: 255, stdout: '', stderr }) }, tmpDir: tmp })
    await assert.rejects(storage.stat('/photos/originals'), (err) => {
      assert.equal(err.code, 'storage_unreachable')
      if (hint) assert.match(err.hint, hint)
      else assert.equal(err.hint, undefined)
      assert.doesNotMatch(`${err.message} ${err.hint ?? ''}`, /secret-host|u123|private-key/)
      return true
    })
  }
})

test('box: get fetches many files in one sftp session and reports what is missing or the wrong size', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox(new Map([['photos/web/a-480.webp', Buffer.from('aaa')], ['photos/web/b-480.webp', Buffer.from('bbbb')]]))
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  const to = path.join(tmp, 'out')
  const result = await storage.get('/photos/web', ['a-480.webp', 'b-480.webp', 'gone-480.webp'], to, { 'b-480.webp': 999 })
  assert.deepEqual(result, { ok: ['a-480.webp'], missing: ['b-480.webp', 'gone-480.webp'] })
  const sftp = fake.calls.filter((c) => c.file === 'sftp')
  assert.equal(sftp.length, 1, 'one session for all three files')
  assert.deepEqual(sftp[0].batch.map((line) => line.split(' ')[0]), ['-get', '-get', '-get'], 'a missing file must not stop the others')
  assert.ok(sftp[0].args.includes('-P') && sftp[0].args.includes('23'))
  assert.match(sftp[0].batch[0], /^-get "photos\/web\/a-480\.webp" ".*[\\/]out[\\/]a-480\.webp"$|^-get "photos\/web\/a-480\.webp" ".*out\/a-480\.webp"$/)
})

test('box: put creates the folders it needs and uploads in one session', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox()
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  const one = path.join(tmp, 'one.webp')
  const two = path.join(tmp, 'two.json')
  await writeFile(one, 'one')
  await writeFile(two, 'two')
  await storage.put([{ local: one, remote: '/photos/web/one.webp' }, { local: two, remote: '/photos/meta/history/two.json' }])
  const batch = fake.calls.find((c) => c.file === 'sftp').batch
  assert.deepEqual(batch.filter((l) => l.startsWith('-mkdir')), ['-mkdir "photos"', '-mkdir "photos/web"', '-mkdir "photos/meta"', '-mkdir "photos/meta/history"'])
  assert.equal(batch.filter((l) => l.startsWith('put ')).length, 2)
  assert.equal(fake.remote.get('photos/web/one.webp').toString(), 'one')
  assert.equal(fake.calls.filter((c) => c.file === 'sftp').length, 1)
})

test('box: a file is sent under a temp name and renamed into place, so a dropped connection leaves the old file whole', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const original = 'the original photo, whole and intact'
  const fake = fakeBox(new Map([['photos/originals/a.jpg', Buffer.from(original)]]), { dropOn: 'photos/originals/a.jpg.part' })
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  const edited = path.join(tmp, 'a.jpg')
  await writeFile(edited, 'the edited photo, which never fully arrives')
  await assert.rejects(storage.put([{ local: edited, remote: '/photos/originals/a.jpg' }]), (err) => err.code === 'storage_unreachable')
  assert.equal(fake.remote.get('photos/originals/a.jpg').toString(), original, 'still the whole original')
  assert.equal(fake.remote.has('photos/originals/a.jpg.part'), true, 'only the temp file is half written')
  const batch = fake.calls.find((c) => c.file === 'sftp').batch
  assert.deepEqual(batch.slice(-2).map((line) => line.replace(/^put "[^"]*"/, 'put "<local>"')), ['put "<local>" "photos/originals/a.jpg.part"', 'rename "photos/originals/a.jpg.part" "photos/originals/a.jpg"'])
})

test('box: names and paths that could break out of a batch line are refused before anything runs', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox()
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  await assert.rejects(storage.get('/photos/web', ['a" ; rm x.webp'], tmp), (err) => err.code === 'unsafe_name')
  await assert.rejects(storage.get('/photos/web', ['a b.webp'], tmp), (err) => err.code === 'unsafe_name')
  await assert.rejects(storage.get('/photos/../web', ['a.webp'], tmp), (err) => err.code === 'unsafe_name')
  await assert.rejects(storage.hashes('/photos/originals', ['$(id).jpg']), (err) => err.code === 'unsafe_name')
  await assert.rejects(storage.put([{ local: path.join(tmp, 'x"y'), remote: '/photos/x' }]), (err) => err.code === 'unsafe_name')
  await assert.rejects(storage.put([{ local: path.join(tmp, 'ok'), remote: '/photos/a b' }]), (err) => err.code === 'unsafe_name')
  await assert.rejects(storage.readText('/photos/meta/x;y'), (err) => err.code === 'unsafe_name')
  assert.equal(fake.calls.length, 0, 'nothing reached ssh or sftp')
})

test('box: hashes come back by name, in chunks of 20, and missing files are simply left out', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const remote = new Map()
  const names = Array.from({ length: 45 }, (_, i) => `p${i}.jpg`)
  for (const name of names.filter((_, i) => i !== 7)) remote.set(`photos/originals/${name}`, Buffer.from('x'))
  const fake = fakeBox(remote)
  const found = await createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp }).hashes('/photos/originals', names)
  assert.equal(found.size, 44)
  assert.equal(found.has('p7.jpg'), false)
  assert.equal(found.get('p0.jpg'), 'ab'.repeat(32))
  assert.equal(fake.calls.filter((c) => c.command?.startsWith('sha256sum')).length, 3)
})

test('box: readText gives the text, or null when there is no such file', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const storage = createBoxStorage(BOX, { exec: fakeBox(new Map([['photos/meta/people.json', Buffer.from('[1]')]])).exec, tmpDir: tmp })
  assert.equal(await storage.readText('/photos/meta/people.json'), '[1]')
  assert.equal(await storage.readText('/photos/meta/access.json'), null)
})

test('box: writeText keeps the old content next to the new one, in the same session', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox(new Map([['photos/meta/people.json', Buffer.from('old')]]))
  await createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp }).writeText('/photos/meta/people.json', 'new', { backupTo: '/photos/meta/history/people.json.t1' })
  assert.equal(fake.remote.get('photos/meta/people.json').toString(), 'new')
  assert.equal(fake.remote.get('photos/meta/history/people.json.t1').toString(), 'old')
  assert.equal(fake.calls.filter((c) => c.file === 'sftp').length, 1)
})

test('box: at most three ssh/sftp processes run at once', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  let active = 0
  let peak = 0
  const exec = async () => {
    peak = Math.max(peak, ++active)
    await new Promise((resolve) => setTimeout(resolve, 15))
    active--
    return { stdout: REAL_LS, stderr: '' }
  }
  const storage = createBoxStorage(BOX, { exec, tmpDir: tmp })
  await Promise.all(Array.from({ length: 12 }, () => storage.stat('/photos/originals')))
  assert.equal(peak, 3)
})

test('box: with WRITE_TO_BOX off nothing can be written, but reading still works', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox(new Map([['photos/meta/people.json', Buffer.from('[]')]]))
  const guarded = guardWrites(createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp }), false)
  await assert.rejects(guarded.put([{ local: 'x', remote: '/photos/x' }]), (err) => err.code === 'read_only' && err.status === 503)
  await assert.rejects(guarded.writeText('/photos/meta/x.json', '{}'), (err) => err.code === 'read_only')
  assert.equal(await guarded.readText('/photos/meta/people.json'), '[]')
  assert.equal(fake.calls.filter((c) => c.file === 'sftp').length, 0)
  const open = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  assert.equal(guardWrites(open, true), open)
})

test('box: folders come from the same listing, and many moves go through one sftp session', async (t) => {
  assert.deepEqual(parseDirs(REAL_LS), ['sub'], 'plain folders only: no files, links or "total"')
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox(new Map([['website/a.jpg', Buffer.from('a')], ['website/b.jpg', Buffer.from('b')]]))
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  assert.deepEqual(await storage.dirs('/website'), ['sub'])
  await storage.moveAll([['/website/a.jpg', '/website/photos/original/a.jpg'], ['/website/b.jpg', '/website/photos/original/b.jpg']])
  assert.equal(fake.calls.filter((c) => c.file === 'sftp').length, 1)
  assert.deepEqual([...fake.remote.keys()].sort(), ['website/photos/original/a.jpg', 'website/photos/original/b.jpg'])
  const batch = fake.calls.find((c) => c.file === 'sftp').batch
  assert.deepEqual(batch.filter((l) => l.startsWith('-mkdir')), ['-mkdir "website"', '-mkdir "website/photos"', '-mkdir "website/photos/original"'])
})

test('box: writeText given the text it replaces does not ask the box for it again', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const fake = fakeBox(new Map([['people/a/person.json', Buffer.from('old')]]))
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  await storage.writeText('/people/a/person.json', 'new', { backupTo: '/history/a.1.json', previous: 'old' })
  assert.equal(fake.calls.filter((c) => c.file === 'ssh').length, 0, 'no ssh round trip for the old copy')
  assert.equal(fake.remote.get('history/a.1.json').toString(), 'old', 'but the old copy is kept')
  assert.equal(fake.remote.get('people/a/person.json').toString(), 'new')

  await storage.writeText('/people/b/person.json', 'brand new', { backupTo: '/history/b.1.json', previous: null }) // known not to exist
  assert.equal(fake.calls.filter((c) => c.file === 'ssh').length, 0)
  assert.equal(fake.remote.has('history/b.1.json'), false, 'nothing to keep')

  await storage.writeText('/people/a/person.json', 'newer', { backupTo: '/history/a.2.json' }) // not told: it reads it
  assert.equal(fake.calls.filter((c) => c.file === 'ssh').length, 1)
  assert.equal(fake.remote.get('history/a.2.json').toString(), 'new')
})

test('box: a folder already made is not made again, and a vanished one is made again', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const remote = new Map()
  const fake = fakeBox(remote)
  const storage = createBoxStorage(BOX, { exec: fake.exec, tmpDir: tmp })
  const file = path.join(tmp, 'f')
  await writeFile(file, 'x')
  const mkdirs = () => fake.calls.filter((c) => c.file === 'sftp').map((c) => c.batch.filter((l) => l.startsWith('-mkdir')).length)

  await storage.put([{ local: file, remote: '/photos/web/one.webp' }])
  await storage.put([{ local: file, remote: '/photos/web/two.webp' }])
  await storage.put([{ local: file, remote: '/photos/meta/three.json' }])
  assert.deepEqual(mkdirs(), [2, 0, 1], 'the first upload makes photos and photos/web, the second nothing, the third only photos/meta')

  // the folder disappears from the box: the upload fails once, then is sent again with every -mkdir
  const flaky = async (execFile, args) => {
    const batch = (await readFile(args[args.indexOf('-b') + 1], 'utf8')).trim().split('\n')
    if (execFile === 'sftp' && !batch.some((l) => l.startsWith('-mkdir'))) throw Object.assign(new Error('x'), { code: 1, stdout: '', stderr: 'Couldn\'t create file: No such file or directory' })
    return fake.exec(execFile, args)
  }
  const second = createBoxStorage(BOX, { exec: flaky, tmpDir: tmp })
  await second.put([{ local: file, remote: '/photos/web/a.webp' }]) // makes its folders
  await second.put([{ local: file, remote: '/photos/web/b.webp' }]) // skips them, the box says no such folder, tries again with them
  assert.equal(remote.get('photos/web/b.webp').toString(), 'x')
})

test('box: a dropped connection is not retried as a missing folder', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  let sftpRuns = 0
  const fake = fakeBox()
  const exec = async (file, args) => {
    if (file === 'sftp') {
      sftpRuns++
      if (sftpRuns > 1) throw Object.assign(new Error('x'), { code: 255, stdout: '', stderr: 'Connection closed' })
    }
    return fake.exec(file, args)
  }
  const storage = createBoxStorage(BOX, { exec, tmpDir: tmp })
  const file = path.join(tmp, 'f')
  await writeFile(file, 'x')
  await storage.put([{ local: file, remote: '/photos/web/a.webp' }])
  await assert.rejects(storage.put([{ local: file, remote: '/photos/web/b.webp' }]), (err) => err.code === 'storage_unreachable')
  assert.equal(sftpRuns, 2, 'one failed attempt, no second try')
})

test('box: where connections can be shared, every call rides on one; where they cannot, calls go back to one each', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))

  const shared = fakeBox(new Map([['x', Buffer.from('')]]))
  await createBoxStorage(BOX, { exec: shared.exec, tmpDir: tmp, share: true }).stat('/photos/originals')
  const options = shared.calls[0].args
  assert.ok(options.includes('ControlMaster=auto') && options.includes('ControlPersist=120'))
  assert.ok(options.some((o) => /^ControlPath=.*cm-%C$/.test(o)), 'a socket per box')
  assert.deepEqual(options.slice(0, 3), ['-p', '23', '-i'])
  assert.equal(options.at(-1), 'ls -l --time-style=full-iso photos/originals', 'the command is still last')

  const alone = fakeBox(new Map([['x', Buffer.from('')]]))
  await createBoxStorage(BOX, { exec: alone.exec, tmpDir: tmp, share: false }).stat('/photos/originals')
  assert.ok(!alone.calls[0].args.some((o) => /Control/.test(o)))

  // a system whose ssh cannot share (Windows says this): the call that found out is repeated without sharing, and so is every later one
  const calls = []
  const exec = async (file, args) => {
    calls.push(args)
    if (args.includes('ControlMaster=auto')) throw Object.assign(new Error('x'), { code: 255, stdout: '', stderr: 'mux_client_request_session: read from master failed: Connection reset by peer' })
    return { stdout: REAL_LS, stderr: '' }
  }
  const storage = createBoxStorage(BOX, { exec, tmpDir: tmp, share: true })
  assert.equal((await storage.stat('/photos/originals')).length, 3)
  await storage.stat('/photos/originals')
  assert.deepEqual(calls.map((args) => args.includes('ControlMaster=auto')), [true, false, false])
})

test('box: a socket folder whose path is too long is left out rather than breaking every call', async (t) => {
  const tmp = await tmpdir()
  t.after(() => cleanup(tmp))
  const long = path.join(tmp, 'x'.repeat(80))
  await mkdir(long, { recursive: true })
  const fake = fakeBox(new Map([['x', Buffer.from('')]]))
  await createBoxStorage(BOX, { exec: fake.exec, tmpDir: long, share: true }).stat('/photos/originals')
  const sockets = fake.calls[0].args.filter((o) => o.startsWith('ControlPath='))
  assert.ok(sockets.every((o) => o.length < 150), 'a short path in the system temp folder, or no sharing at all')
  assert.ok(!sockets.some((o) => o.includes('x'.repeat(80))))
})

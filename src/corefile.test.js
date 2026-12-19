import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { PINNED, download, ensureCore, moveIntoPlace } from './corefile.js'

const content = Buffer.from('fake pare core')
const pinned = { version: '9.9.9', url: 'https://example.invalid/pare.exe', sha256: createHash('sha256').update(content).digest('hex') }
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pare-dsh-'))

test('package.json pins one core release by version, URL and SHA-256', () => {
  assert.match(PINNED.version, /^\d+\.\d+\.\d+$/)
  assert.ok(PINNED.url.startsWith(`https://github.com/DRAG0NM/Pare/releases/download/v${PINNED.version}/`))
  assert.match(PINNED.sha256, /^[0-9a-f]{64}$/)
})

test('downloads once, keeps the file only when the hash matches', () => {
  const dir = tempDir()
  let downloads = 0
  const fetch = (url, dest) => {
    downloads++
    assert.equal(url, pinned.url)
    fs.writeFileSync(dest, content)
  }
  const file = ensureCore({ pinned, dir, fetch })
  assert.equal(path.basename(file), 'pare-9.9.9.exe')
  assert.equal(ensureCore({ pinned, dir, fetch }), file)
  assert.equal(downloads, 1)
})

test('a download with the wrong hash is discarded', () => {
  const dir = tempDir()
  assert.throws(() => ensureCore({ pinned, dir, fetch: (_u, dest) => fs.writeFileSync(dest, 'tampered') }), /refusing to run it/)
  assert.deepEqual(fs.readdirSync(dir), [])
})

test('a core file changed after download is refused, not replaced', () => {
  const dir = tempDir()
  const file = ensureCore({ pinned, dir, fetch: (_u, dest) => fs.writeFileSync(dest, content) })
  fs.writeFileSync(file, 'changed')
  assert.throws(() => ensureCore({ pinned, dir, fetch: () => assert.fail('must not download again') }), /was modified/)
  assert.equal(fs.readFileSync(file, 'utf8'), 'changed')
})

test('the pinned core lives per user, outside the plugin folder', async () => {
  const { CORE_DIR } = await import('./corefile.js')
  assert.ok(CORE_DIR.endsWith(path.join('Pare', 'core')))
  assert.ok(!CORE_DIR.includes('Pare-DSH'))
})

test('a refused rename falls back to copy-and-delete', async () => {
  const { moveIntoPlace } = await import('./corefile.js')
  const dir = tempDir()
  const src = path.join(dir, 'a.download')
  const dest = path.join(dir, 'a.exe')
  fs.writeFileSync(src, content)
  const exdev = { ...fs, renameSync: () => { throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }) } }
  moveIntoPlace(src, dest, exdev)
  assert.equal(fs.readFileSync(dest, 'utf8'), 'fake pare core')
  assert.equal(fs.existsSync(src), false)

  let tries = 0
  fs.writeFileSync(src, content)
  fs.rmSync(dest)
  const busy = { ...fs, renameSync: (a, b) => (++tries < 3 ? (() => { throw Object.assign(new Error('busy'), { code: 'EBUSY' }) })() : fs.renameSync(a, b)) }
  moveIntoPlace(src, dest, busy)
  assert.equal(tries, 3)
  assert.ok(fs.existsSync(dest))
})

test('a download uses a unique temporary name and leaves only the core file', () => {
  const dir = tempDir()
  const seen = []
  const fetch = (_url, dest) => {
    seen.push(dest)
    fs.writeFileSync(dest, content)
  }
  const file = ensureCore({ pinned, dir, fetch })
  assert.equal(seen.length, 1)
  assert.match(path.basename(seen[0]), /^pare-9\.9\.9\.exe\.\d+\.[0-9a-f-]{36}\.download$/)
  assert.notEqual(seen[0], file)
  assert.deepEqual(fs.readdirSync(dir), [path.basename(file)])
})

test('a failed download removes its temporary file and the next attempt uses a new name', () => {
  const dir = tempDir()
  const seen = []
  const fetch = (_url, dest) => {
    seen.push(dest)
    fs.writeFileSync(dest, 'tampered')
  }
  assert.throws(() => ensureCore({ pinned, dir, fetch }), /refusing to run it/)
  assert.throws(() => ensureCore({ pinned, dir, fetch }), /refusing to run it/)
  assert.equal(seen.length, 2)
  assert.notEqual(seen[0], seen[1])
  assert.deepEqual(fs.readdirSync(dir), [], 'no partial file is left behind')
})

test('the PowerShell fallback runs the absolute system path', () => {
  const calls = []
  const run = (file, args) => {
    calls.push([file, args])
    if (calls.length === 1) throw Object.assign(new Error('curl failed'), { stderr: 'curl: (7) could not connect' })
  }
  download(pinned.url, path.join(os.tmpdir(), 'pare-dsh-ps.download'), run)
  const root = process.env.SystemRoot ?? 'C:\\Windows'
  assert.equal(calls[0][0], path.join(root, 'System32', 'curl.exe'))
  assert.equal(calls[1][0], path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'))
  assert.match(calls[1][1].join(' '), /Invoke-WebRequest/)
})

test('a verified destination is reused without renaming or copying over it', (t) => {
  const dir = tempDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const src = path.join(dir, 'a.download')
  const dest = path.join(dir, 'a.exe')
  fs.writeFileSync(src, content)
  fs.writeFileSync(dest, content)
  const io = { ...fs, renameSync: () => assert.fail('must reuse the destination'), copyFileSync: () => assert.fail('must not overwrite') }
  moveIntoPlace(src, dest, io, pinned)
  assert.equal(fs.existsSync(src), false)
  assert.deepEqual(fs.readFileSync(dest), content)
})

test('a concurrent verified destination wins each Windows rename conflict', (t) => {
  const dir = tempDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  for (const code of ['EEXIST', 'EPERM', 'EACCES', 'EBUSY']) {
    const src = path.join(dir, `${code}.download`)
    const dest = path.join(dir, `${code}.exe`)
    fs.writeFileSync(src, content)
    let attempts = 0
    const io = {
      ...fs,
      renameSync: () => {
        attempts++
        fs.writeFileSync(dest, content)
        throw Object.assign(new Error('destination appeared'), { code })
      },
      copyFileSync: () => assert.fail('must not overwrite a verified destination'),
    }
    moveIntoPlace(src, dest, io, pinned)
    assert.equal(attempts, 1)
    assert.equal(fs.existsSync(src), false)
    assert.deepEqual(fs.readFileSync(dest), content)
  }
})

test('a conflicting destination with the wrong hash is not accepted as the pin', (t) => {
  const dir = tempDir()
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const src = path.join(dir, 'a.download')
  const dest = path.join(dir, 'a.exe')
  fs.writeFileSync(src, content)
  fs.writeFileSync(dest, 'tampered')
  const io = { ...fs, renameSync: () => { throw Object.assign(new Error('exists'), { code: 'EEXIST' }) } }
  assert.throws(() => moveIntoPlace(src, dest, io, pinned), /exists/)
  assert.equal(fs.existsSync(src), true)
  assert.equal(fs.readFileSync(dest, 'utf8'), 'tampered')
})

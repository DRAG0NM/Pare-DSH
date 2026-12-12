import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'

import { PareCore, SCHEMA, hello } from './core.js'

// A fake `pare serve` that answers each request line with handler(request).
function fakeSpawn(handler) {
  const spawned = []
  const spawn = (file, args) => {
    const child = new EventEmitter()
    child.stdin = new PassThrough()
    child.stdout = new PassThrough()
    child.stderr = new PassThrough()
    child.exitCode = null
    child.kill = () => {
      child.exitCode = 1
      child.emit('exit', 1)
    }
    let buffer = ''
    child.stdin.on('data', (chunk) => {
      buffer += chunk
      let index
      while ((index = buffer.indexOf('\n')) >= 0) {
        const req = JSON.parse(buffer.slice(0, index))
        buffer = buffer.slice(index + 1)
        const reply = handler(req)
        if (reply) child.stdout.write(JSON.stringify({ id: req.id, ...reply }) + '\n')
      }
    })
    spawned.push({ file, args, child })
    return child
  }
  return { spawn, spawned }
}

test('requests are matched to replies and errors surface', async () => {
  const { spawn, spawned } = fakeSpawn((req) => (req.method === 'scan' ? { result: { files: 3 } } : { error: 'unknown method' }))
  const core = new PareCore('C:\\pare.exe', spawn)
  assert.deepEqual(await core.request('scan', { root: 'C:\\' }), { files: 3 })
  await assert.rejects(core.request('nope'), /unknown method/)
  assert.deepEqual(spawned[0].args, ['serve'])
  assert.equal(spawned.length, 1)
  core.close()
})

test('cancelling stops the core and the next call starts a new one', async () => {
  const { spawn, spawned } = fakeSpawn((req) => (req.method === 'slow' ? null : { result: 'ok' }))
  const core = new PareCore('C:\\pare.exe', spawn)
  const controller = new AbortController()
  const pending = core.request('slow', {}, { signal: controller.signal })
  controller.abort()
  await assert.rejects(pending, /cancelled/)
  assert.equal(spawned[0].child.exitCode, 1)
  assert.equal(await core.request('fast'), 'ok')
  assert.equal(spawned.length, 2)
  core.close()
})

test('hello refuses a core with another protocol', () => {
  const ok = () => JSON.stringify({ id: 0, result: { schema: SCHEMA, tools: [] } }) + '\n'
  assert.deepEqual(hello('C:\\pare.exe', ok).tools, [])
  const old = () => JSON.stringify({ id: 0, result: { schema: 'pare.serve/0' } }) + '\n'
  assert.throws(() => hello('C:\\pare.exe', old), /needs pare\.serve\/1/)
})

test('a request with an already aborted signal rejects at once and starts nothing', async () => {
  const { spawn, spawned } = fakeSpawn((req) => (req.method === 'fast' ? { result: 'ok' } : null))
  const core = new PareCore('C:\\pare.exe', spawn)
  const controller = new AbortController()
  controller.abort()

  await assert.rejects(core.request('scan', {}, { signal: controller.signal, timeoutMs: 5 }), /cancelled/)
  assert.equal(spawned.length, 0, 'a cancelled request starts no process')
  assert.equal(core.pending.size, 0, 'no pending entry or timer is left behind')

  // The same core still serves a live request afterwards.
  assert.equal(await core.request('fast'), 'ok')
  core.close()
})

test('an aborted signal after a normal request leaves the running core alone', async () => {
  const { spawn, spawned } = fakeSpawn((req) => (req.method === 'fast' ? { result: 'ok' } : null))
  const core = new PareCore('C:\\pare.exe', spawn)
  const seen = []
  core.onReset((reason, generation) => seen.push([reason, generation]))

  // A normal request starts the resident core and fills its scan index.
  assert.equal(await core.request('fast'), 'ok')
  assert.equal(spawned.length, 1)

  // An already aborted signal never reaches that process, so rejecting early must
  // not kill it: a killed core drops the whole scan index and every prepared cleanup.
  const controller = new AbortController()
  controller.abort()
  await assert.rejects(core.request('scan', {}, { signal: controller.signal }), /cancelled/)
  assert.equal(spawned[0].child.exitCode, null, 'the idle core is not killed')
  assert.equal(core.generation, 0, 'no reset is announced')
  assert.deepEqual(seen, [], 'onReset stays untriggered')
  assert.equal(core.pending.size, 0, 'no pending entry or timer is left behind')

  // The same process still serves the next request.
  assert.equal(await core.request('fast'), 'ok')
  assert.equal(spawned.length, 1, 'the next request reuses the same core')
  core.close()
})

test('a stdin error rejects the waiting request instead of crashing the host', async () => {
  const { spawn, spawned } = fakeSpawn(() => null)
  const core = new PareCore('C:\\pare.exe', spawn)
  const pending = core.request('slow')
  spawned[0].child.stdin.emit('error', Object.assign(new Error('EPIPE'), { code: 'EPIPE' }))

  await assert.rejects(pending, /Pare core stopped \(stdin EPIPE\)/)
  assert.equal(core.pending.size, 0)
  assert.equal(core.child, null)
})

test('a throwing stdin write rejects that request and stops the core', async () => {
  const { spawn } = fakeSpawn(() => null)
  const failing = (file, args) => {
    const child = spawn(file, args)
    child.stdin.write = () => {
      throw Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })
    }
    return child
  }
  const core = new PareCore('C:\\pare.exe', failing)

  await assert.rejects(core.request('scan'), /Pare core stopped \(write EPIPE\)/)
  assert.equal(core.pending.size, 0)
  assert.equal(core.child, null)
})

test('close() releases the readline interface', async () => {
  const { spawn, spawned } = fakeSpawn(() => null)
  const core = new PareCore('C:\\pare.exe', spawn)
  const pending = core.request('slow')
  const lines = core.lines
  core.close()

  assert.equal(core.lines, null, 'the core drops its readline interface')
  assert.equal(lines.closed, true, 'the interface is closed')
  await assert.rejects(pending, /Pare core stopped/)
  // Output that arrives after the close is not dispatched into the core.
  spawned[0].child.stdout.write(JSON.stringify({ id: 1, result: 'late' }) + '\n')
  assert.equal(core.pending.size, 0)
})

test('a core that exits notifies listeners once and advances the generation', async () => {
  const { spawn, spawned } = fakeSpawn(() => null)
  const core = new PareCore('C:\\pare.exe', spawn)
  const seen = []
  core.onReset((reason, generation) => seen.push([reason, generation]))
  const pending = core.request('slow')
  spawned[0].child.emit('exit', 3)

  await assert.rejects(pending, /exit code 3/)
  assert.deepEqual(seen, [['exit code 3', 1]])
  assert.equal(core.generation, 1)
  core.close()
  assert.equal(seen.length, 1, 'the later close does not notify again')
})

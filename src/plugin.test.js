import test from 'node:test'
import assert from 'node:assert/strict'

import { GATED, apply, name } from './plugin.js'

function host(core) {
  const registered = new Map()
  const effects = []
  const disposeListeners = []
  let gate
  const ctx = {
    tools: { register: (tool) => registered.set(tool.name, tool) },
    // Cordis 4.x: effect bodies run at once and their disposers run on unload.
    effect: (body) => effects.push(body()),
    on: (event, fn) => {
      if (event === 'tools/pre-execute') gate = fn
      if (event === 'dispose') disposeListeners.push(fn)
    },
  }
  apply(ctx, { parePath: 'C:\\pare.exe', timeoutMs: 1000 }, {
    core,
    info: {
      tools: [{ name: 'list_dir', description: 'List a folder', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } }],
      templates: [{ ID: 'wsl_set_sparse', Description: 'make a WSL disk sparse', Params: ['distro'] }],
    },
  })
  const exec = { signal: new AbortController().signal }
  const ask = (toolName, args) => gate({ name: toolName, arguments: args }, async () => ({ kind: 'allow' }))
  return { registered, exec, ask, effects, disposeListeners }
}

const preview = {
  id: 'abc', digest: 'sha256:1', runnable: true, bytes: 4096, expiresAt: new Date(Date.now() + 60000).toISOString(),
  items: [{ path: 'C:\\cache', kind: 'directory', bytes: 4096, executable: true }, { path: 'C:\\Windows\\System32', kind: 'directory', bytes: 0, executable: false, reason: '受保护的位置：Windows 系统目录' }],
  actions: [{ template: 'npm_cache_clean', steps: ['cmd.exe /d /c npm cache clean --force'], warnings: [], needsAdmin: false }],
}

test('registers scan, core investigation tools and the cleanup tools', () => {
  const { registered } = host({ request: async () => ({}) })
  assert.equal(name, '@drag0nm/pare-dsh')
  for (const tool of ['pare_scan', 'pare_list_dir', 'pare_prepare_cleanup', 'pare_execute', 'pare_list_quarantine', 'pare_undo', 'pare_purge', 'pare_read_sensitive']) {
    assert.ok(registered.has(tool), `${tool} registered`)
  }
  assert.ok(registered.get('pare_list_dir').parameters.properties.path)
  assert.match(registered.get('pare_prepare_cleanup').description, /wsl_set_sparse\(distro\)/)
})

test('write tools ask the user with the stored plan; unknown ids are denied', async () => {
  const calls = []
  const core = { request: async (method, params) => (calls.push([method, params]), method === 'prepare' ? preview : { quarantined: 1, quarantinedBytes: 4096, skipped: [], actions: [], manifest: 'C:\\q\\b\\manifest.json' }) }
  const { registered, exec, ask } = host(core)

  assert.equal((await ask('pare_list_dir', { path: 'C:\\' })).kind, 'allow')
  assert.equal((await ask('pare_execute', { id: 'abc' })).kind, 'deny')

  const shown = await registered.get('pare_prepare_cleanup').execute({ quarantine: ['C:\\cache', 'C:\\Windows\\System32'] }, exec)
  assert.match(shown, /✓ C:\\cache/)
  assert.match(shown, /✗ C:\\Windows\\System32/)

  const decision = await ask('pare_execute', { id: 'abc' })
  assert.equal(decision.kind, 'ask')
  assert.match(decision.reason, /C:\\cache/)
  assert.doesNotMatch(decision.reason, /System32/)
  assert.match(decision.displayReason['zh-CN'], /无法撤回/)
  // DSH's Chinese interface asks for the `zh` entry.
  assert.equal(decision.displayReason.zh, decision.displayReason['zh-CN'])

  await registered.get('pare_execute').execute({ id: 'abc' }, exec)
  assert.deepEqual(calls.at(-1), ['execute', { id: 'abc', digest: 'sha256:1' }])
  // A cleanup runs once; the id is gone afterwards.
  assert.equal((await ask('pare_execute', { id: 'abc' })).kind, 'deny')
  for (const tool of GATED) if (tool !== 'pare_execute') assert.equal((await ask(tool, { manifest: 'm', path: 'p' })).kind, 'ask')

  // A rescan discards prepared cleanups, so their ids are denied without asking.
  await registered.get('pare_prepare_cleanup').execute({ quarantine: ['C:\\cache'] }, exec)
  core.request = async () => ({ root: 'C:\\', complete: true, seconds: 1, files: 1, directories: 1, allocationBytes: 1, uniqueBytes: 1, coverageGaps: 0 })
  await registered.get('pare_scan').execute({ root: 'C:\\' }, exec)
  assert.equal((await ask('pare_execute', { id: 'abc' })).kind, 'deny')
})

test('without an override the pinned core is used and its version is enforced', async () => {
  const exec = { signal: new AbortController().signal }
  const setup = (deps) => {
    const registered = new Map()
    apply({ tools: { register: (t) => registered.set(t.name, t) }, on() {} }, { parePath: '', timeoutMs: 1000 }, deps)
    return registered
  }
  const failed = setup({ ensureCore: () => { throw new Error('downloaded Pare core 0.4.0 has SHA-256 x') } })
  await assert.rejects(failed.get('pare_scan').execute({ root: 'C:\\' }, exec), /not available: downloaded Pare core/)

  const pinned = { version: '0.4.0', url: 'u', sha256: 'a'.repeat(64) }
  const wrong = setup({ ensureCore: () => 'C:\\core\\pare-0.4.0.exe', pinned, info: { version: '0.3.0', tools: [{ name: 'list_dir', description: 'd', parameters: {} }] } })
  await assert.rejects(wrong.get('pare_scan').execute({ root: 'C:\\' }, exec), /pinned to 0\.4\.0/)
  assert.equal(wrong.has('pare_list_dir'), false)

  const right = setup({ ensureCore: () => 'C:\\core\\pare-0.4.0.exe', pinned, info: { version: '0.4.0', tools: [{ name: 'list_dir', description: 'd', parameters: {} }] } })
  assert.ok(right.has('pare_list_dir'))
})

test('the plugin scope disposing closes the core exactly once through ctx.effect', () => {
  let closed = 0
  const core = { request: async () => ({}), close: () => { closed += 1 } }
  const { effects, disposeListeners } = host(core)

  // Cordis 4.x has no public 'dispose' event, so the cleanup must be an effect.
  assert.equal(effects.length, 1, 'one effect disposer is registered')
  assert.equal(disposeListeners.length, 0, 'no dispose listener is registered when ctx.effect exists')
  assert.equal(closed, 0, 'the core stays open while the plugin is loaded')

  for (const dispose of effects) dispose()
  assert.equal(closed, 1, 'scope dispose closes the core')
})

test('a stub without ctx.effect still closes the core through on(dispose)', () => {
  let closed = 0
  const disposeListeners = []
  apply(
    { tools: { register() {} }, on: (event, fn) => { if (event === 'dispose') disposeListeners.push(fn) } },
    { parePath: 'C:\\pare.exe', timeoutMs: 1000 },
    { core: { request: async () => ({}), close: () => { closed += 1 } }, info: { tools: [], templates: [] } },
  )
  assert.equal(disposeListeners.length, 1)
  disposeListeners[0]()
  assert.equal(closed, 1)
})

test('a core exit drops prepared cleanups so stale ids never reach the approval prompt', async () => {
  const resets = new Set()
  const calls = []
  const core = {
    request: async (method) => {
      calls.push(method)
      if (method === 'prepare') return preview
      return { quarantined: 0, quarantinedBytes: 0, skipped: [], actions: [], manifest: 'm' }
    },
    onReset: (fn) => {
      resets.add(fn)
      return () => resets.delete(fn)
    },
    close: () => {},
  }
  const { registered, exec, ask, effects } = host(core)

  await registered.get('pare_prepare_cleanup').execute({ quarantine: ['C:\\cache'] }, exec)
  assert.equal((await ask('pare_execute', { id: 'abc' })).kind, 'ask')

  // The core process exits: with its memory gone, so is the prepared cleanup.
  for (const notify of [...resets]) notify('exit code 1', 1)
  const before = calls.length
  assert.equal((await ask('pare_execute', { id: 'abc' })).kind, 'deny')
  await assert.rejects(registered.get('pare_execute').execute({ id: 'abc' }, exec), /Unknown cleanup id/)
  assert.equal(calls.length, before, 'a stale id is rejected without asking the core')

  // Unloading the plugin detaches the listener it put on the core.
  assert.equal(resets.size, 1)
  for (const dispose of effects) dispose()
  assert.equal(resets.size, 0)
})

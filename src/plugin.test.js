import test from 'node:test'
import assert from 'node:assert/strict'

import { Context } from '@deepseek-ai/cordis'
import { ToolsService } from '@deepseek-ai/dsh-tools'
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline'

import { Config, GATED, apply, name } from './plugin.js'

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
  const failed = setup({ ensureCore: () => { throw new Error('downloaded Pare core 0.4.2 has SHA-256 x') } })
  await assert.rejects(failed.get('pare_scan').execute({ root: 'C:\\' }, exec), /not available: downloaded Pare core/)

  const pinned = { version: '0.4.2', url: 'u', sha256: 'a'.repeat(64) }
  const wrong = setup({ ensureCore: () => 'C:\\core\\pare-0.4.2.exe', pinned, info: { version: '0.3.0', tools: [{ name: 'list_dir', description: 'd', parameters: {} }] } })
  await assert.rejects(wrong.get('pare_scan').execute({ root: 'C:\\' }, exec), /pinned to 0\.4\.2/)
  assert.equal(wrong.has('pare_list_dir'), false)

  const right = setup({ ensureCore: () => 'C:\\core\\pare-0.4.2.exe', pinned, info: { version: '0.4.2', tools: [{ name: 'list_dir', description: 'd', parameters: {} }] } })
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

test('an already cancelled execution keeps the preview available for approval', async () => {
  const calls = []
  const core = { request: async (method) => {
    calls.push(method)
    return method === 'prepare' ? preview : { skipped: [], actions: [] }
  } }
  const { registered, exec, ask } = host(core)
  await registered.get('pare_prepare_cleanup').execute({}, exec)
  const controller = new AbortController()
  controller.abort()

  await assert.rejects(registered.get('pare_execute').execute({ id: preview.id }, { signal: controller.signal }), /cancelled/)
  assert.deepEqual(calls, ['prepare'])
  assert.equal((await ask('pare_execute', { id: preview.id })).kind, 'ask')
  await registered.get('pare_execute').execute({ id: preview.id }, exec)
  assert.deepEqual(calls, ['prepare', 'execute'])
  assert.equal((await ask('pare_execute', { id: preview.id })).kind, 'deny')
})

test('approval denies and removes previews at the expiry boundary or with invalid expiry', async (t) => {
  const now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let prepared
  const { registered, exec, ask } = host({ request: async () => prepared })
  for (const expiresAt of [new Date(now).toISOString(), 'invalid-date']) {
    prepared = { ...preview, expiresAt }
    await registered.get('pare_prepare_cleanup').execute({}, exec)
    assert.equal((await ask('pare_execute', { id: preview.id })).kind, 'deny')
    await assert.rejects(registered.get('pare_execute').execute({ id: preview.id }, exec), /Unknown cleanup id/)
  }
})

test('a preview expiring while the approval prompt is open never reaches the core', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const calls = []
  const { registered, exec, ask } = host({
    request: async (method) => {
      calls.push(method)
      if (method === 'execute') return { skipped: [], actions: [] }
      return { ...preview, expiresAt: new Date(now + 1000).toISOString() }
    },
  })
  await registered.get('pare_prepare_cleanup').execute({}, exec)
  const args = { id: preview.id }
  assert.equal((await ask('pare_execute', args)).kind, 'ask')
  now += 1000
  await assert.rejects(registered.get('pare_execute').execute(args, exec), /expired/)
  assert.deepEqual(calls, ['prepare'])
  assert.equal((await ask('pare_execute', args)).kind, 'deny')
})

test('prepared cleanups retain 64 previews and remove expired entries before eviction', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  let prepared
  const { registered, exec, ask } = host({ request: async () => prepared })
  const prepare = async (id, lifetime = 60000) => {
    prepared = { ...preview, id, expiresAt: new Date(now + lifetime).toISOString() }
    await registered.get('pare_prepare_cleanup').execute({}, exec)
  }
  await prepare('oldest-live')
  await prepare('expires-soon', 1)
  for (let i = 0; i < 62; i++) await prepare(`live-${i}`)
  assert.equal((await ask('pare_execute', { id: 'oldest-live' })).kind, 'ask')

  now += 1
  await prepare('new')
  assert.equal((await ask('pare_execute', { id: 'expires-soon' })).kind, 'deny')
  assert.equal((await ask('pare_execute', { id: 'oldest-live' })).kind, 'ask')
  await prepare('overflow')
  assert.equal((await ask('pare_execute', { id: 'oldest-live' })).kind, 'deny')
  for (const id of [...Array.from({ length: 62 }, (_, i) => `live-${i}`), 'new', 'overflow']) {
    assert.equal((await ask('pare_execute', { id })).kind, 'ask', id)
  }
})

test('undo tolerates missing or non-array items', async () => {
  let result
  const { registered, exec } = host({ request: async () => result })
  for (result of [null, {}, { items: null }, { items: {} }, { items: 'invalid' }]) {
    assert.match(await registered.get('pare_undo').execute({ manifest: 'm' }, exec), /Restored 0 items/)
  }
  result = { items: [{ state: 'restored' }, { state: 'conflict' }] }
  assert.match(await registered.get('pare_undo').execute({ manifest: 'm' }, exec), /Restored 1 items; 1 not restored/)
})

test('purge reports negative changes and unavailable measurements honestly', async () => {
  let freedBytes
  const { registered, exec } = host({ request: async () => ({ purged: 2, freedBytes }) })
  const purge = () => registered.get('pare_purge').execute({ manifest: 'm' }, exec)
  freedBytes = -512
  assert.match(await purge(), /changed by -512 bytes/)
  for (freedBytes of [undefined, NaN, Infinity, '1024']) {
    assert.match(await purge(), /measurement is unavailable/)
  }
  freedBytes = 0
  assert.match(await purge(), /grew by 0 bytes/)
  freedBytes = 1024
  assert.match(await purge(), /grew by 1024 bytes/)
})

test('integrates with real Cordis 4.3.0, dsh-tools 0.4.0-rc.2, and schemastery 3.21.0 across all 18 tools', async (t) => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)

  const ctx = new Context()
  ctx.provide('systemPrompt', { tools: () => () => {} })

  let approvalOutcome = 'rejected'
  const approvalRequests = []
  ctx.provide('approval', {
    request: async (req) => {
      approvalRequests.push(req)
      return typeof approvalOutcome === 'function' ? await approvalOutcome(req) : approvalOutcome
    },
  })

  await ctx.plugin(ToolsService)
  ctx.tools.setRoot(new NativeToolRegistry('pare-test'))

  const coreTools = [
    { name: 'scan_overview', description: 'Overview', parameters: { type: 'object', properties: {} } },
    { name: 'list_dir', description: 'List dir', parameters: { type: 'object', properties: { path: { type: 'string' }, limit: { type: 'integer' } }, required: ['path'] } },
    { name: 'find_large_files', description: 'Large files', parameters: { type: 'object', properties: { path: { type: 'string' }, min_mb: { type: 'number' }, limit: { type: 'integer' } }, required: ['path'] } },
    { name: 'same_size_files', description: 'Duplicate sizes', parameters: { type: 'object', properties: { path: { type: 'string' }, min_mb: { type: 'number' }, min_count: { type: 'integer' } }, required: ['path'] } },
    { name: 'breakdown', description: 'Breakdown', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
    { name: 'file_head', description: 'File head', parameters: { type: 'object', properties: { path: { type: 'string' }, bytes: { type: 'integer' } }, required: ['path'] } },
    { name: 'read_text', description: 'Read text', parameters: { type: 'object', properties: { path: { type: 'string' }, max_kb: { type: 'integer' } }, required: ['path'] } },
    { name: 'path_info', description: 'Path info', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } },
    { name: 'installed_programs', description: 'Installed programs', parameters: { type: 'object', properties: { filter: { type: 'string' } } } },
    { name: 'running_processes', description: 'Running processes', parameters: { type: 'object', properties: { filter: { type: 'string' } } } },
    { name: 'run_diagnostic', description: 'Run diagnostic', parameters: { type: 'object', properties: { name: { type: 'string' }, distro: { type: 'string' }, path: { type: 'string' } }, required: ['name'] } },
  ]

  let closed = 0
  const calls = []
  const core = {
    request: async (method, params) => {
      calls.push(method)
      if (method === 'scan') return { root: params.root, complete: true, seconds: 0.1, files: 1, directories: 1, allocationBytes: 1024, uniqueBytes: 1024, coverageGaps: 0 }
      if (method === 'prepare') return { ...preview, expiresAt: new Date(now + 60000).toISOString() }
      if (method === 'execute') return { quarantined: 1, quarantinedBytes: 4096, skipped: [], actions: [], manifest: 'C:\\q\\b\\manifest.json' }
      if (method === 'tool') return `ok:${params.name}`
      return {}
    },
    close: () => { closed += 1 },
  }

  const fiber = await ctx.plugin({
    name,
    inject: ['tools'],
    Config,
    apply: (pluginCtx, config) => apply(pluginCtx, config, { core, info: { tools: coreTools, templates: [] } }),
  }, { parePath: 'C:\\pare.exe' })

  assert.equal(ctx.tools.getAll().length, 18)

  const agent = { id: 'agent-1' }
  const run = async (toolName, args, signal = new AbortController().signal) => {
    const batch = await ctx.tools.execute({
      agent,
      signal,
      calls: [{ id: `c-${toolName}`, name: toolName, arguments: JSON.stringify(args) }],
    })
    return batch.results[0].result
  }

  const listResult = await run('pare_list_dir', { path: 'C:\\' })
  assert.equal(listResult.isError, false)
  assert.equal(listResult.value, 'ok:list_dir')
  assert.equal(approvalRequests.length, 0)

  await run('pare_prepare_cleanup', { quarantine: ['C:\\cache'] })
  approvalOutcome = 'rejected'
  const denied = await run('pare_execute', { id: preview.id })
  assert.equal(denied.isError, true)
  assert.equal(denied.error.info?.code, 'APPROVAL_REJECTED')
  assert.equal(calls.includes('execute'), false)
  assert.match(approvalRequests[0].displayReason.zh, /C:\\cache/)

  approvalOutcome = async () => {
    now += 60000
    return 'allowed-once'
  }
  const expired = await run('pare_execute', { id: preview.id })
  assert.equal(expired.isError, true)
  assert.match(expired.error.message, /expired/)
  assert.equal(calls.includes('execute'), false)

  const ac = new AbortController()
  ac.abort()
  const aborted = await run('pare_scan', { root: 'C:\\' }, ac.signal)
  assert.equal(aborted.isError, true)
  assert.equal(aborted.error.info?.code, 'ABORTED_BEFORE_DISPATCH')

  assert.equal(closed, 0)
  await fiber.dispose()
  assert.equal(closed, 1)
})

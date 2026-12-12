import { execFileSync, spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

/** Protocol spoken by `pare serve`; a core reporting another schema is refused. */
export const SCHEMA = 'pare.serve/1'

const HELLO_TIMEOUT_MS = 15000

/**
 * Ask a core for its protocol, version and investigation tools with a one-shot
 * process, so the plugin can register its tools synchronously at startup.
 */
export function hello(corePath, run = execFileSync) {
  const output = run(corePath, ['serve'], {
    input: '{"id":0,"method":"hello"}\n',
    windowsHide: true,
    timeout: HELLO_TIMEOUT_MS,
    maxBuffer: 8 * 1024 * 1024,
  })
  const line = String(output).split('\n').find((l) => l.trim())
  const reply = line ? JSON.parse(line) : null
  if (!reply || reply.error) throw new Error(`Pare core did not answer hello: ${reply?.error ?? 'no output'}`)
  if (reply.result?.schema !== SCHEMA) {
    throw new Error(`Pare core speaks ${reply.result?.schema ?? 'an unknown protocol'}; this plugin needs ${SCHEMA}`)
  }
  return reply.result
}

/**
 * One long-running `pare serve` process. Requests are queued by the core and
 * answered in order; the scan index lives in that process, so it is started once
 * and restarted only after it exits (a restart needs a new scan).
 */
export class PareCore {
  constructor(corePath, spawnFn = spawn, verify) {
    this.corePath = corePath
    this.spawn = spawnFn ?? spawn
    // verify runs before every process start and throws to refuse a changed core.
    this.verify = verify
    this.child = null
    this.lines = null
    this.nextId = 1
    this.pending = new Map()
    // Bumped whenever the running core goes away (exit, spawn error, abort, close).
    // The scan index and every prepared cleanup live in that process, so listeners
    // use this to drop whatever belonged to the old session.
    this.generation = 0
    this.resetListeners = new Set()
  }

  /** Subscribe to core exit/close; the listener gets (reason, generation). */
  onReset(listener) {
    this.resetListeners.add(listener)
    return () => this.resetListeners.delete(listener)
  }

  reset(reason) {
    this.generation += 1
    for (const listener of [...this.resetListeners]) {
      try {
        listener(reason, this.generation)
      } catch {
        // A listener must never keep the process from being cleaned up.
      }
    }
  }

  start() {
    if (this.child) return
    this.verify?.()
    const child = this.spawn(this.corePath, ['serve'], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    const lines = createInterface({ input: child.stdout })
    this.lines = lines
    lines.on('line', (line) => this.receive(line))
    child.stderr?.resume()
    const fail = (reason) => {
      if (this.child !== child) return
      this.child = null
      this.lines?.close()
      this.lines = null
      for (const { reject, cleanup } of this.pending.values()) {
        cleanup()
        reject(new Error(`Pare core stopped (${reason}); run pare_scan again`))
      }
      this.pending.clear()
      this.reset(reason)
    }
    // A core that exits mid-write emits EPIPE on stdin; without a listener that is an
    // uncaught exception in the host, so it takes the same cleanup path as an exit.
    child.stdin?.on('error', (error) => fail(`stdin ${error.message}`))
    child.on('exit', (code) => fail(`exit code ${code}`))
    child.on('error', (error) => fail(error.message))
  }

  receive(line) {
    if (!line.trim()) return
    let reply
    try {
      reply = JSON.parse(line)
    } catch {
      return
    }
    const waiter = this.pending.get(reply.id)
    if (!waiter) return
    this.pending.delete(reply.id)
    waiter.cleanup()
    if (reply.error) waiter.reject(new Error(reply.error))
    else waiter.resolve(reply.result)
  }

  /**
   * Send one request. Aborting or timing out stops the core process, because the
   * core cannot interrupt a running scan or move; the next call starts a new one.
   */
  request(method, params = {}, { signal, timeoutMs = 600000 } = {}) {
    // An already aborted signal leaves nothing behind: starting a process only to
    // stop it, and registering the abort listener after the stop path had checked
    // `pending`, used to hang this promise and leak its timer. Nothing reached the
    // core, so an idle `pare serve` keeps its scan index; only an abort after the
    // request was written stops the process.
    if (signal?.aborted) {
      return Promise.reject(new Error('cancelled'))
    }
    try {
      this.start()
    } catch (error) {
      return Promise.reject(error)
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => stop(`Pare core timed out after ${Math.round(timeoutMs / 1000)} s`), timeoutMs)
      const cleanup = () => {
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
      }
      const stop = (reason) => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        cleanup()
        this.close()
        reject(new Error(reason))
      }
      const onAbort = () => stop('cancelled')
      // Registered before the abort listener and the write, so stop() always finds
      // the entry and settles the promise.
      this.pending.set(id, { resolve, reject, cleanup })
      if (signal?.aborted) {
        stop('cancelled')
        return
      }
      signal?.addEventListener('abort', onAbort, { once: true })
      const child = this.child
      if (!child?.stdin) {
        stop('Pare core stopped; run pare_scan again')
        return
      }
      try {
        child.stdin.write(JSON.stringify({ id, method, params }) + '\n')
      } catch (error) {
        // A closed or broken pipe must reject this request, not escape as an
        // uncaught exception in the host.
        stop(`Pare core stopped (${error.message}); run pare_scan again`)
      }
    })
  }

  close() {
    const child = this.child
    this.child = null
    this.lines?.close()
    this.lines = null
    for (const { reject, cleanup } of this.pending.values()) {
      cleanup()
      reject(new Error('Pare core stopped'))
    }
    this.pending.clear()
    if (child && child.exitCode === null) child.kill()
    if (child) this.reset('closed')
  }
}

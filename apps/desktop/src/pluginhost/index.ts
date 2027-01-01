/**
 * The process of a plugin's native part (plugin.json `native`), which main starts (main/plugin-native.ts): it loads the plugin's file,
 * and gives it `plugin`, its way to talk with the plugin's worker. Everything else the file has is Node's. docs/plugins.md, Native part.
 */
import { pathToFileURL } from 'node:url'
import type { FromNative, ToNative } from '../main/plugin-native.ts'

const [id = '', file = '', dataDir = ''] = process.argv.slice(2)
const send = (m: FromNative): void => { process.parentPort.postMessage(m) }
const heard = new Set<(data: unknown) => void>(), stops = new Set<() => unknown>()
/** what came before the file listened */
let waiting: unknown[] = []
let stopping = false
/** What a native part has beside Node: `globalThis.plugin`. */
const plugin = Object.freeze({
  /** the plugin's folder name */
  id,
  /** a folder of this plugin's own for what it keeps: settings, logs */
  dataDir,
  /** to the plugin's worker: `host.native.onMessage` there. Structured clone: bytes travel as they are. */
  send: (data: unknown): void => { send({ t: 'message', data }) },
  /** what the worker sent with `host.native.send` */
  onMessage: (cb: (data: unknown) => void): (() => void) => {
    heard.add(cb)
    const was = waiting
    waiting = []
    for (const data of was) cb(data)
    return () => { heard.delete(cb) }
  },
  /** The plugin is turned off or the app closes: what `cb` returns is waited for, three seconds at most, then the process ends. */
  onStop: (cb: () => unknown): (() => void) => { stops.add(cb); return () => { stops.delete(cb) } },
})
Object.defineProperty(globalThis, 'plugin', { value: plugin, enumerable: true })

process.parentPort.on('message', ({ data }) => {
  const m = data as ToNative
  if (m.t === 'message') {
    if (!heard.size) { if (waiting.length < 1000) waiting.push(m.data) } else for (const cb of heard) { try { cb(m.data) } catch (e) { console.error(e) } }
  } else if (m.t === 'stop' && !stopping) {
    stopping = true
    void Promise.allSettled([...stops].map(async (cb) => cb())).then(() => process.exit(0))
  }
})
// main is gone without a word: nothing is left to run for
process.parentPort.on('close' as never, () => process.exit(0))
import(pathToFileURL(file).href).then(() => { send({ t: 'ready' }) }, (e: unknown) => { send({ t: 'failed', error: e instanceof Error ? e.stack ?? e.message : String(e) }) })

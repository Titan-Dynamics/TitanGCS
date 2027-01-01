/** The native parts of plugins (plugin.json `native`): each a process of its own, started and ended here. docs/plugins.md, Native part. */
import { mkdir, readFile, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { NATIVE_FILE, type PluginNativeEvent } from '@tgcs/core/api/plugins.ts'

/** The process, as this needs it: Electron's utility process in the app, anything else in a test. */
export interface NativeChild {
  post(message: unknown): void
  onMessage(cb: (message: unknown) => void): void
  /** what it wrote to its console */
  onOutput(cb: (text: string, error: boolean) => void): void
  onExit(cb: (code: number | null) => void): void
  kill(): void
}
/** `file`: the plugin's native file. `id`, `data`: what it is told of itself. */
export type NativeFork = (o: { id: string; file: string; data: string }) => NativeChild
/** Between this and the process (src/pluginhost): what the plugin's file sends and is sent, that it is loaded, and that it is to end. */
export type ToNative = { t: 'message'; data: unknown } | { t: 'stop' }
export type FromNative = { t: 'message'; data: unknown } | { t: 'ready' } | { t: 'failed'; error: string }

/** How long one has to end by itself once asked, in ms. */
const GRACE = 3000
/** How long its file may take to load. */
const LOAD = 20_000
/** What is kept of its error output, for the reason it ended. */
const KEPT = 2000
interface Running { child: NativeChild; ended: Promise<void>; stopping: boolean; errors: string }

/** Where a plugin's files are: its folder, or where its zip was unpacked (services plugins.ts). */
async function folderOf(plugins: string, id: string): Promise<string> {
  if (!id || id.startsWith('.') || /[\\/]/.test(id)) throw new Error('That is no plugin')
  for (const at of [join(plugins, id), join(plugins, '.zip', id)]) if (await stat(join(at, 'plugin.json')).then((s) => s.isFile(), () => false)) return at
  throw new Error('That plugin is not in the plugins folder')
}
/** The native file plugin.json names, which has to be one of the plugin's own and allowed by its permissions. */
export async function nativeFile(plugins: string, id: string): Promise<string> {
  const folder = await folderOf(plugins, id)
  const read = JSON.parse((await readFile(join(folder, 'plugin.json'), 'utf8')).replace(/^\uFEFF/, '')) as { native?: unknown; permissions?: unknown }
  if (typeof read.native !== 'string' || !NATIVE_FILE.test(read.native)) throw new Error('plugin.json names no native part')
  if (!Array.isArray(read.permissions) || !read.permissions.includes('native')) throw new Error('plugin.json has no permission native')
  const file = join(folder, ...read.native.split('/')), inside = relative(folder, file)
  if (!inside || inside.startsWith('..') || inside.startsWith(sep)) throw new Error('The native part is outside the plugin’s folder')
  if (!await stat(file).then((s) => s.isFile(), () => false)) throw new Error(`There is no file ${read.native}`)
  return file
}

export class NativeParts {
  readonly #running = new Map<string, Running>()
  readonly #listeners = new Set<(e: PluginNativeEvent) => void>()
  readonly #plugins: string
  readonly #data: string
  readonly #fork: NativeFork

  /** `plugins`: the plugins folder. `data`: where each plugin's native part keeps its files, in a folder of its name. */
  constructor(plugins: string, data: string, fork: NativeFork) {
    this.#plugins = plugins
    this.#data = data
    this.#fork = fork
  }
  /** A window that hears what they say. */
  on(cb: (e: PluginNativeEvent) => void): () => void {
    this.#listeners.add(cb)
    return () => { this.#listeners.delete(cb) }
  }
  #emit(e: PluginNativeEvent): void { for (const cb of this.#listeners) cb(e) }
  dataOf(id: string): string {
    if (!id || id.startsWith('.') || /[\\/]/.test(id)) throw new Error('That is no plugin')
    return join(this.#data, id)
  }
  get running(): string[] { return [...this.#running.keys()] }

  async start(id: string): Promise<void> {
    // a window that was loaded again starts its plugins again
    await this.stop(id)
    const file = await nativeFile(this.#plugins, id), data = this.dataOf(id)
    await mkdir(data, { recursive: true })
    // started meanwhile by another call
    await this.stop(id)
    const child = this.#fork({ id, file, data })
    let over!: () => void
    const r: Running = { child, ended: new Promise<void>((done) => { over = done }), stopping: false, errors: '' }
    this.#running.set(id, r)
    await new Promise<void>((ready, failed) => {
      const late = setTimeout(() => { failed(new Error('Its file took too long to load')); child.kill() }, LOAD)
      child.onOutput((text, error) => {
        if (error) r.errors = (r.errors + text).slice(-KEPT)
        for (const line of text.split(/\r?\n/)) if (line.trim()) this.#emit({ id, type: 'log', text: line, error })
      })
      child.onMessage((m) => {
        const from = m as FromNative
        if (from?.t === 'ready') { clearTimeout(late); ready() } else if (from?.t === 'failed') { clearTimeout(late); failed(new Error(from.error)); child.kill() } else if (from?.t === 'message' && this.#running.get(id) === r) this.#emit({ id, type: 'message', data: from.data })
      })
      child.onExit((code) => {
        clearTimeout(late)
        const mine = this.#running.get(id) === r
        if (mine) this.#running.delete(id)
        over()
        failed(new Error(r.errors.trim() || `It ended with code ${code}`))
        // one that was asked to end is not told of: the plugin is off already
        if (mine && !r.stopping) this.#emit({ id, type: 'exit', code, error: r.errors.trim().split(/\r?\n/).slice(-6).join('\n') })
      })
    }).catch((e: unknown) => {
      if (this.#running.get(id) === r) this.#running.delete(id)
      r.stopping = true
      throw e
    })
  }
  send(id: string, data: unknown): void {
    const r = this.#running.get(id)
    if (!r || r.stopping) throw new Error('Its native part is not running')
    r.child.post({ t: 'message', data } satisfies ToNative)
  }
  /** Asks it to end, and ends it if it has not in three seconds. */
  async stop(id: string): Promise<void> {
    const r = this.#running.get(id)
    if (!r) return
    this.#running.delete(id)
    r.stopping = true
    const late = setTimeout(() => { r.child.kill() }, GRACE)
    try { r.child.post({ t: 'stop' } satisfies ToNative) } catch { r.child.kill() }
    await r.ended
    clearTimeout(late)
  }
  async stopAll(): Promise<void> { await Promise.all([...this.#running.keys()].map((id) => this.stop(id))) }
}

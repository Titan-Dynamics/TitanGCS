/**
 * Mapzen's height tiles are unpacked beside the services' own thread. That one hands out the map's pictures: a tilted view has a
 * hundred tiles of heights, of some milliseconds each, and no picture came before the last of them was done.
 */
import { existsSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { Worker } from 'node:worker_threads'
import { readHeights, type HeightTile } from '@tgcs/services/elevation/mapzen.ts'

/** as the Scripts tab's thread: a whole file, outside the archive (outputs/scripts.ts) */
function entry(): string {
  const built = join(import.meta.dirname.replace(/app\.asar(?=$|[\\/])/, 'app.asar.unpacked'), 'scripts', 'heights.mjs')
  return existsSync(built) ? built : join(import.meta.dirname, 'heights-worker.ts')
}
interface Answer { id: number; data?: Float32Array; error?: string }
interface Thread { worker: Worker; asked: Map<number, { png: Uint8Array; zoom: number; done(tile: HeightTile | undefined): void; fail(e: Error): void }> }

export class HeightThreads {
  readonly #threads: Thread[] = []
  readonly #most: number
  #next = 1
  constructor(most = Math.max(1, Math.min(3, availableParallelism() - 2))) {
    this.#most = most
  }
  /** By the thread with the least to do; a new one while all have some and there may be more. */
  readonly read = (png: Uint8Array, zoom: number): Promise<HeightTile | undefined> => {
    let thread = this.#threads.reduce<Thread | undefined>((a, b) => (a && a.asked.size <= b.asked.size ? a : b), undefined)
    if ((!thread || thread.asked.size > 0) && this.#threads.length < this.#most) thread = this.#start() ?? thread
    if (!thread) return readHeights(png, zoom)
    const id = this.#next++, { worker, asked } = thread
    return new Promise((done, fail) => {
      asked.set(id, { png, zoom, done, fail })
      worker.postMessage({ id, png, zoom })
    })
  }
  #start(): Thread | undefined {
    try {
      const worker = new Worker(entry(), { name: 'heights' }), thread: Thread = { worker, asked: new Map() }
      worker.on('message', ({ id, data, error }: Answer) => {
        const of = thread.asked.get(id)
        thread.asked.delete(id)
        if (error !== undefined) of?.fail(new Error(error))
        else of?.done(data && { data })
      })
      // one that can't run, or ends: what it was asked is done here, and so is the rest once none is left
      const gone = (e?: unknown) => {
        const at = this.#threads.indexOf(thread)
        if (at < 0) return
        this.#threads.splice(at, 1)
        if (e !== undefined) console.warn('A thread for heights ended', e)
        for (const { png, zoom, done, fail } of thread.asked.values()) readHeights(png, zoom).then(done, fail)
        thread.asked.clear()
      }
      worker.on('error', gone).on('exit', () => gone())
      // it keeps no process alive
      worker.unref()
      this.#threads.push(thread)
      return thread
    } catch (e) {
      console.warn('No thread for heights', e)
      return undefined
    }
  }
  async stop(): Promise<void> {
    await Promise.all(this.#threads.splice(0).map((t) => t.worker.terminate()))
  }
}

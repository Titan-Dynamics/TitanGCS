/** What the app has filled the disk with and a person can delete. Each kind is the app's own files alone: the folders have people's own too. */
import type { Progress } from '@tgcs/core/api/link.ts'
import type { StorageKind } from '@tgcs/core/api/services.ts'
import { stampTime } from '@tgcs/core/util/time.ts'
import { mkdir, open, readdir, rename, rm, rmdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative, resolve } from 'node:path'
import { forEachLimit, walk } from './files.ts'

const AT_ONCE = 16
const CELL = /^[NS]\d\d[EW]\d{3}\.hgt$/i
const TILE = /^[^/]+\/\d+\/\d+\/\d+\.(jpe?g|png)$/i
const SITL_LOG = /^[^/]+\/logs\/\d+\.bin$/i
const RECORDING = /\.(mp4|webm|png)$/i
/** a folder of one zoom's tiles */
const ZOOM = /^\d+$/
/** where what is being deleted waits, in the data folder: on the same disk, so that a folder is put there in no time */
export const GOING = '.deleting'
/** Other files have these endings too: how each begins as a log */
const BEGINS: Readonly<Record<string, string>> = { '.bin': '\xa3\x95', '.log': 'FMT', '.ulg': 'ULog' }

async function isLog(path: string): Promise<boolean> {
  const ending = extname(path).toLowerCase(), begins = BEGINS[ending]
  if (!begins) return ending === '.tlog' || ending === '.rlog'
  const file = await open(path, 'r').catch(() => undefined)
  if (!file) return false
  try {
    const head = Buffer.alloc(begins.length)
    await file.read(head, 0, head.length, 0)
    return head.toString('latin1') === begins
  } catch {
    return false
  } finally {
    await file.close()
  }
}
/** The folders under one that have nothing in them, or only such. */
async function removeEmpty(dir: string): Promise<void> {
  const inside = await readdir(dir, { withFileTypes: true }).catch(() => [])
  await Promise.all(inside.filter((e) => e.isDirectory()).map(async (e) => {
    const path = join(dir, e.name)
    await removeEmpty(path)
    // one that still has something in it stays
    await rmdir(path).catch(() => undefined)
  }))
}

export interface StorageOptions {
  dataDir: string
  logDir: string
  /** files that are being written */
  busy: () => string[]
  /** moves a folder; the system's own but in a test */
  move?: (from: string, to: string) => Promise<void>
}
export class Storage {
  readonly #o: StorageOptions
  /** what each kind took when it was last measured */
  readonly #sizes = new Map<StorageKind, number>()
  /** done once what was put aside is deleted */
  emptied: Promise<void> = Promise.resolve()
  constructor(o: StorageOptions) {
    this.#o = o
    // what an app that was closed meanwhile left
    this.#empty()
  }
  #empty(): void {
    this.emptied = this.emptied.then(() => rm(join(this.#o.dataDir, GOING), { recursive: true, force: true, maxRetries: 3 })).catch(() => undefined)
  }
  /**
   * The folders of the map's tiles, each of one zoom of one map, put aside: that takes no time, whatever is in them, and they
   * are deleted afterwards, while nobody waits. One file after the other, a few gigabytes took minutes. By the maintainer, as
   * fast as the terrain goes. Returns those that could not be moved, with a file of theirs in use: they go the slow way.
   */
  async #aside(): Promise<string[]> {
    const dir = join(this.#o.dataDir, 'tiles'), to = join(this.#o.dataDir, GOING, `${Date.now()}`), stuck: string[] = [], move = this.#o.move ?? rename
    let n = 0
    for (const map of await readdir(dir, { withFileTypes: true }).catch(() => [])) {
      if (!map.isDirectory()) continue
      for (const zoom of await readdir(join(dir, map.name), { withFileTypes: true }).catch(() => [])) {
        if (!zoom.isDirectory() || !ZOOM.test(zoom.name)) continue
        const from = join(dir, map.name, zoom.name)
        await mkdir(to, { recursive: true }).then(() => move(from, join(to, `${n++}`))).catch(() => stuck.push(from))
      }
    }
    this.#empty()
    return stuck
  }

  async *#files(kind: StorageKind): AsyncGenerator<string> {
    const { logDir } = this.#o
    switch (kind) {
      // the folder of a person's own GeoTIFF and DTED files too
      case 'terrain': return yield* this.#named(join(this.#o.dataDir, 'srtm'), (name) => CELL.test(name))
      case 'tiles': return yield* this.#under('tiles', TILE)
      case 'sitl': return yield* this.#under('sitl', SITL_LOG)
      case 'recordings': return yield* this.#named(logDir, (name) => RECORDING.test(name) && stampTime(name) !== undefined)
      case 'logs': {
        const logs = new Set<string>(), others: string[] = []
        for await (const path of walk(logDir)) {
          if (await isLog(path)) logs.add(path)
          else others.push(path)
        }
        yield* logs
        // and what was made of one, "00.tlog.jpg"
        for (const path of others) if (logs.has(path.slice(0, -extname(path).length))) yield path
      }
    }
  }
  async *#named(dir: string, wanted: (name: string) => boolean): AsyncGenerator<string> {
    for (const e of await readdir(dir, { withFileTypes: true }).catch(() => [])) if (e.isFile() && wanted(e.name)) yield join(dir, e.name)
  }
  async *#under(folder: string, wanted: RegExp): AsyncGenerator<string> {
    const dir = join(this.#o.dataDir, folder)
    for await (const path of walk(dir)) if (wanted.test(relative(dir, path).replaceAll('\\', '/'))) yield path
  }

  async size(kind: StorageKind, signal: AbortSignal): Promise<{ bytes: number }> {
    let bytes = 0
    await forEachLimit(this.#files(kind), AT_ONCE, async (path) => {
      const s = await stat(path).catch(() => undefined)
      bytes += s?.size ?? 0
    }, signal)
    signal.throwIfAborted()
    this.#sizes.set(kind, bytes)
    return { bytes }
  }

  /** `keep`: more files that are being written, by another process: Windows too deletes one that is open. */
  async clear(kind: StorageKind, keep: string[], signal: AbortSignal, progress: (p: Progress) => void): Promise<{ freed: number; left: number }> {
    const held = new Set([...keep, ...this.#o.busy()].flatMap((path) => {
      const whole = resolve(path)
      // a .tlog is written with its .rlog
      return extname(whole).toLowerCase() === '.tlog' ? [whole, join(whole, '..', `${basename(whole).slice(0, -5)}.rlog`)] : [whole]
    }))
    let freed = 0, left = 0, deleted = 0
    if (kind === 'tiles') {
      // what they took, as it was last measured: nothing of what is put aside is looked at
      const all = this.#sizes.get(kind) ?? (await this.size(kind, signal)).bytes, stuck = await this.#aside()
      this.#sizes.delete(kind)
      // what is left is of the folders that stayed, and is deleted and counted as before; the rest was all of it
      let rest = 0
      for (const from of stuck) for await (const path of walk(from)) rest += (await stat(path).catch(() => undefined))?.size ?? 0
      freed = Math.max(0, all - rest)
    }
    await forEachLimit(this.#files(kind), AT_ONCE, async (path) => {
      if (held.has(resolve(path))) return void left++
      try {
        const { size } = await stat(path)
        await rm(path)
        freed += size
        if (++deleted % 200 === 0) progress({ percent: -1, text: `Deleted ${deleted} files` })
      } catch { left++ }
    }, signal)
    // a map has a folder for each row of its tiles
    if (kind === 'tiles' && !signal.aborted) await removeEmpty(join(this.#o.dataDir, 'tiles'))
    return { freed, left }
  }
}

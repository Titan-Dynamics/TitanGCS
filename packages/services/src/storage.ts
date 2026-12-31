/** What the app has filled the disk with and a person can delete. Each kind is the app's own files alone: the folders have people's own too. */
import type { Progress } from '@tgcs/core/api/link.ts'
import type { StorageKind } from '@tgcs/core/api/services.ts'
import { stampTime } from '@tgcs/core/util/time.ts'
import { open, readdir, rm, rmdir, stat } from 'node:fs/promises'
import { basename, extname, join, relative, resolve } from 'node:path'
import { forEachLimit, walk } from './files.ts'

const AT_ONCE = 16
const CELL = /^[NS]\d\d[EW]\d{3}\.hgt$/i
const TILE = /^[^/]+\/\d+\/\d+\/\d+\.(jpe?g|png)$/i
const SITL_LOG = /^[^/]+\/logs\/\d+\.bin$/i
const RECORDING = /\.(mp4|webm|png)$/i
/** Other programs have files with these endings, and the log folder is any that was picked: how each begins as a log */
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
}
export class Storage {
  readonly #o: StorageOptions
  constructor(o: StorageOptions) {
    this.#o = o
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

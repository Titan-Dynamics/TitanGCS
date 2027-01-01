/** Ground height at a point: GeoTIFF, DTED, then SRTM or Mapzen's tiles, as is chosen, downloading what it lacks. */
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stat } from 'node:fs/promises'
import type { ElevationSource, MapArea } from '@tgcs/core/api/services.ts'
import { MAX_LATITUDE } from '@tgcs/core/util/mercator.ts'
import { forEachLimit, walk } from '../files.ts'
import { BLOCK, openGeoTiff, readBlock, type GeoFile } from '../geotiff.ts'
import type { Fetch } from '../http.ts'
import { covers, findDted, readDted, sampleDted, type DtedFile, type DtedGrid } from './dted.ts'
import { FINEST, heightAt, readHeights, spotAt, type HeightTile } from './mapzen.ts'
import { ascName, bilinear, cellName, parseAsc, parseHgt, sampleAsc, sampleCell, sampleGrid, SrtmDownloads, type AscGrid, type Grid } from './srtm.ts'

/** A 1 arc second cell is 26 MB */
const MEMORY = 256 * 1024 * 1024
const CELLS_AT_ONCE = 4
/** after a download fails */
const RETRY_MS = 30_000
/** a cell that isn't on disk is not looked for again this long */
const ABSENT_MS = 2000
/** points far apart are read from coarser tiles of Mapzen's, so that no more than these are fetched for them */
const MOST_TILES = 64

export interface Altitude { alt: number; source: 'SRTM' | 'ASCII' | 'DTED' | 'GeoTIFF' | 'Ocean' | 'Mapzen' }
type Sized = { data: { byteLength: number } }

/** Loaded grids, the least recently used dropped once they pass the limit. Loads of the same one are shared. */
class Grids {
  readonly #limit: number
  readonly #held = new Map<string, { load: Promise<Sized | undefined>; bytes: number }>()
  constructor(limit: number) {
    this.#limit = limit
  }
  get<T extends Sized>(key: string, load: () => Promise<T | undefined>): Promise<T | undefined> {
    const was = this.#held.get(key)
    if (was) {
      this.#held.delete(key)
      this.#held.set(key, was)
      return was.load as Promise<T | undefined>
    }
    const entry = { load: load(), bytes: 0 }
    this.#held.set(key, entry)
    entry.load.then((g) => {
      entry.bytes = g?.data.byteLength ?? 0
      let total = [...this.#held.values()].reduce((n, e) => n + e.bytes, 0)
      for (const [k, e] of this.#held) {
        if (total <= this.#limit) break
        if (e === entry || !e.bytes) continue
        this.#held.delete(k)
        total -= e.bytes
      }
    }, () => this.#held.delete(key))
    return entry.load as Promise<T | undefined>
  }
  /** It is here, and not on its way. */
  has(key: string): boolean {
    return (this.#held.get(key)?.bytes ?? 0) > 0
  }
  drop(key: string): void {
    this.#held.delete(key)
  }
  get keys(): string[] {
    return [...this.#held.keys()]
  }
}

export class Elevation {
  /** nothing is downloaded */
  cacheOnly = false
  /** where the heights come from that no file of the person's own has: SRTM for the terrain vehicles are sent (linkhost/host.ts), and what is set for the rest */
  source: ElevationSource = 'SRTM'
  readonly grids: Grids
  readonly #dir: string
  readonly #downloads: SrtmDownloads
  readonly #getting = new Map<string, Promise<'file' | 'ocean' | 'missing'>>()
  readonly #failed = new Map<string, number>()
  /** until when a cell is known not to be on disk. A grid over one asks for thousands of points: two files looked for at each took seconds a tile. */
  readonly #absent = new Map<string, number>()
  /** a tile of Mapzen's, as a PNG; and those on their way */
  readonly #tile: ((z: number, x: number, y: number) => Promise<Uint8Array | null>) | undefined
  readonly #coming = new Set<string>()
  readonly #read: typeof readHeights
  #folders: string[] = []
  #dted: Promise<DtedFile[]> | undefined
  #tiffs: Promise<{ files: GeoFile[]; skipped: { path: string; why: string }[] }> | undefined

  constructor(dir: string, fetch: Fetch, signal: AbortSignal, o: { gap?: number; memory?: number; tile?: (z: number, x: number, y: number) => Promise<Uint8Array | null>; read?: typeof readHeights } = {}) {
    this.#dir = dir
    this.#tile = o.tile
    this.#read = o.read ?? readHeights
    this.grids = new Grids(o.memory ?? MEMORY)
    this.#downloads = new SrtmDownloads(dir, fetch, signal, o.gap)
  }

  /** More folders with DTED files, besides the elevation folder itself. TP DTED.AddCustomDirectory. */
  set folders(folders: string[]) {
    const same = folders.join('\n') === this.#folders.join('\n')
    this.#folders = folders
    this.#dted = undefined
    // reading every GeoTIFF's header takes a while, and any setting that changes comes through here
    if (same) return
    void this.rescan()
  }
  /** Looks for GeoTIFF and DTED files again. TP does so when it starts. */
  rescan(signal?: AbortSignal, progress?: (done: number, file: string) => void): ReturnType<Elevation['geotiffs']> {
    const old = this.#tiffs
    this.#dted = undefined
    void old?.then((o) => o.files.forEach((f) => f.close()))
    return (this.#tiffs = this.#scan(signal, progress))
  }
  /** The GeoTIFF files in the elevation folder and the user's own, the finest first. */
  geotiffs(): Promise<{ files: GeoFile[]; skipped: { path: string; why: string }[] }> {
    return (this.#tiffs ??= this.#scan())
  }
  async #scan(signal?: AbortSignal, progress?: (done: number, file: string) => void) {
    const paths = new Set<string>()
    for (const folder of [this.#dir, ...this.#folders]) {
      for await (const path of walk(folder)) if (/\.tiff?$/i.test(path)) paths.add(path)
    }
    const files: GeoFile[] = []
    const skipped: { path: string; why: string }[] = []
    let done = 0
    await forEachLimit(paths, 4, async (path) => {
      try {
        files.push(await openGeoTiff(path))
      } catch (e) {
        skipped.push({ path, why: e instanceof Error ? e.message : String(e) })
      }
      progress?.(++done, path)
    }, signal)
    files.sort((a, b) => a.resolution - b.resolution)
    return { files, skipped }
  }
  async #geotiff(lat: number, lng: number): Promise<number | null> {
    for (const f of (await this.geotiffs()).files) {
      if (f.kind !== 'elevation' || lng < f.area.west || lng > f.area.east || lat < f.area.south || lat > f.area.north) continue
      const [col, row] = f.toPixel(lng, lat)
      // heights belong to the middle of a pixel; the half pixel about the edge takes the edge's
      if (!(col >= 0 && row >= 0 && col <= f.width && row <= f.height)) continue
      const x = Math.min(Math.max(col - 0.5, 0), f.width - 1)
      const y = Math.min(Math.max(row - 0.5, 0), f.height - 1)
      const x0 = Math.min(Math.floor(x), Math.max(f.width - 2, 0))
      const y0 = Math.min(Math.floor(y), Math.max(f.height - 2, 0))
      const bx = Math.floor(x0 / BLOCK)
      const by = Math.floor(y0 / BLOCK)
      const block = await this.grids.get(`${f.path}#${bx},${by}`, () => readBlock(f, bx, by)).catch(() => undefined)
      if (!block) continue
      const at = (c: number, r: number) => block.data[(Math.min(r, f.height - 1) - by * BLOCK) * block.width + Math.min(c, f.width - 1) - bx * BLOCK]!
      const alt = bilinear(at(x0, y0), at(x0 + 1, y0), at(x0, y0 + 1), at(x0 + 1, y0 + 1), x - x0, y - y0, Number.isNaN)
      if (alt !== null) return alt
    }
    return null
  }

  /** The one-degree cells of an area that have no heights on disk. Those known to be sea are not among them. */
  async missing(area: MapArea, limit = 400): Promise<{ name: string; area: MapArea }[]> {
    const out: { name: string; area: MapArea }[] = []
    const dted = await (this.#dted ??= findDted([this.#dir, ...this.#folders]))
    const { files } = await this.geotiffs()
    for (let south = Math.floor(area.south); south < area.north; south++) {
      for (let west = Math.floor(area.west); west < area.east; west++) {
        const name = cellName(south, west)
        if (!name || this.#downloads.isOcean(name)) continue
        const part = { west: Math.max(west, area.west), south: Math.max(south, area.south), east: Math.min(west + 1, area.east), north: Math.min(south + 1, area.north) }
        const within = (a: MapArea) => a.west <= part.west && a.east >= part.east && a.south <= part.south && a.north >= part.north
        if (files.some((f) => f.kind === 'elevation' && within(f.area))) continue
        if (dted.some((d) => covers(d, part.south, part.west) && covers(d, part.north, part.east))) continue
        const there = (file: string) => stat(join(this.#dir, file)).then((s) => s.size > 0, () => false)
        if ((await there(name)) || (await there(ascName(south + 0.5, west + 0.5)))) continue
        out.push({ name: name.replace('.hgt', ''), area: { west, south, east: west + 1, north: south + 1 } })
        if (out.length >= limit) return out
      }
    }
    return out
  }

  /** A few cells at a time: a long route has more of them than fit in memory, and another call's download waits for no more than those. */
  async at(points: { lat: number; lng: number }[], from = this.source): Promise<(number | null)[]> {
    const heights = points.map((): number | null => null)
    let zoom = FINEST
    if (from !== 'SRTM') while (zoom > 0 && tilesUnder(points, zoom) > MOST_TILES) zoom--
    const cells = new Map<string | undefined, number[]>()
    points.forEach((p, i) => {
      const name = cellName(p.lat, p.lng), cell = cells.get(name)
      if (cell) cell.push(i)
      else cells.set(name, [i])
    })
    await forEachLimit(cells.values(), CELLS_AT_ONCE, async (cell) => {
      await Promise.all(cell.map(async (i) => { heights[i] = (await this.altitude(points[i]!.lat, points[i]!.lng, 'now', { zoom, from }))?.alt ?? null }))
    })
    return heights
  }

  /** whether cells are being downloaded, or will be tried again */
  get fetching(): boolean {
    return !this.cacheOnly && this.#getting.size + this.#failed.size + this.#coming.size > 0
  }

  /**
   * Mapzen's tiles of an area at a zoom, all at once: `altitude` has them then. False where one could not be fetched, which is
   * tried again after a while. `of`: another source than the one chosen.
   */
  async prepare(area: MapArea, zoom: number, of: ElevationSource = this.source): Promise<boolean> {
    if (of === 'SRTM' || !this.#tile) return true
    const n = 2 ** zoom, limit = (lat: number) => Math.min(Math.max(lat, -MAX_LATITUDE), MAX_LATITUDE)
    const from = spotAt(limit(area.north), area.west, zoom), to = spotAt(limit(area.south), area.east, zoom)
    const wide = area.east - area.west >= 360 ? n : ((to.x - from.x + n) % n) + 1, coming: Promise<unknown>[] = [], keys: string[] = []
    for (let y = from.y; y <= to.y; y++) {
      for (let i = 0; i < wide; i++) {
        const x = (from.x + i) % n, key = tileKey(zoom, x, y)
        keys.push(key)
        if (!this.#gone(key)) coming.push(this.#heights(zoom, x, y))
      }
    }
    await Promise.all(coming)
    return this.cacheOnly || !keys.some((key) => this.#failed.has(key))
  }
  /** Whether a tile of Mapzen's is known not to be had for now. */
  #gone(key: string): boolean {
    return Math.max(this.#failed.get(key) ?? 0, this.#absent.get(key) ?? 0) > Date.now()
  }
  #heights(zoom: number, x: number, y: number): Promise<HeightTile | undefined> {
    const key = tileKey(zoom, x, y)
    return this.grids.get<HeightTile>(key, async () => {
      this.#coming.add(key)
      try {
        const png = await this.#tile!(zoom, x, y), tile = png ? await this.#read(png, zoom) : undefined
        this.#failed.delete(key)
        if (!tile) this.#absent.set(key, Date.now() + ABSENT_MS)
        return tile
      } catch {
        this.#failed.set(key, Date.now() + RETRY_MS)
        return undefined
      } finally {
        this.#coming.delete(key)
      }
    }).then((tile) => {
      if (!tile) this.grids.drop(key)
      return tile
    })
  }
  /** What Mapzen's tiles have, the sea with its floor; null while that is on its way, and undefined where it isn't to be had. */
  async #mapzen(lat: number, lng: number, fetch: 'now' | 'later' | 'never', zoom: number): Promise<number | null | undefined> {
    if (!this.#tile || Math.abs(lat) > MAX_LATITUDE) return undefined
    const { x, y, px, py } = spotAt(lat, lng, zoom), key = tileKey(zoom, x, y)
    if (this.#gone(key)) return undefined
    if (fetch !== 'now' && !this.grids.has(key)) {
      if (fetch === 'never') return undefined
      void this.#heights(zoom, x, y)
      return null
    }
    const tile = await this.#heights(zoom, x, y), alt = tile && heightAt(tile, px, py)
    return Number.isNaN(alt) ? undefined : alt
  }

  /** Whether the person has a file of their own of some of an area. */
  async #hasOwn(a: MapArea): Promise<boolean> {
    const over = (west: number, south: number, east: number, north: number) => west <= a.east && east >= a.west && south <= a.north && north >= a.south
    return (await this.geotiffs()).files.some((f) => f.kind === 'elevation' && over(f.area.west, f.area.south, f.area.east, f.area.north)) ||
      (await (this.#dted ??= findDted([this.#dir, ...this.#folders]))).some((d) => over(d.west, d.south, d.west + (d.columns - 1) * d.dx, d.south + (d.rows - 1) * d.dy))
  }
  /**
   * What `altitude` has for each of `lats` by `lngs`, as a map's tile asks: a file of heights at a time and not a place at a time,
   * which took 30 ms for each tile that was there already, while the map's pictures waited for this thread. NaN is the sea, or not
   * known; `unknown`: some are on their way, or not to be had. Mapzen's tiles are those `prepare` had fetched. `own`: the person's
   * files come first; `low`: SRTM says what is sea of what lies under its level, else all of it is; `cells`: SRTM stands in where
   * Mapzen has none.
   */
  async grid(lats: Float64Array, lngs: Float64Array, fetch: 'later' | 'never', { zoom, from, own = true, low = true, cells = true }: { zoom: number; from: 'SRTM' | 'Mapzen'; own?: boolean; low?: boolean; cells?: boolean }): Promise<{ heights: Float32Array; unknown: boolean }> {
    const rows = lats.length, columns = lngs.length, heights = new Float32Array(rows * columns).fill(NaN)
    // of each place: 0 it is settled, 1 nothing is known, 2 it lies under the sea's level, by Mapzen's
    const open = new Uint8Array(rows * columns).fill(1)
    let unknown = false
    if (own && await this.#hasOwn({ west: Math.min(lngs[0]!, lngs.at(-1)!), east: Math.max(lngs[0]!, lngs.at(-1)!), south: Math.min(lats[0]!, lats.at(-1)!), north: Math.max(lats[0]!, lats.at(-1)!) })) {
      for (let i = 0; i < open.length; i++) {
        const mine = await this.own(lats[Math.floor(i / columns)]!, lngs[i % columns]!)
        if (!mine) continue
        heights[i] = mine.alt
        open[i] = 0
      }
    }
    if (from === 'Mapzen' && this.#tile) {
      const across = Array.from(lngs, (lng) => spotAt(0, lng, zoom)), down = Array.from(lats, (lat) => (Math.abs(lat) > MAX_LATITUDE ? undefined : spotAt(lat, 0, zoom)))
      for (const [r1, r2] of runs(rows, (r) => down[r]?.y ?? -1)) {
        if (!down[r1]) continue
        for (const [c1, c2] of runs(columns, (c) => across[c]!.x)) {
          const x = across[c1]!.x, y = down[r1].y, tile = this.#gone(tileKey(zoom, x, y)) ? undefined : await this.#heights(zoom, x, y)
          if (!tile) continue
          for (let r = r1; r < r2; r++) {
            const py = down[r]!.py
            for (let c = c1; c < c2; c++) {
              const i = r * columns + c
              if (!open[i]) continue
              const alt = heightAt(tile, across[c]!.px, py)
              if (alt > 0 || (low && alt === 0)) { heights[i] = alt; open[i] = 0 } else if (alt <= 0) { heights[i] = low ? alt : NaN; open[i] = low ? 2 : 0 }
            }
          }
        }
      }
    }
    if (from === 'Mapzen' && !cells) return { heights, unknown: open.includes(1) }
    for (const [r1, r2] of runs(rows, (r) => Math.floor(lats[r]!))) {
      for (const [c1, c2] of runs(columns, (c) => Math.floor(lngs[c]!))) {
        let any = false
        for (let r = r1; r < r2 && !any; r++) any = open.subarray(r * columns + c1, r * columns + c2).some((v) => v !== 0)
        if (!any) continue
        // null: not known; NaN in it: not known there
        const found = await this.#cellOf(lats.subarray(r1, r2), lngs.subarray(c1, c2), fetch)
        for (let r = r1; r < r2; r++) {
          for (let c = c1; c < c2; c++) {
            const i = r * columns + c
            if (!open[i]) continue
            const v = found === 'sea' ? 0 : found?.[(r - r1) * (c2 - c1) + c - c1] ?? NaN
            if (Number.isNaN(v)) { heights[i] = NaN; unknown = true } else if (found === 'sea') heights[i] = NaN
            else heights[i] = open[i] === 1 ? v : v < 0 ? Math.max(heights[i]!, v) : NaN
          }
        }
      }
    }
    return { heights, unknown }
  }
  /** SRTM's heights of places that are all in one cell; 'sea' where it has no cell, undefined while that is not known, or its file is not here. */
  async #cellOf(lats: Float64Array, lngs: Float64Array, fetch: 'later' | 'never'): Promise<Float32Array | 'sea' | undefined> {
    const name = cellName(lats[0]!, lngs[0]!)
    if (!name) return undefined
    if (this.#downloads.isOcean(name)) return 'sea'
    if (!((this.#absent.get(name) ?? 0) > Date.now())) {
      const cell = await this.#cell(name)
      if (cell) return sampleCell(cell, lats, lngs)
      const out = new Float32Array(lats.length * lngs.length).fill(NaN)
      let any = false
      // five degrees wide: its corners say all there are
      for (const file of new Set([lats[0]!, lats.at(-1)!].flatMap((lat) => [lngs[0]!, lngs.at(-1)!].map((lng) => ascName(lat, lng))))) {
        const asc = await this.#asc(file)
        if (!asc) continue
        any = true
        for (let i = 0; i < out.length; i++) {
          const lat = lats[Math.floor(i / lngs.length)]!, lng = lngs[i % lngs.length]!
          if (ascName(lat, lng) === file) out[i] = sampleAsc(asc, lat, lng) ?? NaN
        }
      }
      if (any) return out
      this.#absent.set(name, Date.now() + ABSENT_MS)
    }
    if (fetch === 'later' && !this.cacheOnly && !((this.#failed.get(name) ?? 0) > Date.now())) void this.#download(name)
    return undefined
  }
  async #asc(file: string): Promise<AscGrid | undefined> {
    const asc = await this.grids.get<AscGrid>(file, async () => {
      const text = await readFile(join(this.#dir, file), 'latin1').catch(() => undefined)
      return text === undefined ? undefined : parseAsc(text)
    })
    if (!asc) this.grids.drop(file)
    return asc
  }

  /** What the person's own files have of a place, which come before any source. */
  async own(lat: number, lng: number): Promise<Altitude | undefined> {
    const fine = await this.#geotiff(lat, lng)
    if (fine !== null) return { alt: fine, source: 'GeoTIFF' }
    for (const file of await (this.#dted ??= findDted([this.#dir, ...this.#folders]))) {
      if (!covers(file, lat, lng)) continue
      const grid = await this.grids.get<DtedGrid>(file.path, () => readDted(file).catch(() => undefined))
      const alt = grid && sampleDted(grid, lat, lng)
      if (alt !== null && alt !== undefined) return { alt, source: 'DTED' }
    }
    return undefined
  }

  /**
   * `fetch` is about a cell that isn't here: wait for its download, let it come while the answer is null, or leave it. `zoom`:
   * of the tile to read, where the heights are Mapzen's. `from`: another source than the one chosen. `low` and `cells` as `grid`'s.
   */
  async altitude(lat: number, lng: number, fetch: 'now' | 'later' | 'never' = 'now', { zoom = FINEST, from = this.source, low = true, cells = true }: { zoom?: number; from?: ElevationSource; low?: boolean; cells?: boolean } = {}): Promise<Altitude | null> {
    const name = cellName(lat, lng)
    if (!name) return null
    if (from === 'Fused') {
      const srtm = await this.altitude(lat, lng, fetch, { from: 'SRTM' })
      if (srtm && srtm.source !== 'Ocean') return srtm
      // SRTM takes for sea all it has no cell of, as the land north of 60 degrees
      const alt = await this.#mapzen(lat, lng, fetch, zoom)
      return alt !== null && alt !== undefined && alt > 0 ? { alt, source: 'Mapzen' } : srtm
    }
    const own = await this.own(lat, lng)
    if (own) return own
    if (from === 'Mapzen') {
      const alt = await this.#mapzen(lat, lng, fetch, zoom)
      if (alt === null) return null
      if (alt !== undefined) {
        if (alt >= 0) return { alt, source: 'Mapzen' }
        if (!low) return { alt: 0, source: 'Ocean' }
        // The sea, or land that lies lower, which SRTM tells apart: its own heights by the shore, some of them false, are not taken
        const srtm = await this.altitude(lat, lng, fetch, { from: 'SRTM' })
        return srtm && { alt: srtm.alt < 0 ? Math.max(alt, srtm.alt) : 0, source: srtm.alt < 0 ? 'Mapzen' : 'Ocean' }
      }
    }
    if (!cells) return null
    if (this.#downloads.isOcean(name)) return { alt: 0, source: 'Ocean' }
    if (!((this.#absent.get(name) ?? 0) > Date.now())) {
      const cell = await this.#cell(name)
      if (cell) return found(sampleGrid(cell, lat, lng), 'SRTM')
      const asc = await this.#asc(ascName(lat, lng))
      if (asc) return found(sampleAsc(asc, lat, lng), 'ASCII')
      this.#absent.set(name, Date.now() + ABSENT_MS)
    }

    if (fetch === 'never' || this.cacheOnly || (this.#failed.get(name) ?? 0) > Date.now()) return null
    const coming = this.#download(name)
    if (fetch === 'later') return null
    const got = await coming
    if (got === 'ocean') return { alt: 0, source: 'Ocean' }
    if (got === 'missing') return null
    const fresh = await this.#cell(name)
    return fresh ? found(sampleGrid(fresh, lat, lng), 'SRTM') : null
  }

  /** The cell on disk. One that can't be used stays known as such, so that its 26 MB are not read for every point. */
  async #cell(name: string): Promise<Grid | undefined> {
    const loaded = await this.grids.get<Grid | { size: 0; data: Int16Array }>(name, async () => {
      const file = await readFile(join(this.#dir, name)).catch((e: NodeJS.ErrnoException) => {
        if (e.code === 'ENOENT') return undefined
        throw e
      })
      return file && (parseHgt(file) ?? { size: 0, data: new Int16Array() })
    }).catch(() => undefined)
    if (!loaded) this.grids.drop(name)
    return loaded?.size ? loaded : undefined
  }

  #download(name: string): Promise<'file' | 'ocean' | 'missing'> {
    let getting = this.#getting.get(name)
    if (!getting) {
      getting = this.#downloads.get(name).catch(() => 'missing' as const).then((r) => {
        if (r === 'missing') this.#failed.set(name, Date.now() + RETRY_MS)
        else this.#failed.delete(name)
        // here, once: every point that waited reading its 26 MB again took gigabytes
        this.grids.drop(name)
        this.#absent.delete(name)
        return r
      }).finally(() => this.#getting.delete(name))
      this.#getting.set(name, getting)
    }
    return getting
  }
}

/** Stretches of 0 to n that have the same of `of`, each from its first to after its last. */
function runs(n: number, of: (i: number) => number): [number, number][] {
  const out: [number, number][] = []
  for (let i = 0; i < n; i++) {
    if (i === 0 || of(i) !== of(i - 1)) out.push([i, i])
    out.at(-1)![1] = i + 1
  }
  return out
}
const tileKey = (zoom: number, x: number, y: number): string => `mapzen/${zoom}/${x}/${y}`
function tilesUnder(points: { lat: number; lng: number }[], zoom: number): number {
  const seen = new Set<string>()
  for (const p of points) {
    const { x, y } = spotAt(p.lat, p.lng, zoom)
    seen.add(tileKey(zoom, x, y))
    if (seen.size > MOST_TILES) break
  }
  return seen.size
}
const found = (alt: number | null, source: Altitude['source']): Altitude | null => (alt === null ? null : { alt, source })

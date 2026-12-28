import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat } from 'three'

/** the clouds' points each way, and how far apart they are at most, in meters: far off they lie flat */
const CLOUDS = 33, APART = 2000
/** how many places are looked up at most in one frame, so that none is held up */
const PER_FRAME = 60
const KEPT = 20_000

/** The highest around each point, and that smoothed: no lower than the point itself, and without steps. */
export function draped(heights: ArrayLike<number>, n: number): Float32Array {
  const at = (from: ArrayLike<number>, i: number, j: number) => from[Math.min(n - 1, Math.max(0, j)) * n + Math.min(n - 1, Math.max(0, i))]!
  const around = (from: ArrayLike<number>, much: (nine: number[]) => number) => Float32Array.from({ length: n * n }, (_, k) =>
    much([-1, 0, 1].flatMap((b) => [-1, 0, 1].map((a) => at(from, k % n + a, Math.floor(k / n) + b)))))
  return around(around(heights, (v) => Math.max(...v)), (v) => v.reduce((a, b) => a + b) / 9)
}

/**
 * The ground around a place, for what is drawn over it. Its points stand still over the world, so that this does too as the map
 * moves: with points that went with the map each reading of them was another ground, and the clouds' shadows jumped on every hill.
 * It is the ground as it is, or as the clouds rise over it (`draped`): one flat layer of them would be cut off along every hill.
 */
export class Relief {
  readonly #points: number
  readonly #apart: number
  readonly #shaped: boolean
  readonly #known = new Map<string, number>()
  /** where it is 0, as the sea is and all whose tile isn't there yet: asked again after each tile */
  readonly #flat = new Set<string>()
  readonly #map: GlMap
  readonly #came = (e: { tile?: unknown }) => { if (e.tile && this.#flat.size) { this.#flat.clear(); this.#whole = false } }
  readonly #pixels: Uint16Array<ArrayBuffer>
  readonly texture: DataTexture
  #heights: Float32Array
  /** the place that was asked for last, and whether all of it was there */
  #wanted = ''
  #whole = false
  /** it is of other heights now than those that are laid out */
  #newer = false
  #at = ''
  #left = 0
  #top = 0
  #step = 1
  constructor(map: GlMap, clouds = true, points = CLOUDS) {
    this.#map = map
    this.#points = points
    this.#shaped = clouds
    this.#apart = clouds ? APART : Infinity
    this.#pixels = new Uint16Array(points * points)
    this.#heights = new Float32Array(points * points)
    this.texture = new DataTexture(this.#pixels, points, points, RedFormat, HalfFloatType)
    map.on('sourcedata', this.#came)
    this.texture.magFilter = this.texture.minFilter = LinearFilter
  }
  /** Brings it to a place of the world, `reach` each way; true while there is more to look up. What it had stays until all of it is there. */
  update(x: number, y: number, reach: number, meter: number): boolean {
    const n = this.#points, step = 2 ** Math.ceil(Math.log2(Math.min(reach / ((n - 1) / 2), this.#apart * meter)))
    const i0 = Math.round(x / step) - (n - 1) / 2, j0 = Math.round(y / step) - (n - 1) / 2, at = `${step}:${i0}:${j0}`
    if (this.#whole && at === this.#wanted) return false
    this.#wanted = at
    let left = PER_FRAME, missing = false
    if (at !== this.#at) this.#newer = true
    const heights = Float32Array.from({ length: n * n }, (_, k) => {
      const i = i0 + k % n, j = j0 + Math.floor(k / n), key = `${step}:${i}:${j}`
      const have = this.#known.get(key)
      if (have !== undefined) return have
      if (this.#flat.has(key)) return 0
      if (left <= 0) { missing = true; return 0 }
      left--
      const p = new MercatorCoordinate(i * step, j * step), height = p.y > 0 && p.y < 1 ? this.#map.queryTerrainElevation(p.toLngLat().wrap()) : 0
      if (!height) { this.#flat.add(key); return 0 }
      this.#newer = true
      this.#known.set(key, height)
      return height
    })
    if (this.#known.size > KEPT) this.#known.clear()
    if (this.#flat.size > KEPT) this.#flat.clear()
    this.#whole = !missing
    if (this.#newer && !missing) {
      this.#newer = false
      this.#at = at
      ;[this.#left, this.#top, this.#step] = [i0 * step, j0 * step, step]
      this.#heights = this.#shaped ? draped(heights, n) : heights
      this.#heights.forEach((h, k) => { this.#pixels[k] = DataUtils.toHalfFloat(Math.max(0, h)) })
      this.texture.needsUpdate = true
    }
    return missing
  }
  dispose(): void {
    this.#map.off('sourcedata', this.#came)
    this.texture.dispose()
  }
  /** How high the ground counts at a place, in meters over the sea. */
  over(x: number, y: number): number {
    const n = this.#points, i = Math.round((x - this.#left) / this.#step), j = Math.round((y - this.#top) / this.#step)
    return i < 0 || j < 0 || i >= n || j >= n ? 0 : this.#heights[j * n + i]!
  }
  /** Where it lies on a plane whose middle is at x and y, 1 of which is `unit` of the world. */
  place(x: number, y: number, unit: number): [number, number, number] {
    const span = this.#step * this.#points
    return [(x - this.#left + this.#step / 2) / span, (y - this.#top + this.#step / 2) / span, unit / span]
  }
}

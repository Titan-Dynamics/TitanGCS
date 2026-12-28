import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { DataTexture, DataUtils, HalfFloatType, LinearFilter, RedFormat } from 'three'

/** points each way, and how far apart they are at most, in meters: far off the clouds lie flat */
export const POINTS = 33
const APART = 2000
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
 * The ground under the clouds, that they rise over: one flat layer would be cut off along every hill. Its points stand still over
 * the world, so that the clouds do too as the map moves.
 */
export class Relief {
  readonly #known = new Map<string, number>()
  /** where it is 0, as the sea is and all whose tile isn't there yet: asked again after each tile */
  readonly #flat = new Set<string>()
  readonly #map: GlMap
  readonly #came = (e: { tile?: unknown }) => { if (e.tile) this.#flat.clear() }
  readonly #pixels = new Uint16Array(POINTS * POINTS)
  readonly texture = new DataTexture(this.#pixels, POINTS, POINTS, RedFormat, HalfFloatType)
  #heights = new Float32Array(POINTS * POINTS)
  #at = ''
  #left = 0
  #top = 0
  #step = 1
  constructor(map: GlMap) {
    this.#map = map
    map.on('sourcedata', this.#came)
    this.texture.magFilter = this.texture.minFilter = LinearFilter
  }
  /** Brings it to a place of the world; true while there is more to look up. */
  update(x: number, y: number, reach: number, meter: number): boolean {
    const step = 2 ** Math.ceil(Math.log2(Math.min(reach / 16, APART * meter)))
    const i0 = Math.round(x / step) - (POINTS - 1) / 2, j0 = Math.round(y / step) - (POINTS - 1) / 2, at = `${step}:${i0}:${j0}`
    let left = PER_FRAME, changed = at !== this.#at, missing = false
    const heights = Float32Array.from({ length: POINTS * POINTS }, (_, k) => {
      const i = i0 + k % POINTS, j = j0 + Math.floor(k / POINTS), key = `${step}:${i}:${j}`
      const have = this.#known.get(key)
      if (have !== undefined) return have
      if (this.#flat.has(key)) return 0
      if (left <= 0) { missing = true; return 0 }
      left--
      const p = new MercatorCoordinate(i * step, j * step), height = p.y > 0 && p.y < 1 ? this.#map.queryTerrainElevation(p.toLngLat().wrap()) : 0
      if (!height) { this.#flat.add(key); return 0 }
      changed = true
      this.#known.set(key, height)
      return height
    })
    if (this.#known.size > KEPT) this.#known.clear()
    if (this.#flat.size > KEPT) this.#flat.clear()
    if (changed) {
      this.#at = at
      ;[this.#left, this.#top, this.#step] = [i0 * step, j0 * step, step]
      this.#heights = draped(heights, POINTS) as Float32Array<ArrayBuffer>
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
    const i = Math.round((x - this.#left) / this.#step), j = Math.round((y - this.#top) / this.#step)
    return i < 0 || j < 0 || i >= POINTS || j >= POINTS ? 0 : this.#heights[j * POINTS + i]!
  }
  /** Where it lies on a plane whose middle is at x and y, 1 of which is `unit` of the world. */
  place(x: number, y: number, unit: number): [number, number, number] {
    const span = this.#step * POINTS
    return [(x - this.#left + this.#step / 2) / span, (y - this.#top + this.#step / 2) / span, unit / span]
  }
}

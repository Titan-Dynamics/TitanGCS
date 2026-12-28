import type { Satellite } from './satellite.ts'

/**
 * Lightning in the weather's clouds. Nobody measures the single flashes: they are made up, and where they are is where the
 * satellites see tops as cold as a thunderstorm's (stormOf in satellite.ts), or radars its rain and hail (stormsOf in rain-map.ts).
 */
export interface Flash { x: number; y: number; light: number }

/** how sure a place is to be a storm before it flashes, 0 to 255 */
const SURE = 128
/** how long a flash is, and the least and the most from one to the next, in ms: never more than three lights in a second, which can harm */
const LASTS = 650, SOONEST = 1100, LATEST = 5500

const known = new WeakMap<Satellite, Float32Array>()
/** Where there are storms in a picture: x and y of the world, one after the other. */
export function stormsIn(s: Satellite): Float32Array {
  let found = known.get(s)
  if (!found) {
    const at: number[] = []
    for (let i = 0; i < s.size * s.size; i++) if (s.pixels[i * 4 + 3]! >= SURE) at.push(s.left + (i % s.size + 0.5) / s.size * s.span, s.top + (Math.floor(i / s.size) + 0.5) / s.size * s.span)
    known.set(s, found = Float32Array.from(at))
  }
  return found
}

/** How bright a flash is some ms after it began: two strokes, each gone in a moment. */
export const lightAt = (t: number): number => (t < 0 || t >= LASTS ? 0 : Math.max(Math.exp(-t / 110), t < 200 ? 0 : 0.9 * Math.exp(-(t - 200) / 130)))

export class Lightning {
  #next = NaN
  #flash: { x: number; y: number; since: number } | undefined
  readonly #random: () => number
  constructor(random: () => number = Math.random) {
    this.#random = random
  }
  /** The flash there is now around a place of the world, and in how many ms the map is to be drawn again: never without a storm there. */
  at(pictures: Satellite[], x: number, y: number, reach: number, now: number, more: Float32Array[] = []): { flash?: Flash; again?: number } {
    if (this.#flash && now - this.#flash.since < LASTS) return { flash: { x: this.#flash.x, y: this.#flash.y, light: lightAt(now - this.#flash.since) }, again: 0 }
    this.#flash = undefined
    // it is looked for only when the next is due
    if (now < this.#next) return { again: this.#next - now }
    const near: number[] = []
    for (const all of [...pictures.map(stormsIn), ...more]) {
      for (let i = 0; i < all.length; i += 2) {
        const dx = all[i]! - x
        if (Math.hypot(dx - Math.round(dx), all[i + 1]! - y) < reach) near.push(all[i]!, all[i + 1]!)
      }
    }
    const first = Number.isNaN(this.#next)
    this.#next = now + SOONEST + this.#random() * (LATEST - SOONEST)
    if (!near.length) return { again: LATEST }
    if (first) return { again: this.#next - now }
    const i = Math.min(near.length / 2 - 1, Math.floor(this.#random() * near.length / 2)) * 2
    this.#flash = { x: near[i]!, y: near[i + 1]!, since: now }
    return { flash: { x: near[i]!, y: near[i + 1]!, light: 1 }, again: 0 }
  }
}

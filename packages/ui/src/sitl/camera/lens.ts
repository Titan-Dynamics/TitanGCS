/**
 * The rain on a camera's lens, drop by drop: they hit it as often as rain and airspeed bring them, run into each other, hold on
 * to the glass until they are too heavy or the air is too strong for them, and then run off, leaving small ones behind.
 * Lengths are in halves of the picture's height, from its middle to the right and up.
 */
import { numbers } from './noise.ts'

type Vec3 = readonly [number, number, number]
/** What there is around the camera. Velocities are how things go past it, in m/s: to its right, up, and at the lens. */
export interface Weather {
  /** mm/h */
  rate: number
  drops: Vec3; air: Vec3
  /** what of its weight pulls a drop along the glass, 1 is all of it */
  down: readonly [number, number]
  /** the motors shake it */
  shake: boolean
  /** half the picture's width */
  wide: number
}
interface Drop {
  x: number; y: number; vx: number; vy: number
  r: number
  /** s since it came, or ran into another: it wobbles */
  still: number
  /** s it has left; it dries up at the end */
  life: number
  /** how far it has run, and when it leaves something behind next */
  run: number; leaves: number
  seed: number
  /** the thin water behind one that runs, and not a drop */
  film: boolean
}
/** a millimeter on the glass */
const MM = 0.09
/** drops for the shader: x, y, radius, height for its width (below 0: that of a film, which has no edge); the way it runs, how long it is drawn out, a number of its own */
export const DROP_FLOATS = 8
export const MOST_DROPS = 900
/** the smallest that count and the largest that hold together in the air, in mm */
const LEAST = 0.3, LARGEST = 4.5
/** what holds a drop, against its weight (radius squared) and the air's push (radius, times the speed squared) */
const HOLD = 0.0078, PUSH = 6.6e-4
/** of what holds one that stands, for one that runs */
const RUNS = 0.6
const STEP = 1 / 60

/** How many drops there are for each mm of diameter, by Marshall and Palmer: N = 8000 e^(-this d), for a cubic meter. */
const slope = (rate: number) => 4.1 * rate ** -0.21
/** Drops larger than LEAST in a cubic meter of air. */
export const dropsIn = (rate: number): number => (rate > 0.01 ? (8000 * Math.exp(-slope(rate) * LEAST)) / slope(rate) : 0)

export class LensWater {
  readonly drops: Drop[] = []
  readonly #random: () => number
  #due = 0

  constructor(seed = 7) { this.#random = numbers(seed) }

  step(dt: number, w: Weather): void {
    for (let left = Math.min(dt, 0.5); left > 1e-6; left -= STEP) this.#step(Math.min(left, STEP), w)
  }
  #step(dt: number, w: Weather): void {
    // the air is never quite still, and propellers throw them about: some come at a camera that hovers too
    const into = Math.max(w.shake ? 3.5 : 1.8, w.drops[2]), glass = (4 * w.wide) / MM ** 2 / 1e6
    this.#due += dropsIn(w.rate) * into * glass * dt
    while (this.#due > 0) {
      this.#due += Math.log(1 - this.#random())
      this.#hit(w, into)
    }
    for (const d of this.drops) this.#move(d, dt, w)
    this.#gather()
    const { drops } = this
    let kept = 0
    for (const d of drops) if (d.life > 0 && d.r > 0.0015 && Math.abs(d.x) < w.wide + 0.35 && Math.abs(d.y) < 1.35) drops[kept++] = d
    drops.length = kept
    // too many: the smallest dry first
    if (kept > MOST_DROPS) drops.sort((a, b) => b.r - a.r).length = MOST_DROPS
  }
  #put(x: number, y: number, r: number, more: Partial<Drop> = {}): Drop {
    const d: Drop = { x, y, vx: 0, vy: 0, r, still: 0, life: 9 + 22 * this.#random() + 120 * r, run: 0, leaves: r, seed: this.#random(), film: false, ...more }
    this.drops.push(d)
    return d
  }
  #hit(w: Weather, into: number): void {
    const random = this.#random, wide = Math.min(LARGEST, LEAST - Math.log(1 - random()) / slope(w.rate))
    const x = (random() * 2 - 1) * (w.wide + 0.1), y = (random() * 2 - 1) * 1.1, r = 0.68 * wide * MM
    this.#put(x, y, r)
    // a large one that comes fast throws some of itself about
    const thrown = wide > 0.9 && into > 5 ? Math.floor(random() * (2 + wide * 2.5)) : 0
    for (let i = 0; i < thrown; i++) {
      const a = 2 * Math.PI * random(), far = r * (1.3 + 2.6 * random())
      this.#put(x + far * Math.cos(a), y + far * Math.sin(a), r * (0.07 + 0.17 * random() ** 2))
    }
  }
  #move(d: Drop, dt: number, w: Weather): void {
    d.still += dt
    const wind = Math.hypot(...w.air)
    d.life -= dt * (d.film ? 1 : 1 + wind / 14)
    if (d.film) return
    // Air that meets the glass goes off to its sides, the faster the further from the middle
    const at = Math.max(0, w.air[2]) * 0.9, ax = w.air[0] * 0.6 + d.x * at, ay = w.air[1] * 0.6 + d.y * at, speed = Math.hypot(ax, ay)
    const fx = w.down[0] * d.r * d.r + ax * speed * PUSH * d.r, fy = w.down[1] * d.r * d.r + ay * speed * PUSH * d.r, force = Math.hypot(fx, fy)
    const runs = Math.hypot(d.vx, d.vy) > 0.01
    // no glass is alike everywhere: it sticks, goes on, and sticks again
    const hold = HOLD * (0.75 + 0.5 * wander(d.seed * 91 + d.run * 7)) * (runs ? RUNS : 1) * (w.shake ? 0.85 : 1)
    const more = force / hold - 1
    if (more <= 0) {
      const stops = Math.exp(-dt * 14)
      d.vx *= stops
      d.vy *= stops
    } else {
      const to = Math.min(3, 0.28 * more ** 1.2 * Math.sqrt(d.r / 0.1)), turn = 0.7 * (wander(d.seed * 57 + d.run * 11) - 0.5), c = Math.cos(turn), s = Math.sin(turn)
      const gx = (fx * c - fy * s) / force, gy = (fx * s + fy * c) / force, keeps = Math.exp(-dt * 7)
      d.vx = gx * to + (d.vx - gx * to) * keeps
      d.vy = gy * to + (d.vy - gy * to) * keeps
    }
    const went = Math.hypot(d.vx, d.vy) * dt
    if (went < 1e-6) return
    d.x += d.vx * dt
    d.y += d.vy * dt
    d.run += went
    d.leaves -= went
    if (d.leaves > 0) return
    const random = this.#random, back = went / dt, bx = d.x - (d.vx / back) * d.r * 0.8, by = d.y - (d.vy / back) * d.r * 0.8
    d.leaves = d.r * 0.3
    this.#put(bx, by, d.r * 0.72, { film: true, life: 0.3 + 0.35 * random(), vx: d.vx, vy: d.vy })
    let gone = d.r ** 3 * 0.008
    if (random() < 0.2) {
      const r = d.r * (0.1 + 0.22 * random() ** 1.5), side = (random() - 0.5) * d.r * 0.7
      this.#put(bx - (d.vx / back) * d.r - (d.vy / back) * side, by - (d.vy / back) * d.r + (d.vx / back) * side, r)
      gone += r ** 3
    }
    d.r = Math.cbrt(Math.max(0, d.r ** 3 - gone))
  }
  /** Those that touch are one: only what runs or has just come can have met another. */
  #gather(): void {
    for (const one of this.drops) {
      if (one.film || one.life <= 0 || (one.still > 0.05 && Math.hypot(one.vx, one.vy) < 0.01)) continue
      for (const other of this.drops) {
        if (one === other || other.film || other.life <= 0) continue
        // the larger one takes the other in, whichever of them came
        const [a, b] = one.r >= other.r ? [one, other] : [other, one]
        const near = a.r * 0.92 + b.r * 0.55, dx = b.x - a.x, dy = b.y - a.y
        if (dx * dx + dy * dy > near * near) continue
        const va = a.r ** 3, vb = b.r ** 3, all = va + vb
        a.x += (dx * vb) / all
        a.y += (dy * vb) / all
        a.r = Math.cbrt(all)
        // it wobbles by how much came to it
        a.still = Math.min(a.still, vb > va * 0.05 ? 0 : 1)
        a.life = Math.max(a.life, 14)
        b.life = 0
        if (b === one) break
      }
    }
  }
  /** Writes them for the shader (DROP_FLOATS each), and returns how many. */
  write(to: Float32Array): number {
    let i = 0
    for (const d of this.drops) {
      const speed = Math.hypot(d.vx, d.vy), dries = Math.min(1, d.life / (d.film ? 0.35 : 3)), wobble = d.film ? 0 : 0.22 * Math.exp(-d.still / 0.07) * Math.cos(d.still * 75)
      // a large one is flat: its weight pulls it down
      const tall = (d.film ? -0.2 : 0.84 - 1.9 * Math.min(0.2, d.r)) * (1 - 0.6 * wobble) * Math.sqrt(dries)
      const dir = speed > 1e-4 ? [d.vx / speed, d.vy / speed] as const : [0, -1] as const
      to.set([d.x, d.y, d.r * (1 + wobble) * (d.film ? 0.6 + 0.4 * dries : Math.cbrt(dries)), tall, dir[0], dir[1], d.film ? 0.5 : Math.min(1, speed * 0.9), d.seed], i * DROP_FLOATS)
      if (++i === MOST_DROPS) break
    }
    return i
  }
}
/** Smooth noise of one number, 0..1. */
function wander(x: number): number {
  const i = Math.floor(x), f = x - i, of = (n: number) => { const s = Math.sin(n * 127.1) * 43_758.5453; return s - Math.floor(s) }
  return of(i) + (of(i + 1) - of(i)) * f * f * (3 - 2 * f)
}

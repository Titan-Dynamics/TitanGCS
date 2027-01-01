/**
 * The pack's internal resistance from telemetry: each step in current (a throttle change) and the voltage's answer to
 * it, R = −ΔV / ΔI, between a second of readings before the step and a second after it has settled. The voltage arrives
 * smoothed, so the blocks sit a couple of seconds apart; each must hold steady, so a ramp (or the pack draining) isn't
 * taken for a step. The estimate is the median of the recent steps.
 */

/** Steps needed before there is an estimate */
export const STEPS_NEEDED = 5

// a second before, then a second for the step, then the current holds a second while the voltage settles, then the
// second averaged after
const BLOCK = 1
const GAP = 1
const SETTLE = 1
const COOLDOWN = 3
const MIN_STEP_AMPS = 1.5
const MIN_STEP_SHARE = 0.25
const MAX_OHM = 0.5
const MAX_STEPS = 40

const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length
const spread = (values) => Math.max(...values) - Math.min(...values)

export class PackResistance {
  #readings = []
  #lastStep = -Infinity
  /** The recent steps' resistances, ohms, oldest first */
  steps = []

  get ready() { return this.steps.length >= STEPS_NEEDED }
  /** Ohms; NaN until ready */
  get ohm() {
    if (!this.ready) return NaN
    const sorted = this.steps.toSorted((a, b) => a - b)
    const half = sorted.length >> 1
    return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2
  }

  clear() {
    this.#readings = []
    this.steps.length = 0
    this.#lastStep = -Infinity
  }

  /** `t` in seconds */
  add(t, volts, amps) {
    if (!(volts > 1) || !(amps >= 0)) return
    this.#readings.push({ t, volts, amps })
    this.#readings = this.#readings.filter((r) => r.t >= t - (BLOCK * 2 + GAP + SETTLE + 1))
    if (t - this.#lastStep < COOLDOWN) return

    const after = this.#readings.filter((r) => r.t > t - BLOCK)
    const held = this.#readings.filter((r) => r.t > t - BLOCK - SETTLE)
    const end = t - BLOCK - SETTLE - GAP
    const before = this.#readings.filter((r) => r.t <= end && r.t > end - BLOCK)
    if (after.length < 3 || before.length < 3) return

    const was = mean(before.map((r) => r.amps))
    const is = mean(after.map((r) => r.amps))
    const step = is - was
    if (Math.abs(step) < Math.max(MIN_STEP_AMPS, MIN_STEP_SHARE * Math.max(was, is))) return
    // each block steady: its current within a fifth of the step, its voltage settled
    if ([before, held].some((b) => spread(b.map((r) => r.amps)) > Math.abs(step) * 0.2)) return

    const ohm = -(mean(after.map((r) => r.volts)) - mean(before.map((r) => r.volts))) / step
    if (ohm <= 0 || ohm > MAX_OHM) return
    this.steps.push(ohm)
    if (this.steps.length > MAX_STEPS) this.steps.shift()
    this.#lastStep = t
  }
}

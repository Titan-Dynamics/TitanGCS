/**
 * The aircraft's live performance against the PPS prediction at the airspeed it is flying, compared only in steady,
 * level, straight flight, which is what PPS predicts.
 *
 * A reading is `t` in seconds, armed, airspeed and climbRate in m/s, roll and pitch in degrees, watts, volts, throttle in %,
 * groundWhPerKm (NaN or 0 for none) and rpm (0 without RPM telemetry).
 */
import { formatFixed } from './numbers.js'
import { maxAirspeed, minAirspeed, performanceAt } from './pps.js'

export const DELTA_WINDOW = 10
export const MAX_CLIMB_RATE = 0.5
export const MAX_ROLL = 10
const MAX_AIRSPEED_SPREAD = 0.5
const MAX_POINTS = 3000
const NONE = 'No readings yet'
const mean = (values) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : NaN

export class PpsDelta {
  #readings = []
  #lastPoint = -Infinity
  /** What kept the last window from being steady; undefined when it was and `rows` hold the comparison. */
  notSteady = NONE
  /** The window's mean, m/s */
  airspeed = NaN
  rows = []
  /** This session's steady airspeed and power, one a second, for the polar chart */
  points = []

  get steady() { return this.notSteady === undefined }

  /** The polar's points stay. */
  clear() {
    this.#readings = []
    this.rows = []
    this.notSteady = NONE
    this.airspeed = NaN
  }

  add(reading, pps) {
    this.#readings.push(reading)
    this.#readings = this.#readings.filter((r) => r.t >= reading.t - DELTA_WINDOW)
    this.airspeed = this.#mean('airspeed')
    this.notSteady = this.#whyNotSteady(pps)
    this.rows = this.notSteady === undefined && pps ? this.#compare(pps) : []
    if (this.steady && reading.t - this.#lastPoint >= 1) {
      this.#lastPoint = reading.t
      this.points.push({ airspeed: this.airspeed, watts: this.#mean('watts') })
      if (this.points.length > MAX_POINTS) this.points.shift()
    }
  }

  #mean(key, readings = this.#readings) { return mean(readings.map((r) => r[key])) }

  #compare(pps) {
    const at = performanceAt(pps, this.airspeed)
    const watts = this.#mean('watts')
    const volts = this.#mean('volts')
    const perVolt = (w) => (volts > 1 ? w / volts : NaN)
    const withRpm = this.#readings.filter((r) => r.rpm > 0)
    const row = (name, unit, decimals, predicted, actual, angle = false) => ({
      name, unit, decimals, predicted, actual, delta: actual - predicted,
      percent: angle || Math.abs(predicted) < 1e-9 ? NaN : ((actual - predicted) / predicted) * 100,
    })
    return [
      row('Power', 'W', 1, at.power, watts),
      row('Current', 'A', 2, perVolt(at.power), perVolt(watts)),
      row('Throttle', '%', 0, at.throttle, this.#mean('throttle')),
      row('Efficiency (air)', 'Wh/km', 3, at.whPerKm, watts / this.airspeed / 3.6),
      row('Efficiency (ground)', 'Wh/km', 3, at.whPerKm, this.#mean('groundWhPerKm', this.#readings.filter((r) => r.groundWhPerKm > 0))),
      row('Pitch vs AoA', '°', 1, at.fuselageAoA, this.#mean('pitch'), true),
      row('Prop RPM', 'rpm', 0, at.propRpm, withRpm.length === this.#readings.length ? this.#mean('rpm') : NaN),
    ].filter((r) => !Number.isNaN(r.predicted) && !Number.isNaN(r.actual))
  }

  #whyNotSteady(pps) {
    const r = this.#readings
    if (!pps) return 'No PPS export loaded'
    if (r.length < 4 || r.at(-1).t - r[0].t < DELTA_WINDOW * 0.8) return `Collecting ${DELTA_WINDOW} s of flight`
    if (r.some((x) => !x.armed)) return 'Not armed'
    if (r.some((x) => !(x.airspeed > 0))) return 'No airspeed'
    if (r.some((x) => Math.abs(x.climbRate) > MAX_CLIMB_RATE)) return `Climbing or descending (over ${formatFixed(MAX_CLIMB_RATE, 1)} m/s)`
    if (r.some((x) => Math.abs(x.roll) > MAX_ROLL)) return `Turning (bank over ${MAX_ROLL}°)`
    const spread = Math.sqrt(mean(r.map((x) => (x.airspeed - this.airspeed) ** 2)))
    if (spread > MAX_AIRSPEED_SPREAD) return `Airspeed changing (σ ${formatFixed(spread, 1)} m/s)`
    const [low, high] = [minAirspeed(pps), maxAirspeed(pps)]
    if (this.airspeed < low || this.airspeed > high) return `Airspeed ${formatFixed(this.airspeed, 1)} m/s is outside the PPS sweep (${formatFixed(low, 1)} to ${formatFixed(high, 1)} m/s)`
    if (r.some((x) => !(x.watts > 0))) return 'No battery power reading'
    return undefined
  }
}

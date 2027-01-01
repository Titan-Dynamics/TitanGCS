// The last minute of the selected vehicle's flight: what the Live tab draws, and what the range, the pack's resistance and the
// comparison with PPS are worked out from. Meters, seconds and m/s, whatever units the app shows.
import { PpsDelta } from './calc/delta.js'
import { estimateRange, WINDOW } from './calc/range.js'
import { PackResistance } from './calc/resistance.js'

// `host.cs` has lengths and speeds in the units the app shows: what one meter, or one m/s, is in each, by the settings' values
const LENGTHS = { Meters: 1, Feet: 3.2808399 }
const SPEEDS = { meters_per_second: 1, fps: 3.2808399, kph: 3.6, mph: 2.23693629, knots: 1.94384449 }
/** From the settings distunits, altunits and speedunits; metric for one not set. */
export const unitsOf = ({ distunits, altunits, speedunits } = {}) => ({ dist: LENGTHS[distunits] ?? 1, alt: LENGTHS[altunits] ?? 1, speed: SPEEDS[speedunits] ?? 1 })

/** The aircraft as it is now, from `host.cs`. A number that is not known is 0. */
export function aircraftOf(cs, units) {
  const n = (name) => (Number.isFinite(cs[name]) ? cs[name] : 0)
  return {
    volts: n('battery_voltage'), amps: n('current'), watts: n('watts'), usedMah: n('battery_usedmah'), usedWh: n('battery_usedwh'), remaining: n('battery_remaining'),
    whPerKm: n('battery_whperkm'), mahPerKm: n('battery_mahperkm'), speed: n('groundspeed') / units.speed, airspeed: n('airspeed') / units.speed, climbRate: n('climbrate') / units.speed,
    roll: n('roll'), pitch: n('pitch'), throttle: n('ch3percent'), rpm: n('esc1_rpm') > 0 ? n('esc1_rpm') : n('rpm1'), home: n('DistToHome') / units.dist,
    lat: n('lat'), lng: n('lng'), altasl: n('altasl') / units.alt, wpno: n('wpno'), windSpeed: n('wind_vel') / units.speed, windFrom: n('wind_dir'),
    quality: n('linkqualitygcs'), rssi: n('rssi'), remrssi: n('remrssi'), armed: cs.armed === true, mode: String(cs.mode ?? ''), homeAt: cs.HomeLocation,
  }
}

export const series = ['volts', 'amps', 'watts', 'range', 'home', 'whPerKm', 'mahPerKm', 'quality', 'rssi', 'remrssi']
export class LiveFlight {
  delta = new PpsDelta()
  resistance = new PackResistance()
  points = Object.fromEntries(series.map((n) => [n, []]))
  estimate
  /** the aircraft as it was last sampled; undefined while not connected */
  aircraft
  t = 0
  #flight = []
  #key

  #put(name, v) {
    const list = this.points[name]
    if (Number.isFinite(v)) list.push({ t: this.t, v })
    while (list[0] && list[0].t < this.t - WINDOW) list.shift()
  }
  /** what was flown before, of another vehicle or before the link went, says nothing of now */
  #forget() {
    this.#flight = []
    this.estimate = undefined
    this.delta.clear()
    this.resistance.clear()
  }
  /** `t` in seconds; `key`: which vehicle; `aircraft`: aircraftOf, undefined while not connected; `capacity`: BATT_CAPACITY in mAh, 0 when not known */
  sample(t, key, aircraft, capacity, pps) {
    this.t = t
    this.aircraft = aircraft
    if (key !== this.#key) for (const name of series) this.points[name].length = 0
    if (!aircraft || key !== this.#key) this.#forget()
    this.#key = key
    if (!aircraft) {
      for (const name of series) this.#put(name, NaN)
      return
    }
    const a = aircraft
    this.#flight.push({ t, amps: a.amps, speed: a.speed })
    while (this.#flight[0].t < t - WINDOW) this.#flight.shift()
    this.estimate = estimateRange(this.#flight, { capacity, usedMah: a.usedMah, remaining: a.remaining }, a.home)

    this.#put('volts', a.volts)
    this.#put('amps', a.amps)
    this.#put('watts', a.watts)
    this.#put('range', this.estimate.rangeKm)
    this.#put('home', a.home / 1000)
    this.#put('whPerKm', a.speed > 1 ? a.whPerKm : NaN)
    this.#put('mahPerKm', a.speed > 1 ? a.mahPerKm : NaN)
    this.#put('quality', a.quality)
    this.#put('rssi', a.rssi)
    this.#put('remrssi', a.remrssi)

    this.resistance.add(t, a.volts, a.amps)
    this.delta.add({
      t, armed: a.armed, airspeed: a.airspeed, climbRate: a.climbRate, roll: a.roll, pitch: a.pitch, watts: a.watts, volts: a.volts,
      throttle: a.throttle, groundWhPerKm: a.whPerKm, rpm: a.rpm,
    }, pps)
  }
}
export const mean = (points) => (points.length ? points.reduce((s, p) => s + p.v, 0) / points.length : NaN)
/** The axis of a chart: at least `span` high, from 0 when asked, with some room. Undefined without a point. */
export function axisOf(lists, span, fromZero) {
  let low = Infinity, high = -Infinity
  for (const list of lists) for (const { v } of list) [low, high] = [Math.min(low, v), Math.max(high, v)]
  if (low > high) return undefined
  if (fromZero) low = Math.min(0, low)
  if (high - low < span) [low, high] = fromZero ? [low, low + span] : [(low + high - span) / 2, (low + high + span) / 2]
  const pad = (high - low) * 0.08
  return [fromZero && low === 0 ? 0 : low - pad, high + pad]
}

/**
 * The range left from the battery and the last minute's efficiency, against the distance to home. Numbers are NaN where
 * they aren't known.
 */
import { formatFixed } from './numbers.js'

export const WINDOW = 60
/** Range left under this many times the distance to home is getting close. */
export const CLOSE_RATIO = 1.3

const mean = (values) => values.reduce((a, b) => a + b, 0) / values.length

/**
 * The charge left over the last minute's efficiency: the mean current over the mean ground speed while moving (a
 * minute's consumption over its distance, not an average of instants). `flight`: a sample's t in seconds, amps, and speed over
 * the ground in m/s. `capacity`: BATT_CAPACITY in mAh, 0 when it isn't set.
 */
export function estimateRange(flight, { capacity, usedMah, remaining }, homeMeters) {
  // from the capacity set, else from the share of it used
  const leftMah = capacity > 0 ? Math.max(0, capacity - usedMah)
    : remaining > 0 && remaining < 100 && usedMah > 0 ? (usedMah * remaining) / (100 - remaining) : NaN
  const moving = flight.filter((f) => f.speed > 1)
  let mahPerKm = NaN
  // a few seconds of it
  if (moving.length >= 12) {
    const amps = mean(moving.map((f) => f.amps))
    if (amps > 0) mahPerKm = (amps * 1000) / (mean(moving.map((f) => f.speed)) * 3.6)
  }
  const amps = flight.length ? mean(flight.map((f) => f.amps)) : 0
  return { homeKm: homeMeters / 1000, leftMah, mahPerKm, rangeKm: leftMah / mahPerKm, minutesLeft: amps > 0.1 ? (leftMah / (amps * 1000)) * 60 : NaN }
}

/** The banner: unknown, ok, close or short. undefined: not connected */
export function rangeVerdict(e) {
  if (!e) return { level: 'unknown', text: 'Not connected' }
  if (Number.isNaN(e.leftMah)) return { level: 'unknown', text: 'No range estimate: set BATT_CAPACITY, or use a battery monitor that reports its remaining %' }
  if (Number.isNaN(e.rangeKm)) return { level: 'unknown', text: 'The range estimate starts after a few seconds of flying (over 1 m/s)' }
  const range = formatFixed(e.rangeKm, 1)
  if (!(e.homeKm >= 0.05)) return { level: 'ok', text: `At home: ${range} km of range left` }
  const ratio = e.rangeKm / e.homeKm
  if (ratio < 1) return { level: 'short', text: `NOT ENOUGH RANGE TO GET HOME: ${range} km left, home is ${formatFixed(e.homeKm, 1)} km away` }
  const times = formatFixed(ratio, 1)
  return ratio < CLOSE_RATIO ? { level: 'close', text: `Getting close: the range left is only ${times}× the distance to home` } : { level: 'ok', text: `The range left is ${times}× the distance to home` }
}

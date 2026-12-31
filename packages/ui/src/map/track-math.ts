import { flatDistance, isPlaced } from '@tgcs/core/mission/geodesy.ts'
import type { LngLat } from './MapView.tsx'

/** a place this far from the last, in meters, is not where it flew to since */
const JUMP = 2000
/**
 * The track with the new point, or undefined when it adds nothing. TP leaves out a place of exactly 0, 0 (FlightData.cs:5164),
 * and a vehicle finding its fix has it draw a line across the map: here a place near 0, 0 is left out as well, and from one
 * far off the track starts again.
 */
export function addPoint<P extends LngLat>(track: readonly P[], at: P, limit: number): P[] | undefined {
  if (!isPlaced(at)) return undefined
  const last = track.at(-1)
  if (last && last.lat === at.lat && last.lng === at.lng) return undefined
  if (last && flatDistance(at, last) > JUMP) return [at]
  return [...track.slice(Math.max(0, track.length + 1 - limit)), at]
}

export interface Point { lat: number; lng: number; alt: number }
/** A place a vehicle said it was at, and when that was heard, in ms */
export interface Flown extends Point { time: number }

/** How wide the places it said are evened out along the way, in ms: the steps of the fixes and the tremble of the heights go, and a turn is cut by less than a meter. */
const EVEN = 350, REACH = 1200
const KEYS = ['lat', 'lng', 'alt'] as const
/**
 * The way flown as a line: each place evened out by those before and after it, by when they were, and a curve through all of them
 * (Catmull and Rom's, centripetal: it has no loops however uneven they are). A long track is left as it is between its places,
 * which are close enough.
 */
export function smoothTrack(points: readonly Flown[], parts = 4): Flown[] {
  const n = points.length
  if (n < 3) return [...points]
  const eased = points.map((p, i): Flown => {
    // as far to the one side as to the other, or the line would be drawn to that one: its ends stay where they are
    const reach = Math.min(REACH, p.time - points[0]!.time, points[n - 1]!.time - p.time), sum = { lat: 0, lng: 0, alt: 0 }
    let all = 0
    const add = (q: Flown) => {
      const w = Math.exp(-0.5 * ((q.time - p.time) / EVEN) ** 2)
      all += w
      for (const key of KEYS) sum[key] += q[key] * w
    }
    for (let j = i; j >= 0 && p.time - points[j]!.time <= reach; j--) add(points[j]!)
    for (let j = i + 1; j < n && points[j]!.time - p.time <= reach; j++) add(points[j]!)
    return { lat: sum.lat / all, lng: sum.lng / all, alt: sum.alt / all, time: p.time }
  })
  if (n > 1500) return eased
  const past = (a: Flown, b: Flown): Flown => ({ lat: 2 * a.lat - b.lat, lng: 2 * a.lng - b.lng, alt: 2 * a.alt - b.alt, time: a.time })
  const step = (a: Flown, b: Flown) => Math.max(0.01, Math.sqrt(Math.hypot(flatDistance(a, b), a.alt - b.alt)))
  const out: Flown[] = []
  for (let i = 0; i < n - 1; i++) {
    const b = eased[i]!, c = eased[i + 1]!, a = eased[i - 1] ?? past(b, c), d = eased[i + 2] ?? past(c, b), [ab, bc, cd] = [step(a, b), step(b, c), step(c, d)]
    for (let k = 0; k < parts; k++) {
      const t = k / parts, at = { ...b, time: b.time + (c.time - b.time) * t }
      for (const key of KEYS) {
        const from = bc * ((b[key] - a[key]) / ab - (c[key] - a[key]) / (ab + bc)) + c[key] - b[key], to = bc * ((d[key] - c[key]) / cd - (d[key] - b[key]) / (bc + cd)) + c[key] - b[key]
        at[key] = b[key] + from * t + (3 * (c[key] - b[key]) - 2 * from - to) * t * t + (2 * (b[key] - c[key]) + from + to) * t * t * t
      }
      out.push(at)
    }
  }
  out.push(eased[n - 1]!)
  return out
}
/** a place is kept each so many ms and meters, and so many of them at the most: over a minute */
const EVERY = 50, APART = 0.25, MOST = 1500
/** Where a map drew a vehicle, one place after the other: the way it came is a line through these, which never moves again. */
export function drawnOn(way: Flown[], at: Flown): void {
  const last = way.at(-1)
  if (last && at.time - last.time < EVERY) return
  const by = last ? Math.hypot(flatDistance(last, at), last.alt - at.alt) : Infinity
  if (by < APART) return
  // moved to another place at once
  if (by > 100) way.length = 0
  way.push(at)
  if (way.length > MOST * 1.2) way.splice(0, way.length - MOST)
}
/** The way a vehicle came: where it was drawn, and before that by the places it said. */
export function wayCame(said: readonly Flown[], drawn: readonly Flown[]): Flown[] {
  const from = said[0]?.time ?? Infinity, on = drawn.filter((p) => p.time >= from), first = on[0]
  return first ? [...smoothTrack([...said.filter((p) => p.time < first.time), first]), ...on.slice(1)] : smoothTrack(said)
}

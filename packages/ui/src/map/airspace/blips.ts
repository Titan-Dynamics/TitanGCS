import { predict, type Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { bearingOf, DEG, distanceOf, type LatLng } from '@tgcs/core/mission/geodesy.ts'

/** How far the radar sees, in meters, to where the map's colors for an aircraft end (core/src/map3d/traffic.ts): the small one always, the large one until it is zoomed. */
export const RADAR_RANGE = 20_000
/** The ranges the large one's buttons go through: out to where TP's 3D map leaves aircraft out. The wheel stops anywhere between the ends. */
const RANGES = [1000, 2000, 5000, 10_000, RADAR_RANGE, 50_000] as const
/** The next range nearer (-1) or farther (1). */
export const nextRange = (range: number, way: 1 | -1): number =>
  (way > 0 ? RANGES.find((r) => r > range * 1.01) : RANGES.findLast((r) => r < range * 0.99)) ?? range
/** The range as the wheel leaves it, up for nearer. `by`: how far it was turned, in px. */
export const wheeled = (range: number, by: number): number => Math.min(RANGES.at(-1)!, Math.max(RANGES[0], range * Math.exp(by * 0.002)))
/** How far apart the rings are for a range: a round number of meters that gives four or five of them, at times three. */
export function ringStep(range: number): number {
  const least = range / 5.01, ten = 10 ** Math.floor(Math.log10(least))
  return ([1, 2, 5, 10].find((n) => n * ten >= least) ?? 10) * ten
}

export interface Blip {
  plane: Plane
  /** right and down from the middle, 1 at the radar's range */
  x: number
  y: number
  /** from the vehicle, in meters */
  away: number
  /** clockwise from the radar's top, in degrees, 0 to 360: where its nose is, north where that isn't known, as on the map */
  heads: number
}
const turn = (deg: number) => ((deg % 360) + 360) % 360

/**
 * The aircraft as they are now, the farthest first. `up`: the bearing at the radar's top. `reach`: those farther are left out,
 * where a radar shows more than its range, in its corners. Not what the vehicle's obstacle avoidance sees, which is no aircraft.
 */
/** `heading`: the one drawn of each, where it is not the one it reports (traffic.ts shownHeading) */
export function blips(planes: readonly Plane[], own: LatLng, up: number, now: number, range = RADAR_RANGE, reach = range, heading?: (p: Plane) => number): Blip[] {
  return planes.flatMap((plane): Blip[] => {
    if (plane.obstacle !== undefined) return []
    const place = predict(plane, now), away = distanceOf(own, place)
    if (away > reach) return []
    const at = bearingOf(own, place) - up, far = away / range
    return [{ plane, x: Math.sin(at * DEG) * far, y: -Math.cos(at * DEG) * far, away, heads: turn((plane.trackKnown ? (heading?.(plane) ?? plane.heading) : 0) - up) }]
  }).sort((a, b) => b.away - a.away)
}

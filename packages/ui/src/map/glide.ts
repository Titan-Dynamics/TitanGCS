import { wrap180, wrap360 } from '@tgcs/core/util/math.ts'
import type { Point3 } from './lines3d.ts'

/** How long the end of a line takes most of the way to another place, in ms, and how near it is there, in degrees and meters */
const TAKES = 180, THERE_DEG = 1e-7, THERE_M = 0.05
/** Where a line's end is drawn `ms` after it was at `was`, on its way to `to`: there at once where it was nowhere. */
export function glide(was: Point3 | undefined, to: Point3, ms: number): Point3 {
  if (!was) return to
  const by = 1 - Math.exp(-Math.max(0, ms) / TAKES), lat = to.lat - was.lat, lng = wrap180(to.lng - was.lng), alt = to.alt - was.alt
  if (Math.abs(lat) < THERE_DEG && Math.abs(lng) < THERE_DEG && Math.abs(alt) < THERE_M) return to
  return { lat: was.lat + lat * by, lng: wrap360(was.lng + lng * by + 180) - 180, alt: was.alt + alt * by }
}

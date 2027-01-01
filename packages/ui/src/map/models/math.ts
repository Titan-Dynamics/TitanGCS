/** Turns, and how large a length is on the screen: what the vehicles' models and the aircraft are placed by (ModelLayer.tsx). */
import type { Mat4 } from '@tgcs/core/map3d/matrix.ts'
import { DEG } from '@tgcs/core/util/math.ts'

/** A turn of `deg` degrees about an axis. */
export const rot = (axis: 'x' | 'y' | 'z', deg: number): Mat4 => {
  const c = Math.cos(deg * DEG), s = Math.sin(deg * DEG)
  return axis === 'x' ? [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1] : axis === 'y' ? [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1] : [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}
/** as far back in the map's depth as what is there is still drawn: two of its steps before the end, which rounding doesn't reach past */
const LAST = 1 - 2 ** -22
/**
 * A place that is farther than the map draws, put at its far end: as large and where it was on the screen, behind all that is nearer.
 * It was cut off there, and came and went as the camera turned, for the map's depth goes by the way it looks.
 */
export const atFarEnd = (world: Mat4): Mat4 => (world[14]! <= world[15]! * LAST ? world : world.map((v, i) => (i % 4 === 2 ? world[i + 1]! * LAST : v)))
/** How large a length of `meters` at a place is on the screen at most, in the picture's pixels; 0 behind the eye. */
export function pixels(world: Mat4, meters: number, width: number, height: number): number {
  const to = (x: number, y: number, z: number) => {
    const w = world[3]! * x + world[7]! * y + world[11]! * z + world[15]!
    return w <= 0 ? undefined : { x: (((world[0]! * x + world[4]! * y + world[8]! * z + world[12]!) / w) * width) / 2, y: (((world[1]! * x + world[5]! * y + world[9]! * z + world[13]!) / w) * height) / 2 }
  }
  const from = to(0, 0, 0)
  if (!from) return 0
  return Math.max(0, ...[to(meters, 0, 0), to(0, meters, 0), to(0, 0, meters)].map((p) => (p ? Math.hypot(p.x - from.x, p.y - from.y) : 0)))
}

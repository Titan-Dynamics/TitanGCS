/** The colors of the aircraft around, by how far they are. TP Overlays/AdsbOverlay.cs. */

const RED = 5000
const YELLOW = 10_000
const GREEN = 20_000

/** Red, green and blue, each 0 to 1 */
type Color = readonly [number, number, number]
/** The color of one that is near, of one half way out, of one far off, and of one on the ground: TP's */
export interface TrafficColors { near: Color; middle: Color; far: Color; ground: Color }
const COLORS: TrafficColors = { near: [1, 0, 0], middle: [1, 1, 0], far: [0, 1, 0], ground: [0.7, 0.7, 0.7] }
const between = (a: Color, b: Color, t: number): Color => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

/** Red near our vehicle, yellow, then green; gray on the ground. `colors`: others in their place. */
export function trafficColor(distance: number, grounded: boolean, colors = COLORS): Color {
  if (grounded) return colors.ground
  if (distance <= RED) return colors.near
  if (distance <= YELLOW) return between(colors.near, colors.middle, (distance - RED) / (YELLOW - RED))
  if (distance <= GREEN) return between(colors.middle, colors.far, (distance - YELLOW) / (GREEN - YELLOW))
  return colors.far
}
/** A color as bright and as pure as its hue can be: one between two others is duller than they are. A gray stays as it is. */
export function pure(c: Color): Color {
  const low = Math.min(...c), high = Math.max(...c)
  return high - low < 1e-6 ? c : [(c[0] - low) / (high - low), (c[1] - low) / (high - low), (c[2] - low) / (high - low)]
}

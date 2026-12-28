/**
 * How long the clouds over the map (clouds.ts) may stay as they were drawn: until the nearest of them that can be seen has
 * drifted by about half a pixel. A camera that moves draws them again anyway.
 */
import { DEG } from '@tgcs/core/util/math.ts'

/** how far a cloud drifts before it is drawn again, in the picture's pixels */
export const DRIFT_PX = 0.5

/** A sheet of cloud that is drawn: how far above the eye it is, in meters, and how fast the fastest of its patterns drifts, in m/s. */
export interface Sheet { above: number; speed: number }
/**
 * The camera: its tilt as MapLibre has it (0 straight down, 90 level), its roll, its vertical angle of view, all in degrees, and
 * its picture's size in pixels.
 */
export interface Lens { pitch: number; roll: number; fov: number; width: number; height: number }

/**
 * How many of the picture's pixels a meter of a sheet `above` meters over the eye is at most, where the sheet can be seen: as
 * near as the highest look in the picture meets it, and as wide as a pixel is in a corner of the picture. Nothing where the
 * picture has no look up, which never meets a sheet over the eye.
 */
export function pixelsOnSheet(above: number, lens: Lens): number {
  const v = Math.tan((lens.fov * DEG) / 2), h = (v * lens.width) / Math.max(1, lens.height), roll = lens.roll * DEG
  // the highest look: the top of the picture, or a corner of it as it is rolled
  const up = Math.atan(v * Math.abs(Math.cos(roll)) + h * Math.abs(Math.sin(roll))), top = lens.pitch - 90 + up / DEG
  if (!(top > 0)) return 0
  // towards the corners a turn of the look is more pixels, by one over the square of the angle's cosine
  const corner = Math.atan(Math.hypot(v, h)), focal = lens.height / 2 / v
  return (focal * Math.sin(Math.min(90, top) * DEG)) / (Math.max(1, above) * Math.cos(corner) ** 2)
}

/** How long until the first of `sheets` has drifted by DRIFT_PX in the picture, in ms; Infinity where none can be seen to. */
export function driftDelay(sheets: readonly Sheet[], lens: Lens): number {
  let fastest = 0
  for (const s of sheets) fastest = Math.max(fastest, s.speed * pixelsOnSheet(s.above, lens))
  return fastest > 0 ? (1000 * DRIFT_PX) / fastest : Infinity
}

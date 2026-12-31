import { AIRCRAFT, GRID } from './aircraft.ts'
import { radarShapes } from './radarShapes.ts'

/** ADSB's aircraft: how large the map draws them, and their outlines for the radar (aircraft.ts, and radarShapes.ts for the models it has none of). */
/** a picture's side, in the 2D map's pixels */
export const SIZE = 72
/**
 * Half an aircraft is no smaller than this, in meters, for one of the usual size (a light one, scale 0.5). In the map's own
 * views (2D, 3D) it is as large on the screen at every zoom, as the vehicle is, and its own size (50 m across) takes over only
 * where that is larger, near it; from the vehicle's (Chase, FPV) it is 100 m across, small in its circle of 500 (ModelLayer
 * ADSB_SIZE). A larger kind is larger by its scale. By the maintainer
 */
export const SHEET_REAL = 25, SHEET_NEAR = 50
/**
 * Half an aircraft as the map draws it, in pixels: its picture's on the 2D map from afar, its own size up close. `near`: the
 * map is seen from the vehicle.
 */
export const drawnHalf = (scale: number, pixelsPerMeter: number, near = false): number => Math.max((near ? SHEET_NEAR : SHEET_REAL) * scale * 2 * pixelsPerMeter, (SIZE * scale) / 2)
/** The picture's lowest height above the ground: it is not drawn into it. */
export const ABOVE_GROUND = 10
const shapes = new Map<string, Path2D>()
/** An aircraft's body as one path from its middle, in a picture's SIZE: sharp at any size and turn. */
export function spriteShape(name: string): Path2D {
  const done = shapes.get(name)
  if (done) return done
  const path = new Path2D(), to = new DOMMatrix().translate(-SIZE / 2, -SIZE / 2).scale(SIZE / GRID)
  const own = radarShapes.get(name)
  for (const d of own ? [own] : (AIRCRAFT[name] ?? AIRCRAFT['unknown']!).body) path.addPath(new Path2D(d), to)
  shapes.set(name, path)
  return path
}

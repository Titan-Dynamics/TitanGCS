/** Where the eye is and which way each of the screen's points looks, in meters east, north and up of the place under the eye: from the map's own matrix. */
import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { invert, multiply, through, type Mat4 } from '@tgcs/core/map3d/matrix.ts'
import { toUtm, zoneFor } from '@tgcs/core/map3d/frame.ts'
import { cameraEye } from '../eye.ts'

type V3 = [number, number, number]
export interface Frame {
  lat: number; lng: number
  /** the place under the eye in the world, and a meter there in its measure */
  x: number; y: number; meter: number
  /** the same place in meters that stand still over the ground: what drifts is laid out by them */
  east: number; north: number
  eye: V3
  /** the look at the middle of the screen, and what one of its halves across and up adds; not of length 1 */
  ray0: V3; rayX: V3; rayY: V3
  /** how far into the view a point is: w, of its east, north and up, and 1 */
  wRow: [number, number, number, number]
  /** the depth of a point w into the view is [0] + [1] / w (clouds.ts) */
  depths: [number, number]
  /** from these meters to the map's own picture */
  place: Mat4
}

const sub = (a: readonly number[], b: readonly number[]): V3 => [a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!]
const dot = (a: readonly number[], b: readonly number[]): number => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!

export function frameOf(map: GlMap, mainMatrix: ArrayLike<number>): Frame | undefined {
  const at = cameraEye(map), c = MercatorCoordinate.fromLngLat([at.lng, at.lat], 0), meter = c.meterInMercatorCoordinateUnits()
  const m = Array.from(mainMatrix), place = multiply(m, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, c.x, c.y, 0, 1]), back = invert(place)
  if (!back) return undefined
  const wRow: Frame['wRow'] = [place[3]!, place[7]!, place[11]!, place[15]!], w = (p: readonly number[]) => dot(wRow, p) + wRow[3]
  const from = (x: number, y: number, z: number): V3 => { const p = through(back, x, y, z); return [p[0] / p[3], p[1] / p[3], p[2] / p[3]] }
  // two points of each look, the farther the one deeper into the view
  const look = (x: number, y: number): { near: V3; dir: V3 } => {
    const a = from(x, y, 0.2), b = from(x, y, 0.8)
    return w(a) < w(b) ? { near: a, dir: sub(b, a) } : { near: b, dir: sub(a, b) }
  }
  const middle = look(0, 0), wNear = w(middle.near), wFar = w([middle.near[0] + middle.dir[0], middle.near[1] + middle.dir[1], middle.near[2] + middle.dir[2]])
  if (!(wFar > wNear)) return undefined
  // the eye is where w is 0
  const t = -wNear / (wFar - wNear), eye: V3 = [middle.near[0] + middle.dir[0] * t, middle.near[1] + middle.dir[1] * t, middle.near[2] + middle.dir[2] * t]
  const length = Math.hypot(...middle.dir), ahead: V3 = [middle.dir[0] / length, middle.dir[1] / length, middle.dir[2] / length]
  // each look as far as 1 ahead: between the screen's corners they go evenly
  const ray = (x: number, y: number): V3 => { const d = look(x, y).dir, k = 1 / dot(d, ahead); return [d[0] * k, d[1] * k, d[2] * k] }
  const corner = ray(-1, -1), right = ray(1, -1), up = ray(-1, 1)
  const rayX: V3 = [(right[0] - corner[0]) / 2, (right[1] - corner[1]) / 2, (right[2] - corner[2]) / 2], rayY: V3 = [(up[0] - corner[0]) / 2, (up[1] - corner[1]) / 2, (up[2] - corner[2]) / 2]
  const ray0: V3 = [corner[0] + rayX[0] + rayY[0], corner[1] + rayX[1] + rayY[1], corner[2] + rayX[2] + rayY[2]]
  if (![...eye, ...ray0, ...rayX, ...rayY].every(Number.isFinite)) return undefined
  // the last two rows of the map's matrix are the depth and w: the one is a line of the other
  const row = (i: number) => [m[i]!, m[i + 4]!, m[i + 8]!] as const, z = row(2), into = row(3)
  const slope = dot(z, into) / dot(into, into)
  const { e, n } = toUtm(at.lat, at.lng, zoneFor(at.lat, at.lng))
  return { lat: at.lat, lng: at.lng, x: c.x, y: c.y, meter, east: e, north: n, eye, ray0, rayX, rayY, wRow, depths: [slope, m[14]! - slope * m[15]!], place }
}

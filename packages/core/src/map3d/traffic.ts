/** Aircraft in the scene. TP Overlays/AdsbOverlay.cs. */
import { KEEP_SECONDS, predict, type Plane } from '../outputs/adsb/plane.ts'
import { distanceOf, type LatLng, type LatLngAlt } from '../mission/geodesy.ts'
import type { GroundAt } from './mission.ts'
import type { Vec3 } from './matrix.ts'

/** Farther from our vehicle than this is left out */
export const TRAFFIC_RANGE = 50_000
const RED = 5000
const YELLOW = 10_000
const GREEN = 20_000
/** Shown this much above the terrain when on the ground */
const CLEAR = 10
/** A far circle is still this easy to point at, in pixels */
export const LEAST_HIT = 20

export interface SceneAircraft { plane: Plane; position: LatLngAlt; distance: number; radius: number; color: readonly [number, number, number] }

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
/** The aircraft to draw, the farthest first. `smooth`: carried on from their last report. `now`: ms since 1970. */
export function sceneTraffic(planes: readonly Plane[], own: LatLng, diameter: number, smooth: boolean, now: number, ground: GroundAt): SceneAircraft[] {
  const out: SceneAircraft[] = []
  for (const plane of planes) {
    if (plane.time < now - KEEP_SECONDS * 1000 || (plane.lat === 0 && plane.lng === 0)) continue
    const position = smooth ? predict(plane, now) : { lat: plane.lat, lng: plane.lng, alt: plane.alt }
    const distance = distanceOf(own, position)
    if (distance > TRAFFIC_RANGE) continue
    const under = plane.onGround ? ground(position.lat, position.lng) : undefined
    if (under !== undefined) position.alt = Math.max(position.alt, under + CLEAR)
    out.push({ plane, position, distance, radius: diameter / 2 / (plane.onGround ? 5 : 1), color: trafficColor(distance, plane.onGround) })
  }
  return out.sort((a, b) => b.distance - a.distance)
}

const SEGMENTS = 24
/** A circle that faces the camera, as a closed line of x, y, z. */
export function facingCircle(center: Vec3, radius: number, camera: Vec3): number[] {
  const d = { x: center.x - camera.x, y: center.y - camera.y, z: center.z - camera.z }
  const length = Math.hypot(d.x, d.y, d.z) || 1
  const across = Math.hypot(d.x, d.y) / length
  const rx = across > 0.001 ? d.y / length / across : 1
  const ry = across > 0.001 ? -d.x / length / across : 0
  const ux = (ry * d.z) / length
  const uy = (-rx * d.z) / length
  const uz = (rx * d.y - ry * d.x) / length
  const out: number[] = []
  for (let i = 0; i <= SEGMENTS; i++) {
    const a = (2 * Math.PI * i) / SEGMENTS
    const c = Math.cos(a) * radius
    const s = Math.sin(a) * radius
    out.push(center.x + c * rx + s * ux, center.y + c * ry + s * uy, center.z + s * uz)
  }
  return out
}


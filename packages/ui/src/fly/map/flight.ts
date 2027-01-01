/**
 * Where the FLY map's camera goes (Director.tsx): the view each mode has of a vehicle, and the flights from one view into
 * another, into FPV and out of it by way of Chase's place behind the vehicle.
 */
import type { Map as GlMap } from 'maplibre-gl'
import { offsetFlat } from '@tgcs/core/mission/geodesy.ts'
import { DEG, easeInOutCubic, easeInQuad, easeOutCubic } from '@tgcs/core/util/math.ts'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { fovFor, TILT } from '../../map/camera.ts'
import type { Pose } from '../../map/poses.ts'
import { drawnAlt } from '../../map/quality.ts'
import { freeZoom, rigged, type MapMode } from '../../map/view-mode.ts'
import { arc, blend, eyeDistance, straight, type View } from '../../map/views.ts'
import type { Place } from './chase.ts'
import { heightOf } from './show.ts'

/** how long the camera takes from one view to another, in ms */
export const FLIGHT = 1100
/** how long the HUD over the view from the vehicle takes to come and go, in ms: it is there as the camera arrives */
export const HUD_FADE = 250
/**
 * Into FPV from a view of the map's own by way of Chase's place behind the vehicle, for TO ms, and from there on into it at once,
 * for INTO; and out of it the same way back. Through that place and not to it: faster and faster to it, and on at that speed,
 * slowing only at the end. Flown straight in, the camera came down onto the ground at a vehicle on it before the ground there
 * had come in (by the maintainer).
 */
const TO = 850, INTO = 500
/** FPV looks at a point this far before the vehicle's nose, in meters: near, so that the way there from behind it is short */
const NOSE = 2
/** an angle as -180 to 180 degrees */
const signed = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180

/** Chase's view of a vehicle, from its place behind it. */
export const chaseView = (p: Pose, place: Place, fov: number): View =>
  ({ lat: p.lat, lng: p.lng, alt: p.alt, d: place.range, bearing: p.yaw + place.angle, pitch: 90 - place.lift, roll: 0, fov })
/** FPV's, from the vehicle, rolled and pitched as it is. */
export function fpvView(p: Pose, fov: number): View {
  // a nose a little down is said as 355 degrees
  const nose = signed(p.pitch)
  return { ...offsetFlat(p, p.yaw, Math.cos(nose * DEG) * NOSE), alt: p.alt + Math.sin(nose * DEG) * NOSE, d: NOSE, bearing: p.yaw, pitch: 90 + nose, roll: signed(p.roll), fov }
}
/** From Chase and FPV the map comes back to 2D and 3D no further out than this, MapLibre's zoom: 10 on the map's bar. By the maintainer. */
const BACK_LEAST = 9
/**
 * The free views': over the vehicle, at the zoom the map had or the one it is brought back to (`lands`): at its height while
 * it goes with it (`follow`), else on the ground under it. `from`: where a flight to it began, whose bearing the tilted view
 * keeps, and whose tilt too where it is brought back.
 */
export function freeView(map: GlMap, m: MapMode, p: Pose, follow: boolean, lands: number | undefined, from?: View): View {
  const pitch = m === '2d' ? 0 : lands !== undefined && from ? from.pitch : TILT, fov = fovFor(pitch)
  const alt = drawnAlt(follow ? p.alt : map.queryTerrainElevation([p.lng, p.lat]) ?? 0)
  const zoom = lands ?? Math.max(BACK_LEAST, freeZoom(map) ?? map.getZoom())
  return { lat: p.lat, lng: p.lng, alt, d: eyeDistance(zoom, fov, p.lat, heightOf(map)), bearing: m === '2d' ? 0 : from?.bearing ?? map.getBearing(), pitch, roll: 0, fov }
}

/**
 * A flight from a view, begun then; `moving`: it took over from one that was on its way, so it starts at speed and only
 * slows in. `far`: it may have a long way over the ground, and goes out, over and in (views.ts arc), for `ms`.
 * `straight`: between Chase and FPV, the eye straight there (views.ts straight), from the view of the mode it `leaves`,
 * which goes on with the vehicle: from where that view was as it left, the camera stood still and sprang after it. `via`:
 * to that mode's view first (TO, INTO).
 */
export interface Flight { from: View; start: number; moving: boolean; far?: boolean; ms?: number; straight?: boolean; leaves?: MapMode; via?: MapMode }

/** the picture's width in its heights, and the most meters across its height on a long flight: the world twice over */
const wide = (map: GlMap) => map.getContainer().clientWidth / heightOf(map)
const most = (map: GlMap) => heightOf(map) * metersPerPixel(0, 1.5)
/** The way from one view to another far from it, out, over the ground and in again (views.ts arc), for the map's picture. */
const over = (map: GlMap, a: View, b: View) => arc(a, b, wide(map), most(map))

/** The flight a change of view from `was` to `m` begins, from the view `from`. `flying`: it takes over from one on its way. */
export function flightBetween(was: MapMode, m: MapMode, from: View, now: number, flying: boolean): Flight {
  const between = rigged(m) && rigged(was)
  const into = m === 'fpv' && !rigged(was), out = was === 'fpv' && !rigged(m)
  return {
    from, start: now, moving: flying, ...(between && { straight: true }), ...(between && !flying && { leaves: was }),
    ...(into && { via: 'chase' as const, ms: TO }),
    // back out to Chase's place as Chase to FPV goes, and from there out
    ...(out && { via: 'chase' as const, ms: INTO, straight: true, ...(!flying && { leaves: was }) }),
  }
}
/** The flight back to the vehicle (Director.tsx back), by the maintainer straight there, in a second from however far. `flying`: it takes over from one on its way. */
export const flightBack = (from: View, flying: boolean): Flight => ({ from, start: performance.now(), moving: flying, ms: 1000 })
/**
 * The flight to another vehicle, to the view of `m` that `to` gives: out, over the ground and in again, and into FPV by way of
 * Chase's place behind it.
 */
export function flightAcross(map: GlMap, from: View, m: MapMode, to: () => View, flying: boolean): Flight {
  // twice as fast as MapLibre's own flights are; no shorter than a change of view, nor more than twice that
  const ms = Math.min(2 * FLIGHT, Math.max(FLIGHT, (1000 * over(map, from, to()).long) / 2.4))
  return { from, start: performance.now(), moving: flying, far: true, ms, ...(m === 'fpv' && { via: 'chase' as const }) }
}
/**
 * A flight at `now`, on its way into the view of `m` that `target` gives: the `view` it shows; `inside`, on the way into FPV
 * but for a way to Chase's place first, whether the camera is as near arriving in the vehicle as the HUD over it takes to fade
 * in, and none on any other; and the flight from here on, `next`: this one until it is there, then the rest of the way from
 * the mode it went by way of, and then none.
 */
export function step(map: GlMap, f: Flight, now: number, m: MapMode, target: (m: MapMode, from?: View) => View): { view: View; inside: boolean | undefined; next: Flight | undefined } {
  const k = Math.min(1, (now - f.start) / (f.ms ?? FLIGHT)), by = f.moving ? easeOutCubic(k) : f.via ? easeInQuad(k) : easeInOutCubic(k)
  const from = f.leaves ? target(f.leaves) : f.from, to = target(f.via ?? m, from)
  const view = f.far ? over(map, from, to).at(by) : f.straight ? straight(from, to, by) : blend(from, to, by)
  const inside = m === 'fpv' && !f.via ? now - f.start >= (f.ms ?? FLIGHT) - HUD_FADE : undefined
  if (k < 1) return { view, inside, next: f }
  // behind the vehicle: on into it, or out, at once
  if (f.via) return { view, inside, next: { from: view, start: now, moving: true, ms: m === 'fpv' ? INTO : TO, straight: m === 'fpv', leaves: f.via } }
  return { view, inside, next: undefined }
}

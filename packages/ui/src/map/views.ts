/**
 * A camera as what it looks at, from how far and from which side, and how one such view goes over into another: what the map's
 * changes of view are worked out with. Nothing here knows of the map.
 */
import { flatDistance, northEastOf, offsetFlat } from '@tgcs/core/mission/geodesy.ts'
import { DEG } from '@tgcs/core/util/math.ts'
import { metersPerWorld } from '@tgcs/core/util/mercator.ts'

export interface View {
  /** what is looked at; meters above sea level */
  lat: number
  lng: number
  alt: number
  /** meters from the eye to it */
  d: number
  /** degrees: the way the camera looks over the ground, and its tilt as MapLibre counts it, 0 straight down and 90 level */
  bearing: number
  pitch: number
  roll: number
  /** the camera's angle of view, top to bottom, in degrees */
  fov: number
}

/** A place as the map can have it: within its latitudes, and once round. What is worked out by distances can be past either. */
export const onMap = <P extends { lat: number; lng: number }>(p: P): P =>
  ({ ...p, lat: Math.max(-85, Math.min(85, Number.isFinite(p.lat) ? p.lat : 0)), lng: Number.isFinite(p.lng) ? ((((p.lng + 180) % 360) + 360) % 360) - 180 : 0 })
/** Where the eye is. From far out and at a tilt that is past the map's edge: it is kept on it. */
export function eyeOf(v: View): { lat: number; lng: number; alt: number } {
  return onMap({ ...offsetFlat(v, v.bearing + 180, v.d * Math.sin(v.pitch * DEG)), alt: v.alt + v.d * Math.cos(v.pitch * DEG) })
}
/** How far from the middle of the picture a place is seen, in the picture's heights; Infinity where it is behind the eye. */
export function offMiddle(v: View, at: { lat: number; lng: number; alt: number }): number {
  const eye = eyeOf(v), { north, east } = northEastOf(eye, at), up = at.alt - eye.alt
  const sin = Math.sin(v.pitch * DEG), cos = Math.cos(v.pitch * DEG), turn = v.bearing * DEG
  const on = north * Math.cos(turn) + east * Math.sin(turn), right = east * Math.cos(turn) - north * Math.sin(turn)
  const deep = on * sin - up * cos, high = on * cos + up * sin
  return deep > 0 ? Math.hypot(right, high) / deep / 2 / Math.tan((v.fov * DEG) / 2) : Infinity
}
/** The same view from the same eye, whose middle is where the look comes down to a height; none where it hardly does. */
export function middleAt(v: View, alt: number): View | undefined {
  const eye = eyeOf(v), down = eye.alt - alt
  if (v.pitch >= 85 || down <= 1) return undefined
  return { ...v, ...onMap(offsetFlat(eye, v.bearing, down * Math.tan(v.pitch * DEG))), alt, d: down / Math.cos(v.pitch * DEG) }
}
/** MapLibre's zoom for an eye that far from the middle of a view `height` pixels high, and the distance for a zoom. */
export const zoomOf = (d: number, fov: number, lat: number, height: number): number => Math.log2((metersPerWorld(lat) * height) / 2 / (Math.tan((fov * DEG) / 2) * 512 * d))
export const eyeDistance = (zoom: number, fov: number, lat: number, height: number): number => (metersPerWorld(lat) * height) / 2 / (Math.tan((fov * DEG) / 2) * 512 * 2 ** zoom)
/**
 * The view `k` of the way from one to another, 0 to 1. The size things are drawn at goes evenly through its doublings, whatever
 * the two angles of view; the place looked at moves as fast across the screen all the way, so mostly while the view is wide,
 * and the turn takes the short way round.
 */
export function blend(a: View, b: View, k: number): View {
  const fov = a.fov + (b.fov - a.fov) * k, half = (f: number) => Math.tan((f * DEG) / 2)
  const from = 1 / (a.d * half(a.fov)), grows = 1 / (b.d * half(b.fov)) / from
  const u = Math.abs(Math.log(grows)) < 1e-3 ? k : (1 - grows ** -k) / (1 - 1 / grows)
  const turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180
  return {
    lat: a.lat + (b.lat - a.lat) * u, lng: a.lng + (b.lng - a.lng) * u, alt: a.alt + (b.alt - a.alt) * u, d: 1 / (from * grows ** k * half(fov)),
    bearing: a.bearing + turn * k, pitch: a.pitch + (b.pitch - a.pitch) * k, roll: a.roll + (b.roll - a.roll) * k, fov,
  }
}
/**
 * The view `k` of the way from one to another with the eye going straight from where it is to where it will be, turning as it
 * goes: between two views of a vehicle (Chase and FPV), which blend would take back and in again as their distances and tilts
 * change apart. By the maintainer.
 */
export function straight(a: View, b: View, k: number): View {
  const ea = eyeOf(a), eb = eyeOf(b), turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180
  const bearing = a.bearing + turn * k, pitch = a.pitch + (b.pitch - a.pitch) * k, d = a.d + (b.d - a.d) * k
  const eye = { lat: ea.lat + (eb.lat - ea.lat) * k, lng: ea.lng + (eb.lng - ea.lng) * k, alt: ea.alt + (eb.alt - ea.alt) * k }
  // what it looks at: as far ahead of the eye, along its look
  return { ...onMap(offsetFlat(eye, bearing, d * Math.sin(pitch * DEG))), alt: eye.alt - d * Math.cos(pitch * DEG), d, bearing, pitch, roll: a.roll + (b.roll - a.roll) * k, fov: a.fov + (b.fov - a.fov) * k }
}
/**
 * The way from one view to another that is far from it: out, over the ground and in again, so that the ground goes by no faster
 * than it can be seen, and by the shortest such way (van Wijk and Nuij, Smooth and efficient zooming and panning, 2003, as
 * MapLibre's flyTo has it). Where there is no way over the ground to speak of, the one view goes over into the other (blend).
 * `wide`: how many of its heights the picture is wide. `most`: the most meters across the picture's height on the way.
 * `long`: how long the way is: a doubling of the scale alone is a half.
 */
export function arc(a: View, b: View, wide = 1, most = Infinity): { at(k: number): View; long: number } {
  const half = (f: number) => Math.tan((f * DEG) / 2), side = Math.max(1, wide), rho = 1.42, rho2 = rho * rho
  // meters across the picture at either end, and between what the two look at
  const w0 = 2 * a.d * half(a.fov) * side, w1 = 2 * b.d * half(b.fov) * side
  const u1 = flatDistance(a, b)
  if (u1 < 1e-3 * Math.min(w0, w1)) return { at: (k) => blend(a, b, k), long: Math.abs(Math.log(w1 / w0)) / rho }
  const r = (end: boolean) => -Math.asinh((w1 * w1 - w0 * w0 + (end ? -1 : 1) * rho2 * rho2 * u1 * u1) / (2 * (end ? w1 : w0) * rho2 * u1))
  const r0 = r(false), long = (r(true) - r0) / rho
  const turn = ((((b.bearing - a.bearing) % 360) + 540) % 360) - 180
  return {
    long,
    at: (k) => {
      if (k <= 0) return a
      if (k >= 1) return b
      const s = k * long, fov = a.fov + (b.fov - a.fov) * k
      const w = Math.min((w0 * Math.cosh(r0)) / Math.cosh(r0 + rho * s), most * side)
      const u = (w0 * ((Math.cosh(r0) * Math.tanh(r0 + rho * s) - Math.sinh(r0)) / rho2)) / u1
      return {
        lat: a.lat + (b.lat - a.lat) * u, lng: a.lng + (b.lng - a.lng) * u, alt: a.alt + (b.alt - a.alt) * u, d: w / (2 * half(fov) * side),
        bearing: a.bearing + turn * k, pitch: a.pitch + (b.pitch - a.pitch) * k, roll: a.roll + (b.roll - a.roll) * k, fov,
      }
    },
  }
}

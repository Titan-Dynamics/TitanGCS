/**
 * Where the sun is over a place at a time, and what of its light comes through the air to an eye there: the tilted map's sky,
 * clouds and ground are lit by it (ui map/atmosphere.ts). The position is the Astronomical Almanac's low-precision one (a hundredth
 * of a degree until 2050); the air is Nishita's two-part one (Rayleigh and Mie, with ozone), as in Bruneton and Neyret 2008,
 * whose measures the shaders share.
 */
import { DEG } from '../util/math.ts'

/** Degrees: the azimuth clockwise from north, and the elevation over the horizon, below 0 under it. */
export interface SunPosition { azimuth: number; elevation: number }

export function sunAt(date: Date, lat: number, lng: number): SunPosition {
  // days from 2000-01-01 12:00 UTC
  const d = date.getTime() / 86_400_000 - 10_957.5
  const g = (357.529 + 0.98560028 * d) * DEG, q = 280.459 + 0.98564736 * d
  const l = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG, e = (23.439 - 0.00000036 * d) * DEG
  const ra = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), dec = Math.asin(Math.sin(e) * Math.sin(l))
  // the hour angle, from Greenwich's sidereal time
  const h = ((18.697374558 + 24.06570982441908 * d) * 15 + lng) * DEG - ra, at = lat * DEG
  const elevation = Math.asin(Math.sin(at) * Math.sin(dec) + Math.cos(at) * Math.cos(dec) * Math.cos(h))
  const azimuth = Math.atan2(-Math.sin(h), Math.tan(dec) * Math.cos(at) - Math.sin(at) * Math.cos(h))
  return { azimuth: (azimuth / DEG + 360) % 360, elevation: elevation / DEG }
}

/** The air, in meters and per meter: the shaders have the same (ui map/atmosphere-shaders.ts). */
export const AIR = {
  earth: 6_360_000, top: 6_460_000,
  /** over how many meters up each part thins by e */
  rayleighHeight: 8000, mieHeight: 1200,
  rayleigh: [5.8e-6, 13.5e-6, 33.1e-6] as const,
  /** ozone takes light away between 10 and 40 km up: what makes a twilight's zenith blue */
  ozone: [0.65e-6, 1.881e-6, 0.085e-6] as const, ozoneAt: 25_000, ozoneWide: 15_000,
} as const
/** How much the dust and water in the air scatter at sea level, per meter, by the Haze setting 0..1: clear air to a hazy day. */
export const mieOf = (haze: number): number => 3e-6 + 26e-6 * haze * haze
/**
 * How much of the ground's light the air takes on its way at sea level, per meter, by the Haze setting 0..1: with none the far
 * ground is dimmed by e through 150 km, as in the clearest air, with half of it through 19 km and with all through 8.
 */
export const dimOf = (haze: number): number => 6.7e-6 + 69e-6 * haze + 43e-6 * haze * haze

/** How far along a ray from `r` meters from the Earth's middle, `mu` the cosine of its angle from straight up, a sphere of `radius` is; NaN where it is missed. */
const sphere = (r: number, mu: number, radius: number, near: boolean): number => {
  const disc = r * r * (mu * mu - 1) + radius * radius
  return disc < 0 ? NaN : -r * mu + (near ? -1 : 1) * Math.sqrt(disc)
}

/**
 * What of the sun's light reaches an eye `altitude` meters over the sea with the sun at `elevation` degrees: red, green and
 * blue, 1 for all of it. Under the horizon the Earth is in the way, and from high up the sun is seen a little past it.
 */
export function sunLight(elevation: number, altitude: number, haze: number): [number, number, number] {
  const r = AIR.earth + Math.max(1, altitude), mu = Math.sin(elevation * DEG)
  if (!Number.isNaN(sphere(r, mu, AIR.earth, true)) && sphere(r, mu, AIR.earth, true) > 0) return [0, 0, 0]
  const far = sphere(r, mu, AIR.top, false), steps = 48, ds = far / steps
  let rayleigh = 0, mie = 0, ozone = 0
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * ds, h = Math.sqrt(r * r + t * t + 2 * r * t * mu) - AIR.earth
    rayleigh += Math.exp(-h / AIR.rayleighHeight) * ds
    mie += Math.exp(-h / AIR.mieHeight) * ds
    ozone += Math.max(0, 1 - Math.abs(h - AIR.ozoneAt) / AIR.ozoneWide) * ds
  }
  const m = mieOf(haze) * 1.1
  return [0, 1, 2].map((c) => Math.exp(-(AIR.rayleigh[c]! * rayleigh + m * mie + AIR.ozone[c]! * ozone))) as [number, number, number]
}

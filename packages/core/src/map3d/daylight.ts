/**
 * The light of a time of day: where the sun is, and how much of its light and of the sky's there is. For the tilted map and a
 * simulated vehicle's camera (ui sitl/camera/light.ts), so that both have the same sun.
 */
import { DEG } from '../util/math.ts'
import { AIR, mieOf, sunAt, sunLight } from './sun.ts'

/** Off: the plain sky; Day, GoldenHour and Night: a sun that stands still there, Day's as at half past seven in the morning; Realtime: as it is now over the place; Custom: as it is there at an hour */
export const OFF = 'Off', DAY = 'Day', GOLDEN_HOUR = 'GoldenHour', NIGHT = 'Night', REALTIME = 'Realtime', CUSTOM = 'Custom'
/** the hour for Custom by the sun over the place, 0 to 24: at 12 it is highest */
export const HOUR_DEFAULT = 17

export type Rgb = [number, number, number]
/** Directions are east, north and up. */
export interface Light {
  /** towards the sun: round from east towards north, and up, in radians */
  sunAt: [number, number]
  /** towards what lights the scene, the sun or by night the moon, and how much of its light there is */
  dir: Rgb; color: Rgb
  /** 0 by day to 1 */
  night: number
  /** how high it is, 0 for a low one to 1: under a high sun the map has a sky of its own, and else the cameras' */
  high: number
  /** How the map takes that light by day. */
  exposure: number
  /** the white balance: a camera takes the sun's light as white, however low a winter's noon is */
  white: Rgb
  /** how much of the sky's own light is seen, 1 for all: less, or it would be white down to the horizon */
  stopped: number
}
const luma = (c: Readonly<Rgb>): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
const each = (f: (i: 0 | 1 | 2) => number): Rgb => [f(0), f(1), f(2)]
const towards = (azimuth: number, elevation: number): Rgb =>
  [Math.sin(azimuth * DEG) * Math.cos(elevation * DEG), Math.cos(azimuth * DEG) * Math.cos(elevation * DEG), Math.sin(elevation * DEG)]
const ease = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Degrees: the azimuth clockwise from north, and the elevation. */
export interface Sun { azimuth: number; elevation: number }
/** The afternoon's sun, by whose light that of every time is measured (ui sitl/camera/light.ts). */
export const measureSun = (lat: number): Sun => ({ azimuth: lat >= 0 ? 235 : 305, elevation: 36 })
export function sunFor(kind: string, hour: number, lat: number, lng: number, now: Date): Sun {
  if (kind === REALTIME) return sunAt(now, lat, lng)
  // on a day of spring that has a long day everywhere
  if (kind === CUSTOM) return sunAt(new Date(Date.UTC(now.getUTCFullYear(), 3, 25) + ((Number.isFinite(hour) ? hour : HOUR_DEFAULT) - lng / 15) * 3_600_000), lat, lng)
  if (kind === GOLDEN_HOUR) return { azimuth: lat >= 0 ? 250 : 290, elevation: 3.2 }
  if (kind === NIGHT) return { azimuth: lat >= 0 ? 0 : 180, elevation: -30 }
  return { azimuth: 90, elevation: 26 }
}

export function lightOf({ azimuth, elevation }: Sun, altitude: number, haze: number): Light {
  const day = ease(-1.5, 1, elevation), night = ease(-2, -9, elevation), moon = ease(0.5, 1, night)
  const low = (1 - ease(4, 20, elevation)) * (1 - night), plain = sunLight(Math.max(elevation, -1), altitude, haze)
  // a low sun is redder to the eye than the air alone makes it: the color of it is told, not measured
  const redder: Rgb = [1.12, 0.9, 0.86]
  const through = each((i) => Math.max(0, luma(plain) + (plain[i] - luma(plain)) * (1 + 0.9 * low)) * redder[i] ** low * day)
  const dir = moon > 0 ? towards(azimuth + 150, 42) : towards(azimuth, Math.max(elevation, 0.5))
  const color: Rgb = moon > 0 ? [0.035 * moon, 0.05 * moon, 0.085 * moon] : through
  // What a camera does as the light goes: it lets more of it in, and not as much more as there is less.
  const sky = 0.2 * ease(-8, 10, elevation) + 0.012, bright = luma(color) * Math.max(0.05, dir[2]) * 1.25 + sky
  // Only a light that is about white is balanced: a low sun has next to no blue, and made up for that the picture was violet.
  const up = ease(6, 16, elevation), balance = 0.4 * up * ease(5, 18, elevation), least = 0.35 * luma(through)
  return {
    sunAt: [(90 - azimuth) * DEG, elevation * DEG], dir, color, night, high: ease(10, 22, elevation),
    exposure: Math.min(9, (1.15 / bright) ** (0.35 + 0.35 * up)) * (1 - 0.32 * low),
    stopped: 1 - 0.5 * up,
    white: each((i) => 1 + balance * (luma(through) / Math.max(through[i], least, 1e-3) - 1)),
  }
}

/**
 * What a look into the sky has of the sun's light: `up` and `round` its degrees over the horizon and round from the sun's side. One
 * scattering of the sun's light by the air and by what is in it, summed along the look (Nishita 1993), and a little for what is
 * scattered again.
 */
export function skyLight(up: number, round: number, sun: number, altitude: number, haze: number): Rgb {
  const e = up * DEG, az = round * DEG, s = sun * DEG, d = [Math.cos(e) * Math.cos(az), Math.cos(e) * Math.sin(az), Math.sin(e)] as const, to = [Math.cos(s), 0, Math.sin(s)] as const
  const o = AIR.earth + Math.max(altitude, 1), mie = mieOf(haze), sumR = [0, 0, 0], sumM = [0, 0, 0], od = [0, 0, 0]
  const hit = (z: number, along: number, square: number, radius: number): number => { const disc = along * along - square + radius * radius; return disc < 0 ? -1 : -along + z * Math.sqrt(disc) }
  const thick = (h: number) => [Math.exp(-h / AIR.rayleighHeight), Math.exp(-h / AIR.mieHeight), Math.max(0, 1 - Math.abs(h - AIR.ozoneAt) / AIR.ozoneWide)] as const
  const far = hit(1, o * d[2], o * o, AIR.top)
  for (let i = 0, t0 = 0; i < 28; i++) {
    const t1 = far * ((i + 1) / 28) ** 2, ds = t1 - t0, at = t0 + ds / 2, x = d[0] * at, y = d[1] * at, z = o + d[2] * at, square = x * x + y * y + z * z
    t0 = t1
    const here = thick(Math.max(0, Math.sqrt(square) - AIR.earth)).map((v) => v * ds), along = x * to[0] + z * to[2]
    here.forEach((v, c) => { od[c]! += v })
    if (hit(-1, along, square, AIR.earth) > 0) continue
    const step = hit(1, along, square, AIR.top) / 6, odl = [0, 0, 0]
    for (let j = 0; j < 6; j++) {
      const l = (j + 0.5) * step
      thick(Math.max(0, Math.sqrt(square + 2 * along * l + l * l) - AIR.earth)).forEach((v, c) => { odl[c]! += v * step })
    }
    for (const c of [0, 1, 2] as const) {
      const left = Math.exp(-(AIR.rayleigh[c] * (od[0]! + odl[0]!) + mie * 1.1 * (od[1]! + odl[1]!) + AIR.ozone[c] * (od[2]! + odl[2]!)))
      sumR[c]! += left * here[0]!
      sumM[c]! += left * here[1]!
    }
  }
  const mu = d[0] * to[0] + d[2] * to[2], g = 0.76, pr = 3 / (16 * Math.PI) * (1 + mu * mu)
  const pm = 3 / (8 * Math.PI) * ((1 - g * g) * (1 + mu * mu)) / ((2 + g * g) * (1 + g * g - 2 * g * mu) ** 1.5)
  return each((c) => 16 * (sumR[c]! * AIR.rayleigh[c] * (pr + 0.035) + sumM[c]! * mie * (pm + 0.035)))
}
/** What the stars and the air by themselves give a night's sky, as the shaders have it. */
export const NIGHT_SKY = [0.0035, 0.006, 0.013] as const

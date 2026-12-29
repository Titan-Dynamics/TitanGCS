/**
 * The look of the tilted map: Cinematic, with the sky, the clouds and the light of cinema.ts, or Plain, as the map was. From
 * straight above and from far out it is a map, and plain: the look comes in as the view tilts and goes as it rises. By the
 * maintainer, as an experiment.
 */
import type { Map as GlMap } from 'maplibre-gl'
import { sunAt, sunLight } from '@tgcs/core/map3d/sun.ts'
import { DEG } from '@tgcs/core/util/math.ts'
import { readSetting } from '../../stores/index.ts'
import { groundDepthOf } from '../internals.ts'

export const LOOK = 'Map_Look', LOOKS = ['Cinematic', 'Plain'] as const
/** where the sun is: as it is now over the place, low in the west, or high */
export const SUN = 'Map_Sun', SUNS = ['Afternoon', 'Golden Hour', 'Real Time', 'Set Time'] as const
/** the hour of the day by the sun over the place, 0 to 24, where the time is set */
export const TIME = 'Map_Time', TIME_DEFAULT = 17

/** from which tilt the look comes in, and at which it is all there, in degrees */
const TILT = [1, 10] as const
const ease = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const ready = new WeakSet<GlMap>(), made = new WeakSet<GlMap>()
/** The map has the look's layers (cinema.ts), and whether their programs are there: until then it is plain. */
export const hasLook = (map: GlMap): void => void made.add(map)
export const lookReady = (map: GlMap, is: boolean): void => void (is ? ready.add(map) : ready.delete(map))
/** How much of the look a map's view would have, 0..1, were it ready. */
export function lookWanted(map: GlMap): number {
  return !made.has(map) || readSetting(LOOK, LOOKS[0] as string) === 'Plain' ? 0 : 1
}
/** How much of a map's view is a scene, lit and seen through the air: none of it from straight above, where it is a map under clouds. */
export const tiltOf = (map: GlMap): number => (groundDepthOf(map) ? ease(TILT[0], TILT[1], map.getPitch()) : 0)
/** How much of the look a map's view has now, 0..1: what else is drawn of the sky, the clouds and the haze has the rest. */
export const lookOf = (map: GlMap): number => (ready.has(map) ? lookWanted(map) : 0)

/** The light of the scene. Directions are east, north and up. */
export interface Light {
  /** towards the sun: round from east towards north, and up, in radians */
  sunAt: [number, number]
  /** towards what lights the scene, the sun or by night the moon, and how much of its light there is */
  dir: [number, number, number]; color: [number, number, number]
  /** 0 by day to 1 */
  night: number
  /** 0 at noon to 1 as the sun sets */
  warm: number
  exposure: number
  /** the white balance: by day a camera takes the sun's light as white, however low a winter's noon is, and leaves a setting sun its color */
  white: [number, number, number]
  /** how much of the sky's own light is seen, 1 for all: by day less, or it would be white down to the horizon */
  stopped: number
}
const luma = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!
const towards = (azimuth: number, elevation: number): [number, number, number] =>
  [Math.sin(azimuth * DEG) * Math.cos(elevation * DEG), Math.cos(azimuth * DEG) * Math.cos(elevation * DEG), Math.sin(elevation * DEG)]

/** An hour by the sun over a place, on a day of spring that has a long day everywhere: noon is when it is highest there. */
const atHour = (hour: number, lng: number, now: Date): Date =>
  new Date(Date.UTC(now.getUTCFullYear(), 3, 25) + ((Number.isFinite(hour) ? hour : TIME_DEFAULT) - lng / 15) * 3_600_000)

export function lightAt(lat: number, lng: number, altitude: number, haze: number, map = false, now = new Date()): Light {
  // a map is seen by a sun of its own, high and from a side: the clouds over it have a lit side and a shadow
  const chosen = readSetting(SUN, SUNS[0] as string)
  const { azimuth, elevation } = map ? { azimuth: lat >= 0 ? 150 : 30, elevation: 40 }
    : chosen === 'Real Time' ? sunAt(now, lat, lng)
    : chosen === 'Set Time' ? sunAt(atHour(Number(readSetting(TIME, TIME_DEFAULT)), lng, now), lat, lng)
    : chosen === 'Midday' ? { azimuth: lat >= 0 ? 165 : 15, elevation: 58 }
    : chosen === 'Golden Hour' ? { azimuth: lat >= 0 ? 250 : 290, elevation: 5.5 }
    : { azimuth: lat >= 0 ? 235 : 305, elevation: 36 }
  const day = ease(-1.5, 1, elevation), night = ease(-2, -9, elevation), moon = ease(0.5, 1, night)
  const low = (1 - ease(4, 20, elevation)) * (1 - night), plain = sunLight(Math.max(elevation, -1), altitude, haze)
  // a low sun is redder to the eye than the air alone makes it: the color of it is told, not measured
  const through = plain.map((v, i) => Math.max(0, luma(plain) + (v - luma(plain)) * (1 + 0.9 * low)) * [1.12, 0.9, 0.86][i]! ** low * day) as [number, number, number]
  const dir = moon > 0 ? towards(azimuth + 150, 42) : towards(azimuth, Math.max(elevation, 0.5))
  const color: [number, number, number] = moon > 0 ? [0.035 * moon, 0.05 * moon, 0.085 * moon] : through
  // What a camera does as the light goes: it lets more of it in, and not as much more as there is less.
  const bright = luma(color) * Math.max(0.05, dir[2]) * 1.25 + 0.2 * ease(-8, 10, elevation) + 0.012
  const high = map ? 0 : ease(6, 16, elevation), balance = 0.4 * high
  return {
    sunAt: [(90 - azimuth) * DEG, elevation * DEG], dir, color, night,
    warm: (1 - ease(5, 18, elevation)) * (1 - night),
    // as the sun sets the picture is let go darker: the sky keeps its color, and the ground is a shape before it
    exposure: Math.min(9, (1.15 / bright) ** (0.35 + 0.35 * high)) * (1 - 0.32 * low),
    stopped: 1 - 0.5 * high,
    white: through.map((v) => 1 + balance * (luma(through) / Math.max(v, 1e-3) - 1)) as [number, number, number],
  }
}

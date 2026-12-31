/**
 * The Time of day of Map Settings: where the sun is over the map, and what its light makes of the sky (atmosphere.ts),
 * the ground and the clouds (clouds.ts). The ground has it in every view, by the maintainer: from straight above too, where
 * there is no sky. Off, by the maintainer, is the map as it was before this, and costs nothing: no layer, no pass, and the same shaders.
 */
import type { Map as GlMap } from 'maplibre-gl'
import { AFTERNOON, HOUR_DEFAULT, lightOf, OFF, REALTIME, SET_TIME, sunFor, type Light, type Rgb } from '@tgcs/core/map3d/daylight.ts'
import { cameraLight, exposureOf, shown, type CameraLight } from '../sitl/camera/light.ts'
import { readSetting } from '../stores/settings.ts'
import { cameraEye } from './eye.ts'
import { groundDepthOf } from './internals.ts'

/** what it is set to (core map3d/daylight.ts), and the hour of SetTime */
export const TIME_OF_DAY = 'Weather_TimeOfDay', HOUR = 'Weather_Hour'
export const timeOfDay = (): string => readSetting(TIME_OF_DAY, OFF as string)
/** The Haze each starts with, in percent, by the maintainer: one that is chosen has its own until Haze is changed. Off has what the map had before. */
export const hazeOf = (kind: string): number => ([AFTERNOON, REALTIME, SET_TIME].includes(kind) ? 30 : 50)
/** 17.25 as 17:15 */
export const clockOf = (hour: number): string => { const m = Math.round(hour * 60); return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}` }

/** `seen`: the light as the simulated vehicles' cameras have it, and `exposure` how much of it is let in; `clouds`: what that makes of the weather's clouds, times their colors by day */
export interface Daylight { light: Light; seen: CameraLight; exposure: number; clouds: Rgb }
/** the sky is that of an eye no higher than this, in meters: from further up it would be black */
export const SKY_FROM = 9000
const last = new WeakMap<GlMap, { of: string; is: Daylight }>()
/** The light over a map's camera now, `high` meters above the sea (camera.ts viewAltitude); worked out again only as something of it changes. */
export function daylightOf(map: GlMap, haze: number, high: number): Daylight {
  const eye = cameraEye(map), kind = timeOfDay(), hour = kind === SET_TIME ? readSetting(HOUR, HOUR_DEFAULT) : 0, now = new Date()
  const alt = Math.round(Math.min(Math.max(high, 0), SKY_FROM) / 50) * 50, lat = Math.round(eye.lat * 20) / 20, lng = Math.round(eye.lng * 20) / 20
  const of = [kind, hour, alt, lat, lng, haze, kind === REALTIME ? Math.floor(now.getTime() / 10_000) : 0].join(), was = last.get(map)
  if (was?.of === of) return was.is
  const seen = cameraLight(kind, hour, lat, lng, now), exposure = exposureOf(seen), day = exposureOf(cameraLight(AFTERNOON, hour, lat, lng, now))
  // a bright cloud, and never so dark that it is not seen
  const clouds = seen.clouds.map((v) => Math.min(1.2, Math.max(0.3, shown(v * exposure) / shown(day)))) as Rgb
  const is = { light: lightOf(sunFor(kind, hour, lat, lng, now), alt, haze), seen, exposure, clouds }
  last.set(map, { of, is })
  return is
}

/** from which tilt the sky comes in, and at which it is all there, in degrees */
const TILT = [1, 10] as const
const ready = new WeakSet<GlMap>()
/** Whether a map's sky and the light on its ground are drawn (atmosphere.ts): until they are, and with Off, it has MapLibre's sky and the plain haze. */
export const skyReady = (map: GlMap, is: boolean): void => void (is ? ready.add(map) : ready.delete(map))
const tilted = (pitch: number): number => { const t = Math.min(1, Math.max(0, (pitch - TILT[0]) / (TILT[1] - TILT[0]))); return t * t * (3 - 2 * t) }
/** How much of the sky a map's view has, 0..1: none of it from straight above. */
export const tiltOf = (map: GlMap): number => tilted(map.getPitch())
/** How much of the light is on a map's ground and clouds now, 0 or 1, however it is tilted: without it they have the plain haze. */
export const litOf = (map: GlMap): number => (ready.has(map) && groundDepthOf(map) ? 1 : 0)
/** A tint, as far as the map has it. */
export const partOf = (tint: Rgb, amount: number): Rgb => tint.map((v) => 1 + (v - 1) * amount) as Rgb

/** The light a simulated vehicle's camera has by the Time of day of Map Settings: the map's sun, and the camera's own colors times what that light is of an afternoon's. */
import { AFTERNOON, lightOf, NIGHT_SKY, OFF, skyLight, sunFor, type Rgb } from '@tgcs/core/map3d/daylight.ts'
import { DEG } from '@tgcs/core/util/math.ts'

export interface Time { kind: string; /** of SetTime */ hour: number }
/** Colors are of what each is in the afternoon. */
export interface CameraLight {
  /** towards what lights the scene: east, north, up */
  sun: Rgb
  sunlight: Rgb
  /** the sky overhead, and by the horizon on the sun's side and on the other */
  top: Rgb; toward: Rgb; away: Rgb
  clouds: Rgb
  /** how much more or less of the sunlight level ground takes, the sun being as high as it is */
  flat: number
  /** how much of the sun itself is seen: none by night, when it is the moon that shines */
  disc: number
  /** how bright the camera makes its picture, 0..1 */
  meter: number
}
const ONE: Rgb = [1, 1, 1], METER = 0.44
/** mid-morning, as in most of the imagery */
const MORNING = [150, 30, 40] as const
const direction = (azimuth: number, elevation: number): Rgb => [Math.sin(azimuth * DEG) * Math.cos(elevation * DEG), Math.cos(azimuth * DEG) * Math.cos(elevation * DEG), Math.sin(elevation * DEG)]
/** With Off: what it had before there was a time of day. The sun is in the northeast, south of the equator; NORTH's is in the southeast. */
export const PLAIN: CameraLight = { sun: direction(MORNING[1], MORNING[2]), sunlight: ONE, top: ONE, toward: ONE, away: ONE, clouds: ONE, flat: 1, disc: 1, meter: METER }
const NORTH: CameraLight = { ...PLAIN, sun: direction(MORNING[0], MORNING[2]) }
/** the haze of the camera's air */
const HAZE = 0.5
/** of what a slope that faces the sun has, level ground: what stands on it takes more (map/atmosphere-shaders.ts groundFragment) */
const facing = (up: number): number => (up + 0.45) / 1.45

/** The map's low sun is told redder than it is, and here it is all the light there is: without some of the rest the picture had no blue. */
const softer = (c: Rgb): Rgb => { const l = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; return c.map((v) => v + (l - v) * 0.35) as Rgb }

export function cameraLight(kind: string, hour: number, lat: number, lng: number, now: Date): CameraLight {
  if (kind === OFF) return lat >= 0 ? NORTH : PLAIN
  const at = sunFor(kind, hour, lat, lng, now), noon = sunFor(AFTERNOON, hour, lat, lng, now), light = lightOf(at, 0, HAZE), day = lightOf(noon, 0, HAZE)
  const of = (a: Rgb, b: Rgb): Rgb => [0, 1, 2].map((i) => Math.min(3, a[i]! / b[i]!)) as Rgb
  const sky = (up: number, round: number): Rgb => of(skyLight(up, round, at.elevation, 0, HAZE).map((v, i) => v + light.night * NIGHT_SKY[i]!) as Rgb, skyLight(up, round, noon.elevation, 0, HAZE))
  const sunlight = softer(of(light.color, day.color)), top = sky(60, 90)
  return {
    sun: light.dir, sunlight, top, toward: sky(4, 25), away: sky(4, 180), clouds: sunlight.map((v, i) => 0.7 * v + 0.3 * top[i]!) as Rgb,
    flat: facing(light.dir[2]) / facing(day.dir[2]), disc: 1 - light.night, meter: METER * (1 - 0.6 * light.night),
  }
}
/**
 * How much of the light the map lets in: as a camera here does by what it sees, but of a usual picture, which is ground, some of it
 * far, and a little sky, so that the map does not get brighter and darker as it turns.
 */
export function exposureOf(light: CameraLight): number {
  const ground = [1, 0.95, 0.87].map((v, i) => 0.13 * 3.4 * (light.sunlight[i]! * v * 0.8 * light.flat + light.top[i]! * [0.5, 0.62, 0.8][i]! * 0.24))
  const sky = [0.85, 0.89, 0.94].map((v, i) => v * (light.toward[i]! + light.away[i]!) / 2), weight = [0.2126, 0.7152, 0.0722]
  const seen = (exposure: number): number => ([[0.55, 0.1], [0.25, 0.5], [0.2, 1]] as const).reduce((sum, [part, air]) =>
    sum + part * weight.reduce((l, w, i) => l + w * shown((ground[i]! * (1 - air) + sky[i]! * air) * exposure), 0), 0)
  let low = 0.08, high = 8
  for (let i = 0; i < 24; i++) { const middle = Math.sqrt(low * high); if (seen(middle) < light.meter) low = middle; else high = middle }
  return Math.sqrt(low * high)
}
/** What is on the screen of so much light: the cameras' sensor (shaders.ts cameraFragment). */
export const shown = (light: number): number => (1 - Math.exp(-light * 1.35)) ** (1 / 2.2)
/** The light where a camera is; worked out again only as the time or the place is another. */
export class Daylight {
  #of = ''
  #is = PLAIN
  at({ kind, hour }: Time, { lat, lng }: { lat: number; lng: number }): CameraLight {
    const near = (v: number) => Math.round(v * 20) / 20, of = `${kind} ${hour} ${near(lat)} ${near(lng)} ${Math.floor(Date.now() / 10_000)}`
    if (of !== this.#of) {
      this.#of = of
      this.#is = cameraLight(kind, hour, lat, lng, new Date())
    }
    return this.#is
  }
}

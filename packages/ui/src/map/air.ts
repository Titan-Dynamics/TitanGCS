/**
 * How thick the air is over the ground, on the map (sky.ts, fog-layer.ts) and for the simulated vehicles' cameras (sitl/camera), which
 * are drawn in a worker: nothing here needs a window. There is the clear air, a little hazy by the haze that is set, and fog and rain:
 * the weather's (weather-air.ts), or the fog that much haze is. Both have the one measure of it and the same lines in their shaders.
 */
/** over how many meters up the clear air thins by e */
export const AIR_HEIGHT = 2500
/** Through so many meters of sea level's air the far ground is dimmed by e: 50 km with no Haze, 12.5 km with all of it (1). */
export const airReach = (haze: number): number => 50_000 * (1 - 0.75 * haze)
/** how much of the air's dimming each color takes, blue the most */
export const DIMS = 'vec3(0.85,1.2,1.9)'

/** How much of the light rain takes in a meter: 1.076 R^0.67 dB in a km, for R in mm/h; half of that, as a pilot is to see where they go. */
export const takenBy = (rate: number): number => (0.5 * 1.076 * rate ** 0.67) / 4343

export interface AirNow {
  /** 1 / m through which sea level's air dims by e */
  clear: number
  /** the fog: that of its foot, 1 / m over which it thins by e, and how high the foot is over the sea, m */
  fog: number; thins: number; foot: number
  /** how much of the light the rain takes in a meter */
  rain: number
}
/** One sees what has a fiftieth of its contrast left (Koschmieder): through so many times the distance that dims it by e. */
const SEEN = 3.912
/** From so far on, in m, the air is as clear as it gets: the forecast's models end at about that. */
const CLEAR = 20_000
/** Fog is as deep as this, m, and the haze of a day on which one sees some kilometers as that. */
const FOG_DEEP = 300, HAZE_DEEP = 1500

/** up to here haze is the clear air's alone, and from here on there is fog too: at 1 one sees a kilometer, which is what fog is */
export const FOG_FROM = 0.1
const SET_SEES = 1000
/** each step of it is so much thicker than the last that it looks as much more */
const STEEP = 5
/** higher than any ground: the fog that is set has its foot wherever the vehicle started from */
const ANY = 9000
const fogSet = (haze: number): number => (haze > FOG_FROM ? (SEEN / SET_SEES) * (Math.expm1((STEEP * (haze - FOG_FROM)) / (1 - FOG_FROM)) / Math.expm1(STEEP)) : 0)

/** The `haze` of the amount that is set, in percent: up to 10 it is that, and from there on 100 is as much as this, or nothing is left to see. */
const MOST = 0.6
export const hazeOf = (percent: number): number => {
  const set = Math.min(1, Math.max(0, percent / 100))
  return set > FOG_FROM ? FOG_FROM + ((set - FOG_FROM) * (MOST - FOG_FROM)) / (1 - FOG_FROM) : set
}

/** `haze`: 0..1. `weather`: how far one sees near the ground, in m, the height of the ground that is for, and the rain, mm/h. */
export function airFor(haze: number, weather?: { visibility: number; ground: number; rain: number }): AirNow {
  const clear = 1 / airReach(haze)
  if (!weather) return { clear, fog: fogSet(haze), thins: 1 / HAZE_DEEP, foot: ANY, rain: 0 }
  const rain = weather.rain > 0 ? takenBy(weather.rain) : 0, sees = Math.max(weather.visibility, 30)
  const deep = FOG_DEEP + (HAZE_DEEP - FOG_DEEP) * Math.min(1, Math.max(0, (sees - 1000) / 9000))
  // one sees less far in rain too, and the forecast knows of it: it isn't counted twice
  return { clear, fog: Math.max(0, SEEN / sees - SEEN / CLEAR - rain), thins: 1 / deep, foot: weather.ground, rain }
}
/** On by `dt` seconds towards what it is to be, and `to` itself once it is all but there: weather doesn't change at once. */
export function eased(was: AirNow | undefined, to: AirNow, dt: number): AirNow {
  if (!was || was === to) return to
  const part = 1 - Math.exp(-dt / 1.5), keys = Object.keys(to) as (keyof AirNow)[]
  if (keys.every((k) => Math.abs(to[k] - was[k]) <= 0.004 * Math.max(Math.abs(to[k]), Math.abs(was[k])))) return to
  return Object.fromEntries(keys.map((k) => [k, was[k] + (to[k] - was[k]) * part])) as unknown as AirNow
}
/** How much of the air is the weather's, 0..1, of so much of it in a meter: fog has a color of its own. */
export const foggyOf = (taken: number): number => taken / (taken + 1e-4)

/** For a shader: how thick air that thins by e every 1 / thins m is between two heights over its foot, of what it is there; and the color of far things in fog, which is bright and has less of the sky's. */
export const airShader = `float thick(float a, float b, float thins) {
  float p = max(a, 0.0) * thins, q = max(b, 0.0) * thins, up = p - q;
  return abs(up) > 0.001 ? (exp(-q) - exp(-p)) / up : exp(-p);
}
vec3 foggy(vec3 c, float much) { return mix(c, mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.45) * 1.25, much); }
`

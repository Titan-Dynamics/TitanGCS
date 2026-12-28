import type { Grid } from './weather.ts'

/**
 * Rain as radars measure it, from RainViewer (https://www.rainviewer.com/api/weather-maps-api.html): the radars of many countries put
 * together, a frame every 10 minutes, without a key, for personal, educational and small community use. Its tiles are pictures
 * in fixed colors, which are turned back into what was measured.
 */
const FRAMES = 'https://api.rainviewer.com/public/weather-maps.json'
const TILE = 512
/** a frame older than this is no use, in ms */
export const OLDEST = 45 * 60_000
/** what a step of the picture is worth: 1/3 dBZ */
export const STEPS = 3
/** weaker echoes are insects, dust and the ground, in dBZ */
const LEAST = 12
/** hail and thunderstorms, in dBZ */
export const STORM = 50

/** the colors of its "Universal Blue" for each dBZ from FIRST, as red, green, blue and alpha */
const FIRST = -10
const COLORS = (
  '63615914 66635a19 69665c1e 6c685d24 6f6b5f29 726e612e 75706234 78736439 7c75653e 7f786744 827b6949 857d6a4e 88806c54 8b826d59 8e856f5e 92887164 ' +
  '9e93756e aa9e7978 b6a97e82 c2b4828c cec08796 d2c48ba0 d6c88faa dacc93b4 ded097be 88ddeeff 6cd1ebff 51c5e8ff 36bae5ff 1baee2ff 00a3e0ff 009ad5ff ' +
  '0091caff 0088bfff 007fb4ff 0077aaff 0070a3ff 00699cff 006295ff 005b8eff 005588ff 005180ff 004e78ff 004a70ff 004768ff ffee00ff ffe000ff ffd200ff ' +
  'ffc500ff ffb700ff ffaa00ff ff9f00ff ff9500ff ff8b00ff ff8100ff ff4400ff f23600ff e62800ff d91b00ff cd0d00ff c10000ff a80000ff 8f0000ff 760000ff ' +
  '5d0000ff ffaaffff ff9fffff ff95ffff ff8bffff ff81ffff ff77ffff ff6cffff ff62ffff ff58ffff ff4effff ffffffff ffffffff ffffffff ffffffff ffffffff ' +
  'ffffffff ffffffff ffffffff ffffffff ffffffff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff ' +
  '00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff 00ff00ff'
).split(' ')

/** `pixels` are how strong the echo is, in STEPS of a dBZ, and whether a radar covers the place, over the square of the world at `left` and `top` */
export interface Radar { time: number; utc: string; left: number; top: number; span: number; size: number; pixels: Uint8Array<ArrayBuffer>; /** where its thunderstorms are, once they were looked for (stormsOf) */ storms?: Float32Array }

const known = new Map<number, number>()
const table = COLORS.map((c, i) => ({ dbz: FIRST + i, rgba: [0, 2, 4, 6].map((k) => parseInt(c.slice(k, k + 2), 16)) }))
/** The dBZ of a color, by the nearest there is: a picture's colors come back a little off where it is see-through. */
export function dbzOf(r: number, g: number, b: number, a: number): number {
  if (a < 8) return 0
  const key = ((r << 24) | (g << 16) | (b << 8) | a) >>> 0
  let found = known.get(key)
  if (found === undefined) {
    let best = Infinity
    found = 0
    for (const { dbz, rgba } of table) {
      const d = (rgba[0]! - r) ** 2 + (rgba[1]! - g) ** 2 + (rgba[2]! - b) ** 2 + (rgba[3]! - a) ** 2
      if (d < best) { best = d; found = dbz }
    }
    if (found < LEAST) found = 0
    known.set(key, found)
  }
  return found
}

/** Rain in mm/h by the usual rule (Marshall and Palmer: Z = 200 R^1.6). The shader has the same (weather-shaders.ts). */
export const rainOf = (dbz: number): number => (dbz <= 0 ? 0 : (10 ** (dbz / 10) / 200) ** (1 / 1.6))

/** The newest frame in the service's answer: when it is from and where its tiles are. */
export function frameOf(data: unknown, now: number): { time: number; path: string } | undefined {
  const { host, radar } = (data ?? {}) as { host?: unknown; radar?: { past?: { time?: unknown; path?: unknown }[] } }
  const last = Array.isArray(radar?.past) ? radar.past.at(-1) : undefined
  if (host !== 'https://tilecache.rainviewer.com' || typeof last?.time !== 'number' || typeof last.path !== 'string' || !/^\/v2\/radar\/\w+$/.test(last.path)) return
  const time = last.time * 1000
  return now - time < OLDEST ? { time, path: host + last.path } : undefined
}

/** The tiles for an area: 3 each way near a place, 600 m a pixel, or as many around one of 7500 km; and for the world all 16 of a level. */
export function radarTiles(grid: Pick<Grid, 'left' | 'top' | 'step' | 'size'>): { level: number; x: number; y: number; count: number } {
  if (grid.step >= 1 / 4) return { level: 2, x: 0, y: 0, count: 4 }
  const level = grid.step <= 1 / 64 ? 6 : 4, n = 2 ** level, half = (grid.size - 1) / 2 * grid.step
  return { level, x: Math.floor((grid.left + half) * n) - 1, y: Math.min(n - 3, Math.max(0, Math.floor((grid.top + half) * n) - 1)), count: 3 }
}

/** whether the service may be asked for so many tiles, and that it refused: counted by the interface (weather-limits.ts) */
export interface RadarLimits { mayAsk(count: number): Promise<boolean>; refused(): void }

async function pixelsOf(url: string, limits: RadarLimits, signal: AbortSignal): Promise<Uint8ClampedArray | undefined> {
  const response = await fetch(url, { signal, credentials: 'omit' })
  if (response.status === 429) limits.refused()
  if (!response.ok) return
  const image = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const context = new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, TILE, TILE)
  image.close()
  return context.getImageData(0, 0, TILE, TILE).data
}
/** The echoes of the newest frame by tile: the areas lie over each other, and one that moves on has most of its tiles already. */
const echoes = new Map<string, Promise<Uint8Array | undefined>>()
let newest = ''
function echoesOf(path: string, at: string, limits: RadarLimits, signal: AbortSignal): Promise<Uint8Array | undefined> {
  if (newest !== path) { echoes.clear(); newest = path }
  const had = echoes.get(at)
  if (had) return had
  const load = (async () => {
    const rgba = await pixelsOf(`${path}/${at}/2/0_0.png`, limits, signal)
    if (!rgba) return
    const out = new Uint8Array(TILE * TILE)
    for (let i = 0; i < out.length; i++) out[i] = Math.min(255, dbzOf(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!, rgba[i * 4 + 3]!) * STEPS)
    return out
  })()
  const forget = () => { if (echoes.get(at) === load) echoes.delete(at) }
  load.then((v) => { if (!v) forget() }, forget)
  echoes.set(at, load)
  return load
}

/** where there are radars hardly ever changes */
const covers = new Map<string, Promise<Uint8ClampedArray | undefined>>()

export async function loadRadar(grid: Grid, limits: RadarLimits, signal: AbortSignal, now = Date.now()): Promise<Radar | undefined> {
  const answer = await fetch(FRAMES, { signal, credentials: 'omit', cache: 'no-cache' })
  const frame = answer.ok ? frameOf(await answer.json(), now) : undefined
  if (!frame) return
  const { level, x, y, count } = radarTiles(grid), n = 2 ** level, size = count * TILE, pixels = new Uint8Array(size * size * 2)
  const places = Array.from({ length: count * count }, (_, i) => `${TILE}/${level}/${((x + i % count) % n + n) % n}/${y + Math.floor(i / count)}`)
  // all of them or none: one with tiles missing would be kept as if it were whole
  const missing = places.reduce((sum, at) => sum + (newest === frame.path && echoes.has(at) ? 0 : 1) + (covers.has(at) ? 0 : 1), 0)
  if (missing && !await limits.mayAsk(missing)) return
  const got = await Promise.all(places.map(async (at, i) => {
    let covered = covers.get(at)
    if (!covered) {
      covers.set(at, covered = pixelsOf(`https://tilecache.rainviewer.com/v2/coverage/0/${at}/0/0_0.png`, limits, signal))
      covered.then((v) => { if (!v) covers.delete(at) }, () => covers.delete(at))
    }
    const [echo, seen] = await Promise.all([echoesOf(frame.path, at, limits, signal).catch(() => undefined), covered.catch(() => undefined)])
    // a tile that is missing is not one without rain
    if (!echo) return false
    for (let j = 0; j < TILE; j++) for (let k = 0; k < TILE; k++) {
      const from = j * TILE + k, to = ((Math.floor(i / count) * TILE + j) * size + i % count * TILE + k) * 2
      pixels[to] = echo[from]!
      // the mask is black where no radar sees
      pixels[to + 1] = echo[from]! > 0 || (seen && seen[from * 4 + 3]! < 128) ? 255 : 0
    }
    return true
  }))
  if (!got.includes(true)) return
  return { time: frame.time, utc: new Date(frame.time).toISOString().slice(11, 16), left: x / n, top: y / n, span: count / n, size, pixels }
}

/** What a radar measured at a place, in dBZ; nothing where none covers it. */
export function echoAt({ left, top, span, size, pixels }: Radar, x: number, y: number): number | undefined {
  const i = Math.floor((x - Math.round(x - left - span / 2) - left) / span * size), j = Math.floor((y - top) / span * size)
  if (i < 0 || j < 0 || i >= size || j >= size) return
  const k = (j * size + i) * 2
  return pixels[k + 1]! >= 128 ? pixels[k]! / STEPS : undefined
}

/** Where a picture has thunderstorms: x and y of the world, one after the other. */
export function stormsOf(r: Radar): Float32Array {
  if (!r.storms) {
    const at: number[] = []
    for (let i = 0; i < r.size * r.size; i++) if (r.pixels[i * 2]! >= STORM * STEPS) at.push(r.left + (i % r.size + 0.5) / r.size * r.span, r.top + (Math.floor(i / r.size) + 0.5) / r.size * r.span)
    r.storms = Float32Array.from(at)
  }
  return r.storms
}

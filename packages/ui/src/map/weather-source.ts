import { airOfWorld, isWide, type Satellite } from './satellite.ts'
import type { Radar } from './radar.ts'
import { mayAsk, refused } from './weather-limits.ts'
import { parseField, weatherUrl, type Field, type Grid } from './weather.ts'
import type { AskPicture, FromWeather, ToWeather } from './weather.worker.ts'

// What was fetched is kept for its area and shared by the maps, so that a zoom out and in again, or FLY and PLAN, ask once.
// The satellites have a new frame every 10 to 15 minutes.
export const FRESH = 10 * 60_000
/** Open-Meteo counts each place asked for, and refuses for the rest of the day after 10 000: its models are hours apart, so it is asked by the hour. */
export const FORECAST_FRESH = 3_600_000
/** what it said before stands in for so long when it doesn't answer */
export const FORECAST_OLD = 3 * 3_600_000
/** after one that failed */
const AGAIN = 60_000
const KEPT = 16

interface Kept<T> { at: number; until: number; failed: boolean; value: Promise<T> }
function keep<T>(kept: Map<string, Kept<T>>, key: string, fresh: number, load: () => Promise<T>, failed: (value: T) => boolean, most = KEPT): Promise<T> {
  const have = kept.get(key)
  if (have && Date.now() < (have.failed ? have.until : have.at + fresh)) return have.value
  const entry: Kept<T> = { at: Date.now(), until: 0, failed: false, value: load() }
  const fails = () => { entry.failed = true; entry.until = Date.now() + AGAIN }
  entry.value.then((v) => { if (failed(v)) fails() }, fails)
  kept.delete(key)
  kept.set(key, entry)
  // the oldest goes first
  if (kept.size > most) kept.delete(kept.keys().next().value!)
  return entry.value
}

const forecasts = new Map<string, Kept<Field>>(), satellites = new Map<string, Kept<Satellite | undefined>>()

// Kept from one start to the next too, or each would ask for all of it again.
const KEY = 'weather-forecasts'
interface Stored { url: string; at: number; rows: Field['rows'] }
function stored(): Stored[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(all) ? (all as Partial<Stored>[]).filter((s): s is Stored => typeof s?.url === 'string' && typeof s.at === 'number' && s.at <= Date.now() && Date.now() - s.at < FORECAST_OLD && Array.isArray(s.rows)) : []
  } catch { return [] }
}
const fetched = new WeakMap<Field, number>()

/** The forecast of an area, an hour old at most; where there is no newer one to be had, up to FORECAST_OLD. */
export function forecastOf(grid: Grid): Promise<Field> {
  const url = weatherUrl(grid.points)
  return keep(forecasts, url, FORECAST_FRESH, async () => {
    const had = stored().find((s) => s.url === url && s.rows.length === grid.points.length)
    const before = had && { grid, rows: had.rows }
    if (before) fetched.set(before, had.at)
    if (before && Date.now() - had.at < FORECAST_FRESH) return before
    try {
      if (!mayAsk('forecast', grid.points.length)) throw new Error('429')
      const response = await fetch(url, { signal: AbortSignal.timeout(12_000), credentials: 'omit' })
      if (response.status === 429) refused('forecast', await response.text().catch(() => ''))
      if (!response.ok) throw new Error(String(response.status))
      const field = parseField(grid, await response.json())
      if (!field) throw new RangeError()
      const at = Date.now()
      fetched.set(field, at)
      try { localStorage.setItem(KEY, JSON.stringify([{ url, at, rows: field.rows }, ...stored().filter((s) => s.url !== url)].slice(0, KEPT))) } catch { /* it is asked for again at the next start */ }
      return field
    } catch (e) {
      if (before) return before
      throw e
    }
  }, (f) => Date.now() - fetched.get(f)! >= FORECAST_FRESH)
}

// The satellites' and the radars' pictures are read in a worker: some million places each, which held up the map by a frame or five
let worker: Worker | undefined, last = 0
const waiting = new Map<number, (picture: Satellite | Radar | undefined) => void>()
function pictureOf(what: AskPicture): Promise<Satellite | Radar | undefined> {
  if (!worker) {
    const w = worker = new Worker(new URL('./weather.worker.ts', import.meta.url), { type: 'module', name: 'Weather' })
    w.onmessage = ({ data }: MessageEvent<FromWeather>) => {
      if ('refused' in data) refused('radar')
      else if ('asks' in data) w.postMessage({ id: data.id, may: mayAsk('radar', data.asks) } satisfies ToWeather)
      else { waiting.get(data.id)?.(data.picture); waiting.delete(data.id) }
    }
    w.onerror = () => { for (const done of waiting.values()) done(undefined); waiting.clear() }
  }
  const id = ++last
  return new Promise((done) => { waiting.set(id, done); worker!.postMessage({ id, ...what } satisfies ToWeather) })
}

/** The satellites' picture of an area, or nothing where there is none; the forecast's temperatures tell cloud from ground. */
export function satelliteOf(grid: Grid): Promise<Satellite | undefined> {
  return keep(satellites, weatherUrl(grid.points), FRESH, async () => {
    const forecast = isWide(grid) ? undefined : await forecastOf(grid).catch(() => undefined)
    return await pictureOf({ satellite: grid, rows: forecast?.rows, around: isWide(grid) ? await airOfWorld() : undefined }) as Satellite | undefined
  }, (s) => s === undefined)
}

const radars = new Map<string, Kept<Radar | undefined>>()
/** a radar has a new frame every 10 minutes, and one that is known to be old isn't waited for */
export const RADAR_FRESH = 5 * 60_000
/** What the radars measured in an area; each is some megabytes. */
export function radarOf(grid: Grid): Promise<Radar | undefined> {
  return keep(radars, weatherUrl(grid.points), RADAR_FRESH, () => pictureOf({ radar: grid }) as Promise<Radar | undefined>, (r) => r === undefined, 5)
}

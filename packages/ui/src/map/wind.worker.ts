/** Fetches and unpacks the wind and the height of the clouds, away from the interface: a million places at a time. */
import { readGrib2 } from '@tgcs/core/weather/grib2.ts'
import { ceilingOf, type CeilingMap } from './ceiling.ts'
import { fieldIn, filesFor, HEIGHTS, pictureOf, pieceOf, STEP, type WindMap } from './wind.ts'

/** the wind at one of HEIGHTS, or without one the height of the clouds */
export interface AskWind { id: number; height?: number; time: number }
export interface GotWind { id: number; map?: WindMap | CeilingMap }

const NAME = 'weather-wind'
const keyOf = (level: string, time: number) => `https://noaa-gfs-bdp-pds.s3.amazonaws.com/kept?level=${encodeURIComponent(level)}&time=${time}`

/** how many hours back what is on the disk will do */
const BACK = 6

type Find = (index: string) => [from: number, to: number] | undefined
/** `always` for what doesn't change: it is fetched once */
async function piece(level: string, find: Find, time: number, kept: boolean, always = false): Promise<Uint8Array | undefined> {
  const disk = await caches.open(NAME).catch(() => undefined), key = keyOf(level, always ? Infinity : time)
  const had = await disk?.match(key).catch(() => undefined)
  if (had) return new Uint8Array(await had.arrayBuffer())
  if (kept) return undefined
  for (const file of filesFor(time, Date.now())) {
    const index = await fetch(file + '.idx', { signal: AbortSignal.timeout(15_000), credentials: 'omit' })
    // a run that isn't there yet
    if (!index.ok) continue
    const range = find(await index.text())
    if (!range) continue
    const answer = await fetch(file, { headers: { range: `bytes=${range[0]}-${range[1]}` }, signal: AbortSignal.timeout(60_000), credentials: 'omit' })
    // all of the file is half a gigabyte
    if (answer.status !== 206) { void answer.body?.cancel(); continue }
    const bytes = new Uint8Array(await answer.arrayBuffer())
    if (disk) {
      await disk.put(key, new Response(bytes)).catch(() => undefined)
      for (const { url } of await disk.keys().catch(() => [])) if (!(Number(new URL(url).searchParams.get('time')) >= time - BACK * STEP)) await disk.delete(url)
    }
    return bytes
  }
  return undefined
}

async function wind(height: number, time: number): Promise<WindMap | undefined> {
  const { level } = HEIGHTS[height]!
  // without a connection an earlier one will do
  for (let i = 0; i <= BACK; i++) {
    const bytes = await piece(level, (index) => pieceOf(index, level), time - i * STEP, i > 0).catch(() => undefined)
    if (!bytes) continue
    const [east, north] = readGrib2(bytes)
    if (east && north) return pictureOf(east, north)
  }
  return undefined
}

async function clouds(time: number): Promise<CeilingMap | undefined> {
  const land = await piece('surface', (index) => fieldIn(index, 'HGT', 'surface'), time, false, true), ground = land && readGrib2(land)[0]
  if (!ground) return undefined
  for (let i = 0; i <= BACK; i++) {
    const bytes = await piece('cloud ceiling', (index) => fieldIn(index, 'HGT', 'cloud ceiling'), time - i * STEP, i > 0).catch(() => undefined)
    const ceiling = bytes && readGrib2(bytes)[0]
    if (ceiling) return ceilingOf(ceiling, ground)
  }
  return undefined
}

onmessage = ({ data }: MessageEvent<AskWind>) => {
  void (data.height === undefined ? clouds(data.time) : wind(data.height, data.time)).catch(() => undefined).then((map) => {
    postMessage({ id: data.id, ...(map && { map }) } satisfies GotWind, { transfer: !map ? [] : 'pixels' in map ? [map.pixels.buffer] : [map.heights.buffer, map.ground.buffer] })
  })
}

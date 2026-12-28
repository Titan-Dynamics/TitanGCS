/** Fetches and unpacks the wind, away from the interface: a million places at a time. */
import { readGrib2 } from '@tgcs/core/weather/grib2.ts'
import { filesFor, HEIGHTS, pictureOf, pieceOf, STEP, type WindMap } from './wind.ts'

export interface AskWind { id: number; height: number; time: number }
export interface GotWind { id: number; map?: WindMap }

const NAME = 'weather-wind'
const keyOf = (level: string, time: number) => `https://noaa-gfs-bdp-pds.s3.amazonaws.com/kept?level=${encodeURIComponent(level)}&time=${time}`

/** how many hours back what is on the disk will do */
const BACK = 6

async function piece(height: number, time: number, kept: boolean): Promise<Uint8Array | undefined> {
  const { level } = HEIGHTS[height]!, disk = await caches.open(NAME).catch(() => undefined), key = keyOf(level, time)
  const had = await disk?.match(key).catch(() => undefined)
  if (had) return new Uint8Array(await had.arrayBuffer())
  if (kept) return undefined
  for (const file of filesFor(time, Date.now())) {
    const index = await fetch(file + '.idx', { signal: AbortSignal.timeout(15_000), credentials: 'omit' })
    // a run that isn't there yet
    if (!index.ok) continue
    const range = pieceOf(await index.text(), level)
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

async function wind({ height, time }: AskWind): Promise<WindMap | undefined> {
  // without a connection an earlier one will do
  for (let i = 0; i <= BACK; i++) {
    const bytes = await piece(height, time - i * STEP, i > 0).catch(() => undefined)
    if (!bytes) continue
    const [east, north] = readGrib2(bytes)
    if (east && north) return pictureOf(east, north)
  }
  return undefined
}

onmessage = ({ data }: MessageEvent<AskWind>) => {
  void wind(data).catch(() => undefined).then((map) => {
    postMessage({ id: data.id, ...(map && { map }) } satisfies GotWind, { transfer: map ? [map.pixels.buffer] : [] })
  })
}

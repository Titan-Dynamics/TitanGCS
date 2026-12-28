/** Reads what the satellites and the radars see, away from the interface: some million places each time, while the map is drawn. */
import { stormsIn } from './lightning.ts'
import { loadRadar, stormsOf, type Radar } from './radar.ts'
import { loadSatellite, type Satellite } from './satellite.ts'
import type { Grid, Reading } from './weather.ts'

export type AskPicture =
  | { satellite: Grid; rows: Reading[] | undefined; around: number[] | undefined }
  | { radar: Grid }
/** what is asked for, or whether a service may be asked for what `asks` said */
export type ToWeather = ({ id: number } & AskPicture) | { id: number; may: boolean }
/** the picture; or, as what the services allow is counted where it is kept, how many tiles it `asks` a radar's for, and that they were refused */
export type FromWeather = { id: number; picture: Satellite | Radar | undefined } | { id: number; asks: number } | { refused: true }

const WITHIN = 20_000
let last = 0
const waiting = new Map<number, (may: boolean) => void>()
const say = (what: FromWeather, transfer: Transferable[] = []) => { postMessage(what, { transfer }) }
const limits = {
  mayAsk: (asks: number) => new Promise<boolean>((done) => { waiting.set(++last, done); say({ id: last, asks }) }),
  refused: () => { say({ refused: true }) },
}

async function picture(ask: AskPicture): Promise<Satellite | Radar | undefined> {
  const signal = AbortSignal.timeout(WITHIN)
  // where the storms are is looked for here too
  if ('radar' in ask) {
    const radar = await loadRadar(ask.radar, limits, signal)
    if (radar) stormsOf(radar)
    return radar
  }
  const satellite = await loadSatellite(ask.satellite, ask.rows, signal, Date.now(), ask.around)
  if (satellite) stormsIn(satellite)
  return satellite
}

onmessage = ({ data }: MessageEvent<ToWeather>) => {
  if ('may' in data) {
    waiting.get(data.id)?.(data.may)
    waiting.delete(data.id)
    return
  }
  void picture(data).catch(() => undefined).then((got) => { say({ id: data.id, picture: got }, got ? [got.pixels.buffer] : []) })
}

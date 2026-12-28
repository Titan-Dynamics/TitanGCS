import type { CeilingMap } from './ceiling.ts'
import { timeFor, type WindMap } from './wind.ts'
import type { AskWind, GotWind } from './wind.worker.ts'

/** after it couldn't be had */
const AGAIN = 60_000
let worker: Worker | undefined, last = 0
const waiting = new Map<number, (map: GotWind['map']) => void>()
const have = new Map<number | undefined, { time: number; until: number; map: Promise<GotWind['map']> }>()

function ask(height: number | undefined, time: number): Promise<GotWind['map']> {
  if (!worker) {
    worker = new Worker(new URL('./wind.worker.ts', import.meta.url), { type: 'module', name: 'Wind' })
    worker.onmessage = ({ data }: MessageEvent<GotWind>) => { waiting.get(data.id)?.(data.map); waiting.delete(data.id) }
    worker.onerror = () => { for (const done of waiting.values()) done(undefined); waiting.clear() }
  }
  const id = ++last
  return new Promise((resolve) => { waiting.set(id, resolve); worker!.postMessage({ id, time, ...(height !== undefined && { height }) } satisfies AskWind) })
}

function shared(height: number | undefined, now: number): Promise<GotWind['map']> {
  const time = timeFor(now), had = have.get(height)
  if (had && had.time === time && now < had.until) return had.map
  const entry = { time, until: Infinity, map: ask(height, time) }
  void entry.map.then((map) => { if (!map) entry.until = Date.now() + AGAIN })
  have.set(height, entry)
  return entry.map
}

/** The wind at one of HEIGHTS now, which all maps share; nothing if it can't be had. */
export const windAt = (height: number, now = Date.now()) => shared(height, now) as Promise<WindMap | undefined>
/** How high the clouds are now, all over the world. */
export const ceilingNow = (now = Date.now()) => shared(undefined, now) as Promise<CeilingMap | undefined>

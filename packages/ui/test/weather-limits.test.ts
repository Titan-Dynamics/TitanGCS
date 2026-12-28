import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fromDisk, toDisk } from '../src/map/tile-disk.ts'
import { mayAsk, refused } from '../src/map/weather-limits.ts'

const HOUR = 3_600_000, T = Date.parse('2026-12-28T03:00:00Z')
beforeEach(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) } })
})
afterEach(() => vi.unstubAllGlobals())

it('stays under what Open-Meteo allows in a minute, an hour and a day', () => {
  let asked = 0
  const day: number[] = []
  for (let t = T; t < T + 24 * HOUR; t += 20_000) if (mayAsk('forecast', 100, t)) { asked += 100; day.push(t) }
  expect(asked).toBe(8000)
  expect(day.filter((t) => t < T + HOUR).length * 100).toBe(4000)
  expect(day.filter((t) => t < T + 60_000).length * 100).toBeLessThanOrEqual(480)
  expect(mayAsk('forecast', 100, T + 24 * HOUR + 60_000)).toBe(true)
})

it('waits after a refusal, by the limit it names', () => {
  refused('forecast', 'Daily API request limit exceeded. Please try again tomorrow.', T)
  expect(mayAsk('forecast', 1, T + HOUR - 1)).toBe(false)
  expect(mayAsk('forecast', 1, T + HOUR)).toBe(true)
  refused('forecast', 'Minutely API request limit exceeded.', T + HOUR)
  expect(mayAsk('forecast', 1, T + HOUR + 60_000)).toBe(true)
  // the clock was set back
  refused('forecast', '', T + 10 * HOUR)
  expect(mayAsk('forecast', 1, T + 2 * HOUR)).toBe(true)
})

it('counts each service on its own', () => {
  expect(mayAsk('radar', 90, T)).toBe(true)
  expect(mayAsk('radar', 20, T + 1000)).toBe(false)
  expect(mayAsk('forecast', 20, T + 1000)).toBe(true)
  expect(mayAsk('radar', 20, T + 61_000)).toBe(true)
})

it('keeps the tiles of the last frames on the disk, and lets old ones go', async () => {
  const disk = new Map<string, Response>()
  vi.stubGlobal('caches', { open: async () => ({ match: async (u: string) => disk.get(u), put: async (u: string, r: Response) => { disk.set(u, r) }, keys: async () => [...disk.keys()].map((url) => ({ url })), delete: async (u: string) => disk.delete(u) }) })
  const at = (hours: number) => `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/Layer/default/${new Date(T - hours * HOUR).toISOString().replace('.000Z', 'Z')}/m/1/0/0.png`
  disk.set(at(5), new Response('old'))
  await toDisk(at(0.5), () => new Response('new'), T)
  expect([...disk.keys()]).toEqual([at(0.5)])
  expect(await (await fromDisk(at(0.5)))!.text()).toBe('new')
})

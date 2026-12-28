/** Open-Meteo counts each place asked for and refuses after so many a day: it is asked seldom, and what it said is kept. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { weatherGrid } from '../src/map/weather.ts'

const HOUR = 3_600_000, grid = weatherGrid(0.3, 0.4, 0), other = weatherGrid(0.7, 0.4, 0)
let asked = 0, status = 200
/** as after a start of the app: only what is stored is still there */
const start = async () => { vi.resetModules(); return (await import('../src/map/weather-source.ts')).forecastOf }
beforeEach(() => {
  const kept = new Map<string, string>()
  asked = 0
  status = 200
  vi.useFakeTimers({ now: 1_700_000_000_000, toFake: ['Date'] })
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
  vi.stubGlobal('fetch', async () => {
    asked++
    const time = Math.floor(Date.now() / 1000)
    return Response.json(grid.points.map(() => ({ current: { time, interval: 900, wind_speed_10m: 7, wind_direction_10m: 90, cloud_cover: 0, rain: 0, temperature_2m: 20 } })), { status })
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

it('asks once an hour, also over a new start', async () => {
  await (await start())(grid)
  vi.setSystemTime(Date.now() + HOUR / 2)
  const forecastOf = await start()
  expect((await forecastOf(grid)).rows[0]!.wind).toBe(7)
  expect(asked).toBe(1)
})
it('keeps the wind it had when it is refused, and asks for nothing for an hour', async () => {
  await (await start())(grid)
  vi.setSystemTime(Date.now() + 1.5 * HOUR)
  status = 429
  const forecastOf = await start()
  expect((await forecastOf(grid)).rows[0]!.wind).toBe(7)
  await expect(forecastOf(other)).rejects.toThrow('429')
  vi.setSystemTime(Date.now() + HOUR / 2)
  await forecastOf(grid)
  expect(asked).toBe(2)
  status = 200
  vi.setSystemTime(Date.now() + HOUR)
  await forecastOf(other)
  expect(asked).toBe(3)
})
it('takes no wind for the present that is hours old', async () => {
  await (await start())(grid)
  vi.setSystemTime(Date.now() + 3 * HOUR)
  status = 500
  await expect((await start())(grid)).rejects.toThrow('500')
})

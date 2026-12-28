import { expect, it } from 'vitest'
import { parseField, reading, skyReading, vector, weatherGrid, weatherUrl } from '../src/map/weather.ts'

const current = { time: 1700000000, interval: 900, wind_speed_10m: 0, wind_direction_10m: 0, cloud_cover: 0, rain: 0, temperature_2m: -3 }
const now = current.time * 1000

it('keeps calm, clear, dry conditions and subzero temperatures', () => {
  expect(reading({ current }, now)).toMatchObject({ wind: 0, cloud: 0, rain: 0, temp: -3, minutes: 15, utc: '22:13' })
})

it('does not present missing, stale or invalid weather as current', () => {
  expect(reading({ current }, now + 1800000)).toBeUndefined()
  for (const change of [{ rain: null }, { cloud_cover: 101 }, { wind_speed_10m: -1 }, { interval: 0 }]) {
    expect(reading({ current: { ...current, ...change } }, now)).toBeUndefined()
  }
})

it('batches rounded locations in order and asks for wind in m/s', () => {
  const params = new URL(weatherUrl([{ lat: -27.7654, lng: 153.3301 }, { lat: 1, lng: -2 }])).searchParams
  expect(params.get('latitude')).toBe('-27.77,1.00')
  expect(params.get('longitude')).toBe('153.33,-2.00')
  expect(params.get('wind_speed_unit')).toBe('ms')
})

it('keeps the same local grid while following and wraps at the date line', () => {
  const local = weatherGrid(.5, .5, .00001)
  expect(local.points).toHaveLength(9)
  expect(weatherGrid(.500001, .5, .00001)).toEqual(local)
  const wide = weatherGrid(.999, .5, .02)
  expect(wide.points).toHaveLength(25)
  expect(wide.points[0]!.lng).toBeGreaterThan(160)
  expect(wide.points[4]!.lng).toBeLessThan(-160)
  expect(wide.points[0]!.lat).toBeGreaterThan(wide.points[20]!.lat)
})

it('a wind from the north moves south, and one from the east moves west', () => {
  const sample = reading({ current }, now)!
  expect(vector({ ...sample, wind: 5, from: 0 }).y).toBeCloseTo(5)
  expect(vector({ ...sample, wind: 5, from: 90 }).x).toBeCloseTo(-5)
  const north = (from: number) => vector({ ...sample, wind: 5, from }).y
  expect((north(359) + north(1)) / 2).toBeCloseTo(5)
})

it('rejects incomplete grids and mixed forecast intervals', () => {
  const grid = weatherGrid(.5, .5, .00001)
  const rows = grid.points.map(() => ({ current }))
  expect(parseField(grid, rows, now)?.rows).toHaveLength(9)
  expect(parseField(grid, rows.slice(1), now)).toBeUndefined()
  rows[0] = { current: { ...current, time: current.time - 900 } }
  expect(parseField(grid, rows, now)).toBeUndefined()
})

it('keeps the manual sky until cloud cover has a forecast and honours a clear forecast', () => {
  const grid = weatherGrid(.5, .5, .00001)
  const rows = grid.points.map(() => ({ current: { ...current, cloud_cover: 74 } }))
  const field = parseField(grid, rows, now)
  expect(skyReading(true, undefined)).toBeUndefined()
  expect(skyReading(true, null)).toBeUndefined()
  expect(skyReading(false, field)).toBeUndefined()
  expect(skyReading(true, field)?.cloud).toBe(74)
  rows[4]!.current.cloud_cover = 0
  expect(skyReading(true, parseField(grid, rows, now))?.cloud).toBe(0)
})

import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { readGrib2 } from '../../src/weather/grib2.ts'

// NOAA's GFS of 2026-12-27 18:00 UTC, 6 hours on: the eastward wind at 850 hPa. The values are those ECMWF's ecCodes reads from it.
const bytes = new Uint8Array(readFileSync(new URL('./gfs-850mb-east.grib2', import.meta.url)))

it('reads the wind of the world as ecCodes does', () => {
  const [field, ...more] = readGrib2(bytes)
  expect(more).toEqual([])
  expect(field).toMatchObject({ width: 360, height: 181, north: 90, west: 0, step: 1 })
  for (const [at, value] of [[0, -13.7155], [1, -13.7355], [2, -13.7555], [359, -13.6855], [360, -4.3755], [20000, 10.5145], [32580, -4.7455], [65159, 0.9345]] as const) expect(field!.values[at]).toBeCloseTo(value, 3)
  expect(field!.values.reduce((a, b) => a + b, 0)).toBeCloseTo(114947.1, 0)
})

it('reads one message after another, and refuses what is cut off or is something else', () => {
  const two = new Uint8Array(bytes.length * 2)
  two.set(bytes)
  two.set(bytes, bytes.length)
  expect(readGrib2(two)).toHaveLength(2)
  expect(() => readGrib2(bytes.subarray(0, 5000))).toThrow(RangeError)
  expect(() => readGrib2(new TextEncoder().encode('<html>there is nothing here</html>'))).toThrow(RangeError)
})

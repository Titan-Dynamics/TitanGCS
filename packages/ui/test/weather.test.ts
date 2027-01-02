import { expect, it } from 'vitest'
import { finer, OCTAVES, octaveAt, PUFFS, ROUND, squareAt } from '../src/map/cloud-map.ts'
import { cloudBaseOf, DEFAULT_BASE, nearest, parseField, PICTURE, reading, serves, skyReading, vector, weatherGrid, weatherUrl } from '../src/map/weather.ts'

const current = { time: 1700000000, interval: 900, wind_speed_10m: 0, wind_direction_10m: 0, cloud_cover: 0, rain: 0, temperature_2m: -3 }
const now = current.time * 1000

it('keeps calm, clear, dry conditions and subzero temperatures', () => {
  expect(reading({ current }, now)).toMatchObject({ wind: 0, cloud: 0, rain: 0, temp: -3, minutes: 15, utc: '22:13' })
})

it('does not present missing, stale or invalid weather as current', () => {
  expect(reading({ current }, now)?.visibility).toBeUndefined()
  expect(reading({ current: { ...current, visibility: 1200 } }, now)?.visibility).toBe(1200)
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

it('has no weather sky until realtime clouds have a forecast and honours a clear forecast', () => {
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

it('fetches once for an area, whatever the zoom within it', () => {
  const x = .9257, y = .5803
  const grids = (finest?: number) => {
    let grid = weatherGrid(x, y, .5, finest), fetched = 1
    for (let span = .5; span > 1e-6; span /= 1.3) if (!serves(grid, x, y, span, finest)) { grid = weatherGrid(x, y, span, finest); fetched++; expect(serves(grid, x, y, span, finest)).toBe(true) }
    return { grid, fetched }
  }
  expect(grids().fetched).toBeLessThanOrEqual(6) // from the whole world to a field
  expect(grids(PICTURE).fetched).toBeLessThanOrEqual(4)
  // close up it is as fine as it gets, and goes with the vehicle for tens of kilometers
  const { grid } = grids()
  expect(serves(grid, x + .0005, y, 1e-5)).toBe(true)
  expect(serves(grid, x + .01, y, 1e-5)).toBe(false)
  expect(serves(grid, x, y, .1)).toBe(false) // too small for a wide view
  expect(serves(weatherGrid(.999, .5, .01), .001, .5, .01)).toBe(true) // over the date line
})

it('puts the clouds at the height of the lowest layer that matters', () => {
  expect(cloudBaseOf(11.1, 7.2, 100, 0, 0)).toBeCloseTo(487.5) // London's stratus
  expect(cloudBaseOf(32.5, 22.2, 2, 5, 74)).toBe(8000) // Brisbane's cirrus
  expect(cloudBaseOf(4.6, 2.2, 10, 100, 17)).toBe(3000)
  expect(cloudBaseOf(5, 5, 90, 0, 0)).toBe(100) // fog
  expect(cloudBaseOf(20, NaN, 90, 0, 0)).toBe(DEFAULT_BASE)
  expect(cloudBaseOf(20, 10, 0, 0, 0)).toBe(DEFAULT_BASE)
  expect(reading({ current }, now)?.base).toBe(DEFAULT_BASE)
})

it('keeps every cloud over its place, whatever the middle and the zoom of the map', () => {
  const place = { x: .92571234, y: .58031234 }, area = { left: .9, top: .56, span: .05 }
  // where the pattern and the picture are sampled for the place, by a view of it
  const seen = (x: number, y: number, unit: number, at: [number, number, number]) => [(place.x - x) / unit * at[2] + at[0], (place.y - y) / unit * at[2] + at[1]] as const
  const turned = (x: number, y: number, unit: number, [u, v, a, b]: [number, number, number, number]) => {
    const p = (place.x - x) / unit, q = (place.y - y) / unit
    return [p * a - q * b + u, p * b + q * a + v] as const
  }
  const apart = (a: number, b: number) => Math.abs(a - b - Math.round(a - b))
  const views = [[.92571, .5803, 1], [.9257, .58, .1], [.92, .57, .013], [.9257123, .5803123, 1e-6]] as const
  for (let i = 0; i < OCTAVES.length; i++) {
    const [first, ...others] = views.map(([x, y, unit]) => turned(x, y, unit, octaveAt(i, x, y, unit)))
    for (const o of others) expect(Math.max(apart(o[0], first![0]), apart(o[1], first![1]))).toBeLessThan(1e-6)
  }
  for (const [x, y, unit] of views) expect(seen(x, y, unit, squareAt(area, x, y, unit))[0]).toBeCloseTo((place.x - .9) / .05, 6)
  // once round the world is the same cloud
  expect(apart(octaveAt(0, 1.25, .5, 1)[0], octaveAt(0, .25, .5, 1)[0])).toBeLessThan(1e-9)
})

it('has the forecast nearest to the middle of the map say how high the clouds are, above the ground there', () => {
  const grid = weatherGrid(.5, .5, .00001)
  const field = parseField(grid, grid.points.map((_, i) => ({ elevation: i * 100, current })), now)!
  expect(nearest(field, .5, .5)?.ground).toBe(400)
  expect(nearest(field, .5 + grid.step, .5)?.ground).toBe(500)
  expect(nearest(field, .7, .5)).toBeUndefined()
})

it('repeats the clouds only where the shader begins its parts again, so that they meet at the date line', () => {
  for (const [a, b] of [...OCTAVES, ...PUFFS]) expect([a % ROUND, b % ROUND].map(Math.abs)).toEqual([0, 0])
})

it('makes a pattern finer without steps, also where it repeats', () => {
  const n = 8, fine = finer(Float32Array.from({ length: n * n }, (_, i) => (i * 7919) % 13 / 13), n, 4), size = n * 4
  let most = 0
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) most = Math.max(most, Math.abs(fine[j * size + i]! - fine[j * size + (i + 1) % size]!), Math.abs(fine[j * size + i]! - fine[(j + 1) % size * size + i]!))
  expect(most).toBeLessThan(0.3)
  expect(finer(new Float32Array(n * n).fill(0.4), n, 4).every((v) => Math.abs(v - 0.4) < 1e-6)).toBe(true)
})

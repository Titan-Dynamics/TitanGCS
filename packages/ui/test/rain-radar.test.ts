import { expect, it } from 'vitest'
import { RainMap } from '../src/map/rain-map.ts'
import { dbzOf, echoAt, frameOf, radarTiles, rainOf, stormsOf, type Radar } from '../src/map/radar.ts'
import { localArea, regionArea, worldArea } from '../src/map/weather.ts'

const now = Date.parse('2026-12-28T04:00:00Z')

it('turns the colors of the tiles back into what was measured', () => {
  // the service's own table: Universal Blue
  expect(dbzOf(0, 0, 0, 0)).toBe(0)
  const [light, yellow] = [dbzOf(0x88, 0xdd, 0xee, 255), dbzOf(0xff, 0xee, 0x00, 255)]
  expect(light).toBeGreaterThanOrEqual(12)
  expect(yellow).toBeGreaterThan(light + 10)
  expect(dbzOf(0x89, 0xdd, 0xed, 255)).toBe(light) // a little off
  expect(dbzOf(206, 192, 135, 150)).toBe(0) // dust and insects
})

it('knows how hard it rains', () => {
  expect(rainOf(0)).toBe(0)
  expect(rainOf(23)).toBeCloseTo(1, 1)
  expect(rainOf(40)).toBeCloseTo(11.5, 0)
  expect(rainOf(50)).toBeCloseTo(48.6, 0)
})

it('takes the newest frame, and none that is old or from elsewhere', () => {
  const data = (time: number, host = 'https://tilecache.rainviewer.com', path = '/v2/radar/38accf032202') => ({ host, radar: { past: [{ time: 1, path: '/v2/radar/a' }, { time: time / 1000, path }] } })
  expect(frameOf(data(now - 600_000), now)).toEqual({ time: now - 600_000, path: 'https://tilecache.rainviewer.com/v2/radar/38accf032202' })
  expect(frameOf(data(now - 3_600_000), now)).toBeUndefined()
  expect(frameOf(data(now, 'https://example.com'), now)).toBeUndefined()
  expect(frameOf(data(now, undefined, '/../x'), now)).toBeUndefined()
  expect(frameOf({}, now)).toBeUndefined()
})

it('asks for few tiles, with the place well inside of them', () => {
  let all = 0
  for (const area of [localArea(0.9257, 0.5803), regionArea(0.9257, 0.5803), worldArea()]) {
    const { level, x, y, count } = radarTiles(area), n = 2 ** level
    all += count * count
    expect((0.9257 * n - x) / count).toBeGreaterThan(0.1)
    expect((0.9257 * n - x) / count).toBeLessThan(0.95)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(y + count).toBeLessThanOrEqual(n)
  }
  // 100 a minute are allowed, and there are as many again for where the radars are
  expect(all * 2).toBeLessThan(80)
})

it('has the finest measurement of a place, and tells no rain from no radar', () => {
  const radar = (span: number, dbz: number, covered: number): Radar => ({ time: now, utc: '04:00', left: 0.5 - span / 2, top: 0.5 - span / 2, span, size: 2, pixels: Uint8Array.from({ length: 8 }, (_, i) => (i % 2 ? covered : dbz * 3)) })
  const map = new RainMap()
  expect(map.at(0.5, 0.5)).toBeUndefined()
  map.set({ world: radar(1, 20, 255), local: radar(0.1, 55, 255) })
  expect(map.at(0.51, 0.51)).toBe(55)
  expect(map.at(0.8, 0.51)).toBe(20)
  map.set({ local: radar(0.1, 0, 0) })
  expect(map.at(0.51, 0.51)).toBeUndefined()
  expect(echoAt(radar(0.1, 0, 255), 0.51, 0.51)).toBe(0)
  expect(stormsOf(radar(0.1, 55, 255))).toHaveLength(8)
  expect(stormsOf(radar(0.1, 45, 255))).toHaveLength(0)
  map.dispose()
})

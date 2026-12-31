import { expect, it } from 'vitest'
import type { LngLat, Map as GlMap } from 'maplibre-gl'
import { Relief } from '../src/map/relief.ts'

const reach = 0.0005, step = 2 ** Math.ceil(Math.log2(reach / 32))
const at = [Math.round(0.17 / step) * step, Math.round(0.35 / step) * step] as const
/** A map of hills; `terrain` says whether it has them now, and `asked` how often it was asked for a height. */
const hills = (now: { terrain: boolean; asked: number } = { terrain: true, asked: 0 }) => ({
  on: () => undefined, off: () => undefined, getTerrain: () => (now.terrain ? {} : null),
  queryTerrainElevation: ({ lng, lat }: LngLat) => { now.asked++; return now.terrain ? 500 + 300 * Math.sin(lng * 900) * Math.cos(lat * 700) : null },
}) as unknown as GlMap

it('has the same ground at a place wherever the map is, so that what lies on it does not jump', () => {
  const relief = new Relief(hills(), 65)
  const seen = [0, 0.3, 0.7, 5.2, -11.6].map((moved) => {
    let frames = 0
    while (relief.update(at[0] + moved * step, at[1] - moved * step, reach)) expect(++frames).toBeLessThan(200)
    return relief.over(...at)
  })
  expect(seen[0]).toBeGreaterThan(100)
  expect(new Set(seen).size).toBe(1)
  relief.dispose()
})

it('looks nothing up on a map with no terrain, which has all of it at 0, and has its hills again with one', () => {
  const now = { terrain: false, asked: 0 }, relief = new Relief(hills(now), 65)
  const whole = () => { while (relief.update(...at, reach)); return relief.over(...at) }
  expect(relief.update(...at, reach)).toBe(false)
  expect([relief.over(...at), now.asked]).toEqual([0, 0])
  now.terrain = true
  const high = whole(), { asked } = now
  expect(high).toBeGreaterThan(100)
  now.terrain = false
  expect(relief.update(...at, reach)).toBe(false)
  expect([relief.over(...at), now.asked]).toEqual([0, asked])
  now.terrain = true
  expect(whole()).toBe(high)
  relief.dispose()
})

import { expect, it } from 'vitest'
import type { LngLat, Map as GlMap } from 'maplibre-gl'
import { draped, Relief } from '../src/map/relief.ts'

it('lies over every hill, and is flat where there is none', () => {
  const n = 9, heights = new Float32Array(n * n)
  heights[4 * n + 4] = 900
  const over = draped(heights, n)
  expect(over[4 * n + 4]).toBeCloseTo(900)
  expect(over[4 * n + 6]).toBeGreaterThan(0)
  expect(over[4 * n + 6]).toBeLessThan(900)
  expect(over[0]).toBe(0)
})

it('has the same ground at a place wherever the map is, so that what lies on it does not jump', () => {
  const map = { on: () => undefined, off: () => undefined, queryTerrainElevation: ({ lng, lat }: LngLat) => 500 + 300 * Math.sin(lng * 900) * Math.cos(lat * 700) }
  const relief = new Relief(map as unknown as GlMap, false, 65), reach = 0.0005, step = 2 ** Math.ceil(Math.log2(reach / 32))
  const at = [Math.round(0.17 / step) * step, Math.round(0.35 / step) * step] as const
  const seen = [0, 0.3, 0.7, 5.2, -11.6].map((moved) => {
    let frames = 0
    while (relief.update(at[0] + moved * step, at[1] - moved * step, reach, 3e-8)) expect(++frames).toBeLessThan(200)
    return relief.over(...at)
  })
  expect(seen[0]).toBeGreaterThan(100)
  expect(new Set(seen).size).toBe(1)
  relief.dispose()
})

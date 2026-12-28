import { expect, it } from 'vitest'
import type { LngLat, Map as GlMap } from 'maplibre-gl'
import { Relief } from '../src/map/relief.ts'

it('has the same ground at a place wherever the map is, so that what lies on it does not jump', () => {
  const map = { on: () => undefined, off: () => undefined, queryTerrainElevation: ({ lng, lat }: LngLat) => 500 + 300 * Math.sin(lng * 900) * Math.cos(lat * 700) }
  const relief = new Relief(map as unknown as GlMap, 65), reach = 0.0005, step = 2 ** Math.ceil(Math.log2(reach / 32))
  const at = [Math.round(0.17 / step) * step, Math.round(0.35 / step) * step] as const
  const seen = [0, 0.3, 0.7, 5.2, -11.6].map((moved) => {
    let frames = 0
    while (relief.update(at[0] + moved * step, at[1] - moved * step, reach)) expect(++frames).toBeLessThan(200)
    return relief.over(...at)
  })
  expect(seen[0]).toBeGreaterThan(100)
  expect(new Set(seen).size).toBe(1)
  relief.dispose()
})

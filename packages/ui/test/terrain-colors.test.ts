/** The heights for the terrain's colors (map/terrain.ts) on a map that has no terrain, as Limited's: it had none, and the ground no colors. */
import { afterEach, expect, it, vi } from 'vitest'
import type { Map as GlMap } from 'maplibre-gl'

type Load = (request: { url: string }) => Promise<{ data: ArrayBuffer | { data: Uint8ClampedArray } }>
const protocols = vi.hoisted(() => new Map<string, unknown>())
vi.mock('maplibre-gl', async (real) => ({ ...(await real<object>()), addProtocol: (name: string, load: unknown) => protocols.set(name, load) }))

import { services } from '../src/stores/index.ts'
import { COLORS, setColors } from '../src/map/terrain.ts'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('are there, and those on their way are asked for again until the map has them, or the colors are off', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray) {} })
  vi.stubGlobal('createImageBitmap', (image: unknown) => Promise.resolve(image))
  const sources = new Map<string, { tiles: string[] }>(), again: unknown[] = []
  const map = {
    getSource: (id: string) => sources.get(id), addSource: (id: string, s: { tiles: string[] }) => sources.set(id, s), removeSource: (id: string) => sources.delete(id),
    refreshTiles: (id: string, tiles: unknown) => again.push([id, tiles]),
  } as unknown as GlMap
  let loading = true
  vi.spyOn(services, 'call').mockImplementation(() => Promise.resolve({ heights: new Float32Array(128 * 128).fill(loading ? NaN : 40), loading }) as never)
  /** what the map gets for one of its tiles */
  const tile = async (x: number) => {
    const url = sources.get(COLORS)!.tiles[0]!.replace('{z}', '13').replace('{x}', String(x)).replace('{y}', '4754')
    return (await (protocols.get(url.split(':')[0]!) as Load)({ url })).data
  }

  setColors(map, true)
  expect(await tile(7585)).toHaveProperty('byteLength', 0)
  await vi.advanceTimersByTimeAsync(4000)
  expect(again).toEqual([[COLORS, [{ z: 13, x: 7585, y: 4754 }]]])
  loading = false
  // 40 m, as Terrarium has it
  expect([...(await tile(7585) as { data: Uint8ClampedArray }).data.slice(0, 4)]).toEqual([128, 40, 0, 255])
  await vi.advanceTimersByTimeAsync(8000)
  expect(again).toHaveLength(1)

  loading = true
  await tile(7586)
  setColors(map, false)
  expect(sources.size).toBe(0)
  await vi.advanceTimersByTimeAsync(8000)
  expect(again).toHaveLength(1)
})

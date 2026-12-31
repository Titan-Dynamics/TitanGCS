/** The wind's sheet over the flat map of Limited (map/wind-sheet.ts): drawn once in a frame, after the map, which is not drawn for it. */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { Map as GlMap } from 'maplibre-gl'
import { endOfFrame } from '../src/map/pace.ts'
import { LIMITED, QUALITY } from '../src/map/quality.ts'
import { windSheet } from '../src/map/wind-sheet.ts'
import { desktop } from '../src/stores/clients.ts'
import { writeSetting } from '../src/stores/settings.ts'

/** what was drawn, in turn; `redraw`: as the lines ask for it once they have moved on */
const world = vi.hoisted(() => ({ drawn: [] as string[], shown: true, redraw: () => undefined as void }))
vi.mock('three', async (real) => ({ ...(await real<object>()), WebGLRenderer: class { debug = {}; setDrawingBufferSize = vi.fn(); dispose = vi.fn(); forceContextLoss = () => world.drawn.push('gone') } }))
vi.mock('../src/map/sight.ts', () => ({ mapSight: () => ({ shown: () => world.shown }) }))
vi.mock('../src/map/scene3d.ts', () => ({ sceneOf: () => ({ main: [1] }) }))
vi.mock('../src/map/wind-layer.ts', () => ({
  windLayer: (_map: unknown, _id: string, redraw: () => void) => {
    world.redraw = redraw
    return { show: vi.fn(), draw: () => world.drawn.push('wind'), onRemove: vi.fn() }
  },
}))

const listeners = new Set<() => void>(), sheets = new Set<object>()
const map = {
  getCanvas: () => ({ clientWidth: 800, clientHeight: 600, after: (el: object) => sheets.add(el) }),
  on: (_: string, f: () => void) => listeners.add(f), off: (_: string, f: () => void) => listeners.delete(f),
} as unknown as GlMap
const drawMap = () => endOfFrame(() => {
  world.drawn.push('map')
  for (const f of listeners) f()
})
/** a few of Limited's frames; what was drawn in them */
async function frames(): Promise<string[]> {
  world.drawn.length = 0
  await vi.advanceTimersByTimeAsync(200)
  return [...world.drawn]
}
beforeAll(() => {
  vi.useFakeTimers()
  vi.spyOn(desktop, 'call').mockResolvedValue(undefined as never)
  vi.stubGlobal('document', { createElement: () => ({ dataset: {}, remove() { sheets.delete(this) } }) })
  vi.stubGlobal('window', { devicePixelRatio: 1 })
  vi.stubGlobal('requestAnimationFrame', (each: (now: number) => void) => setTimeout(() => each(performance.now()), 8))
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id))
  writeSetting(QUALITY, LIMITED)
})
beforeEach(() => { world.shown = true })
afterAll(() => {
  writeSetting(QUALITY, null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

it('is drawn once in a frame, after the map, and by itself where the map is not drawn', async () => {
  const sheet = windSheet(map)
  // no wind is known yet
  drawMap()
  expect(await frames()).toEqual(['map'])
  sheet.show({ width: 1, height: 1, west: 0, pixels: new Uint16Array(2) }, 0)
  world.redraw()
  expect(await frames()).toEqual(['wind'])
  world.redraw()
  world.redraw()
  drawMap()
  expect(await frames()).toEqual(['map', 'wind'])

  // out of sight it rests, and goes on as the map is drawn again
  world.shown = false
  world.redraw()
  expect(await frames()).toEqual([])
  world.shown = true
  drawMap()
  expect(await frames()).toEqual(['map', 'wind'])

  world.redraw()
  world.drawn.length = 0
  sheet.remove()
  expect([world.drawn, sheets.size, listeners.size]).toEqual([['gone'], 0, 0])
  expect(await frames()).toEqual([])
})

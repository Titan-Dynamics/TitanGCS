/** The frames with Limited (map/pace.ts): the same ones for all that is drawn, thirty a second at the most, with the maps at their end. */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { cancelFrame, endOfFrame, nextFrame } from '../src/map/pace.ts'
import { looksAs, type Pose } from '../src/map/poses.ts'
import { FULL, LIMITED, QUALITY } from '../src/map/quality.ts'
import { desktop } from '../src/stores/clients.ts'
import { writeSetting } from '../src/stores/settings.ts'

/** the screen's own, 120 a second */
const SCREEN = 1000 / 120
// one clock for all of them, as the frames remember when the last one was
beforeAll(() => { vi.useFakeTimers() })
afterAll(() => { vi.useRealTimers() })
beforeEach(() => {
  vi.spyOn(desktop, 'call').mockResolvedValue(undefined as never)
  vi.stubGlobal('requestAnimationFrame', (each: (now: number) => void) => setTimeout(() => each(performance.now()), SCREEN))
  vi.stubGlobal('cancelAnimationFrame', (id: ReturnType<typeof setTimeout>) => clearTimeout(id))
  writeSetting(QUALITY, LIMITED)
})
afterEach(() => {
  vi.advanceTimersByTime(1000)
  writeSetting(QUALITY, null)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
/** Draws over and over for a second; when each was drawn. */
function loops(count: number): number[][] {
  const at = Array.from({ length: count }, (): number[] => [])
  let on = true
  for (const mine of at) {
    const each = () => {
      mine.push(performance.now())
      if (on) nextFrame(each)
    }
    nextFrame(each)
  }
  vi.advanceTimersByTime(1000)
  on = false
  return at
}

it('has no more than thirty a second, the same ones for all, and with Full the screen’s own', () => {
  const [hud, radar] = loops(2)
  expect(hud!.length).toBeGreaterThan(25)
  expect(hud!.length).toBeLessThanOrEqual(31)
  expect(radar).toEqual(hud)
  vi.advanceTimersByTime(1000)
  writeSetting(QUALITY, FULL)
  expect(loops(1)[0]!.length).toBeGreaterThan(100)
})

it('draws the maps once all else has moved, leaves out what was called off, and goes on after one that fails', () => {
  const did: string[] = [], wrong: (() => void)[] = []
  vi.stubGlobal('queueMicrotask', (f: () => void) => wrong.push(f))
  endOfFrame(() => did.push('map'))
  nextFrame(() => { throw new Error('one') })
  const off = nextFrame(() => did.push('called off'))
  nextFrame(() => {
    did.push('vehicle')
    cancelFrame(off2)
    // asked for on the way: the next one's
    nextFrame(() => did.push('vehicle again'))
  })
  const off2 = nextFrame(() => did.push('called off on the way'))
  cancelFrame(off)
  vi.advanceTimersByTime(SCREEN + 1)
  expect(did).toEqual(['vehicle', 'map'])
  expect(wrong).toHaveLength(1)
  vi.advanceTimersByTime(100)
  expect(did).toEqual(['vehicle', 'map', 'vehicle again'])
})

it('a vehicle on a flat map is drawn again once it moved by half a pixel, or it or one of its lines turned', () => {
  const p: Pose = { key: 'v', lat: 0, lng: 0, alt: 50, roll: 0, pitch: 0, yaw: 359.9, bearing: 10, target: 20, course: 30, turn: 0, model: { roll: 0, pitch: 0, yaw: 0, noseUp: 0 }, name: 'quad' }
  // at zoom 14 a pixel is 4.8 m, and 2.4 m are half of one
  const north = (m: number) => ({ ...p, lat: m / 111_195 })
  expect(looksAs(p, north(2), 14)).toBe(true)
  expect(looksAs(p, north(3), 14)).toBe(false)
  expect(looksAs(p, north(2), 15)).toBe(false)
  // neither its height nor its bank is seen from above
  expect(looksAs(p, { ...p, alt: 90, roll: 20, pitch: 5 }, 14)).toBe(true)
  expect(looksAs(p, { ...p, yaw: 0.1 }, 14)).toBe(true)
  expect(looksAs(p, { ...p, yaw: 0.2 }, 14)).toBe(false)
  expect(looksAs(p, { ...p, target: 21 }, 14)).toBe(false)
  // the end of a turn over 100 m: by 2 degrees more it is 1.7 m aside
  expect(looksAs(p, { ...p, turn: 2 }, 14)).toBe(true)
  expect(looksAs(p, { ...p, turn: 2 }, 16)).toBe(false)
  expect(looksAs(p, { ...p, name: 'plane' }, 14)).toBe(false)
})

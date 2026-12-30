/** The sun's glare on the tilted map: where the sun is on the screen, and when there is any. map/sun-glare.ts, map/view-rays.ts */
import { expect, it } from 'vitest'
import { glareAt } from '../src/map/sun-glare.ts'
import { onScreen } from '../src/map/view-rays.ts'

const rad = (deg: number) => deg * Math.PI / 180
it('finds a direction on the screen, past its edge, and not behind the eye', () => {
  // a look to the north, a little down
  const rays = { ray0: [0, 1, -0.2] as [number, number, number], rayX: [0.6, 0, 0] as [number, number, number], rayY: [0, 0.08, 0.4] as [number, number, number] }
  const to = (x: number, y: number): [number, number, number] => [x * 0.6 * 3, (1 + y * 0.08) * 3, (-0.2 + y * 0.4) * 3]
  for (const [x, y] of [[0, 0], [0.5, -0.25], [-1.4, 0.9]] as const) {
    const at = onScreen(rays, to(x, y))!
    expect(at[0]).toBeCloseTo(x, 9)
    expect(at[1]).toBeCloseTo(y, 9)
  }
  expect(onScreen(rays, [0, -1, 0.2])).toBeUndefined()
})
it('has glare with the sun in the view and by its edge, and none behind, after sunset or by night', () => {
  const low = { sunAt: [0, rad(5)] as [number, number], night: 0 }
  expect(glareAt([0, 0], low)).toEqual({ all: 1, lens: 1 })
  expect(glareAt([1.2, 0], low).all).toBeGreaterThan(0)
  expect(glareAt([1.2, 0], low).lens).toBe(0)
  expect(glareAt([0, 1.6], low).all).toBe(0)
  expect(glareAt(undefined, low).all).toBe(0)
  expect(glareAt([0, 0], { sunAt: [0, rad(-2)], night: 0 }).all).toBe(0)
  expect(glareAt([0, 0], { sunAt: [0, rad(5)], night: 1 }).all).toBe(0)
  expect(glareAt([0, 0], { sunAt: [0, rad(40)], night: 0 }).all).toBeLessThan(1)
})

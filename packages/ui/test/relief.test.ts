import { expect, it } from 'vitest'
import { draped } from '../src/map/relief.ts'

it('lies over every hill, and is flat where there is none', () => {
  const n = 9, heights = new Float32Array(n * n)
  heights[4 * n + 4] = 900
  const over = draped(heights, n)
  expect(over[4 * n + 4]).toBeCloseTo(900)
  expect(over[4 * n + 6]).toBeGreaterThan(0)
  expect(over[4 * n + 6]).toBeLessThan(900)
  expect(over[0]).toBe(0)
})

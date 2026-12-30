import { describe, expect, it } from 'vitest'
import { invert, multiply, through } from '../../src/map3d/matrix.ts'
import { mieOf, sunAt, sunLight } from '../../src/map3d/sun.ts'

describe('the sun and the air', () => {
  it('has the sun where the almanac has it: low at a winter noon, high at a summer one', () => {
    const noon = (day: string) => sunAt(new Date(`${day}T20:07:00Z`), 47.5, -121.75)
    expect(noon('2026-12-28').elevation).toBeCloseTo(19.25, 0)
    expect(noon('2026-06-21').elevation).toBeCloseTo(65.9, 0)
    expect(noon('2026-06-21').azimuth).toBeGreaterThan(170)
    expect(noon('2026-06-21').azimuth).toBeLessThan(190)
  })
  it('has a low sun red and dim, a high one near white, and none under the horizon', () => {
    const high = sunLight(60, 0, 0.5), low = sunLight(3, 0, 0.5)
    expect(high[2] / high[0]).toBeGreaterThan(0.6)
    expect(low[2] / low[0]).toBeLessThan(0.2)
    expect(low[0]).toBeLessThan(high[0])
    expect(sunLight(-5, 0, 0.5)).toEqual([0, 0, 0])
  })
  it('has more in the air with more haze', () => { expect(mieOf(1)).toBeGreaterThan(mieOf(0)) })
})
it('takes a point back through a matrix, and says where there is no way back', () => {
  const m = [2, 0, 0, 0, 0, 0, 3, 0, 0, -1, 0, 0.5, 4, 5, 6, 1], back = invert(m)!
  multiply(m, back).forEach((v, i) => { expect(v).toBeCloseTo(i % 5 ? 0 : 1, 9) })
  const [x, y, z, w] = through(m, 1, 2, 3), p = through(back, x, y, z, w)
  expect(p.map((v) => v / p[3]).map((v) => Math.round(v * 1e6) / 1e6)).toEqual([1, 2, 3, 1])
  expect(invert(new Array<number>(16).fill(0))).toBeUndefined()
})

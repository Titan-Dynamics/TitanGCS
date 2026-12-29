import { describe, expect, it } from 'vitest'
import { dimOf, sunAt } from '../../src/map3d/sun.ts'

describe('the sun and the air', () => {
  it('has the sun where the almanac has it: low at a winter noon, high at a summer one', () => {
    const noon = (day: string) => sunAt(new Date(`${day}T20:07:00Z`), 47.5, -121.75)
    expect(noon('2026-12-28').elevation).toBeCloseTo(19.25, 0)
    expect(noon('2026-06-21').elevation).toBeCloseTo(65.9, 0)
  })
  it('has clear air where Haze is 0, and more of it with each step', () => {
    // it was 1 / 30 km: a third of a hill's own light was gone at 20 km with no haze chosen
    expect(Math.exp(-20_000 * dimOf(0))).toBeGreaterThan(0.85)
    for (let h = 0.1; h <= 1; h += 0.1) expect(dimOf(h)).toBeGreaterThan(dimOf(h - 0.1))
  })
})

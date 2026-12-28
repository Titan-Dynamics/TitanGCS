import { describe, expect, it } from 'vitest'
import {
  angleDiff, clamp, DEG, easeInOutCubic, easeInQuad, easeOutCubic, mod, smootherstep, smoothstep, wrap180, wrap360, wrapPi,
} from '../../src/util/math.ts'

describe('degrees', () => {
  it('DEG turns degrees into radians and back', () => {
    expect(180 * DEG).toBe(Math.PI)
    expect(Math.PI / DEG).toBe(180)
    expect(DEG).toBe(Math.PI / 180)
  })
})

describe('clamp', () => {
  it('holds a value within its bounds', () => {
    expect(clamp(5, 0, 10)).toBe(5)
    expect(clamp(-1, 0, 10)).toBe(0)
    expect(clamp(11, 0, 10)).toBe(10)
    expect(clamp(-7, -3, 3)).toBe(-3)
  })
  it('takes the low bound where they cross, and keeps NaN', () => {
    expect(clamp(5, 10, 0)).toBe(10)
    expect(clamp(NaN, 0, 1)).toBeNaN()
  })
})

describe('wrapping', () => {
  it('mod takes the sign of the divisor', () => {
    expect(mod(7, 4)).toBe(3)
    expect(mod(-1, 4)).toBe(3)
    expect(mod(-8, 4)).toBe(0)
    expect(mod(-5, 8)).toBe(3)
  })
  it('wrap360 is 0 to under 360', () => {
    expect(wrap360(0)).toBe(0)
    expect(wrap360(360)).toBe(0)
    expect(wrap360(-90)).toBe(270)
    expect(wrap360(725)).toBe(5)
    expect(wrap360(-1e-20)).toBe(0)
  })
  it('wrap180 is over -180 to 180: both ends are 180', () => {
    expect(wrap180(180)).toBe(180)
    expect(wrap180(-180)).toBe(180)
    expect(wrap180(181)).toBe(-179)
    expect(wrap180(-181)).toBe(179)
    expect(wrap180(540)).toBe(180)
    expect(wrap180(-90)).toBe(-90)
  })
  it('angleDiff is the short way round, and a half turn keeps its sign', () => {
    expect(angleDiff(10, 350)).toBe(20)
    expect(angleDiff(350, 10)).toBe(-20)
    expect(angleDiff(90, 0)).toBe(90)
    expect(angleDiff(180, 0)).toBe(180)
    expect(angleDiff(0, 180)).toBe(-180)
    expect(angleDiff(720 + 30, 0)).toBe(30)
  })
  it('wrapPi is over -PI to PI: both ends are PI', () => {
    expect(wrapPi(Math.PI)).toBe(Math.PI)
    expect(wrapPi(-Math.PI)).toBe(Math.PI)
    expect(wrapPi(0)).toBe(0)
    expect(wrapPi(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 12)
    expect(wrapPi(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2, 12)
    expect(wrapPi(5 * Math.PI + 0.25)).toBeCloseTo(-Math.PI + 0.25, 12)
  })
})

describe('easings', () => {
  const ends = [easeInOutCubic, easeOutCubic, easeInQuad, smootherstep]
  it('go from 0 to 1, and only up', () => {
    for (const f of ends) {
      expect(f(0)).toBe(0)
      expect(f(1)).toBe(1)
      for (let t = 0; t < 1; t += 0.05) expect(f(t + 0.05)).toBeGreaterThanOrEqual(f(t))
    }
  })
  it('have their shapes', () => {
    expect(easeInOutCubic(0.5)).toBe(0.5)
    expect(easeInOutCubic(0.25)).toBe(0.0625)
    expect(easeInOutCubic(0.75)).toBe(0.9375)
    expect(easeOutCubic(0.5)).toBe(0.875)
    expect(easeInQuad(0.5)).toBe(0.25)
    expect(smootherstep(0.5)).toBe(0.5)
  })
  it('smoothstep is 0 and 1 past its edges and eases between', () => {
    expect(smoothstep(10, 20, 0)).toBe(0)
    expect(smoothstep(10, 20, 10)).toBe(0)
    expect(smoothstep(10, 20, 15)).toBe(0.5)
    expect(smoothstep(10, 20, 20)).toBe(1)
    expect(smoothstep(10, 20, 99)).toBe(1)
    expect(smoothstep(0, 30, 7.5)).toBe(0.15625)
  })
})

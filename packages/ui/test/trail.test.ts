/** The lines from a vehicle: the way it came fades out as it comes up to it (map/trail.ts), the turn it is in as degrees in 100 m (map/poses.ts), and the end that goes over to another place (map/glide.ts). */
import { describe, expect, it } from 'vitest'
import { glide } from '../src/map/glide.ts'
import { turnOf } from '../src/map/poses.ts'
import { trailFade } from '../src/map/trail.ts'

describe('the way a vehicle came', () => {
  // a vehicle 2 m long, behind which Chase starts at 5 m
  const at = (behind: number, far = behind) => trailFade({ behind, far, span: 2, rest: 5 })
  it('is gone at the camera behind the vehicle, and whole at three times as far as Chase starts', () => {
    expect(at(5)).toEqual({ none: 5, whole: 15 })
    expect(at(8)).toEqual({ none: 8, whole: 15 })
  })
  it('is gone at the tail where the camera is further off, beside the vehicle or before it', () => {
    expect(at(15)).toEqual({ none: 1, whole: 15 })
    expect(at(900)).toEqual({ none: 1, whole: 15 })
    expect(at(0, 5)).toEqual({ none: 1, whole: 15 })
    expect(at(-5, 5)).toEqual({ none: 1, whole: 15 })
  })
  it('goes from the one to the other without a jump, and never ends where it begins', () => {
    let was = at(1).none
    for (let d = 1; d < 30; d += 0.05) {
      const { none, whole } = at(d)
      expect(Math.abs(none - was)).toBeLessThan(0.3)
      expect(none).toBeLessThan(whole)
      was = none
    }
  })
})

describe('the end of a line', () => {
  const a = { lat: 10, lng: 179.999, alt: 100 }, b = { lat: 10.01, lng: -179.999, alt: 200 }
  it('is where it is said to be at first, and goes over to another place, the short way round', () => {
    expect(glide(undefined, a, 16)).toBe(a)
    let at = glide(a, b, 16)
    expect(at.alt).toBeLessThan(120)
    expect(Math.abs(at.lng)).toBeGreaterThan(179.99)
    for (let i = 0; i < 200; i++) at = glide(at, b, 16)
    expect(at).toBe(b)
  })
  it('is there at once where nothing is to be eased', () => expect(glide(a, b, Infinity).alt).toBeCloseTo(200, 6))
})

describe('the turn', () => {
  it('is that of the radius its bank and speed make, right more than 0, and none with level wings or standing still', () => {
    // 20 m/s at 45 degrees: 40.8 m
    expect(turnOf(20, 45)).toBeCloseTo((100 / (400 / 9.80665)) * (180 / Math.PI), 6)
    expect(turnOf(20, -45)).toBeCloseTo(-turnOf(20, 45), 6)
    expect([turnOf(20, 0), turnOf(0.5, 30)]).toEqual([0, 0])
    expect(turnOf(1.1, 80)).toBe(360)
  })
})

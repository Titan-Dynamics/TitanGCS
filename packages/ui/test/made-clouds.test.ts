/** The Decorative clouds that the map and the simulated vehicles' cameras both have (made-clouds.ts). */
import { describe, expect, it } from 'vitest'
import { toUtm, zoneFor } from '@tgcs/core/map3d/frame.ts'
import { MADE_COVER, MADE_SPEED, madeBase, madeCover, madeFrom, madeOver } from '../src/map/made-clouds.ts'

const SPAN = 14_000, FINER = [1, 3.1, 11, 0.13]
/** where a point some meters off is in each sampling, 0..1 */
const seen = (from: number[], x: number, y: number) => FINER.flatMap((k, i) => [x, y].map((v, j) => { const at = from[i * 2 + j]! + (v / SPAN) * k; return at - Math.floor(at) }))
const near = (a: number[], b: number[]) => { for (const [i, v] of a.entries()) { const d = Math.abs(v - b[i]!); expect(Math.min(d, 1 - d)).toBeLessThan(1e-6) } }

describe('the Decorative clouds', () => {
  const [lat, lng, time] = [34.1744, -118.481, 1_798_675_200]
  it('are over the same place for a map’s eye and a camera that is somewhere else', () => {
    const map = { lat, lng }, camera = { lat: lat + 0.02, lng: lng - 0.03 }, zone = zoneFor(lat, lng)
    const a = toUtm(map.lat, map.lng, zone), b = toUtm(camera.lat, camera.lng, zone)
    // a camera has its places from a point that it may be far from
    const from = madeOver(camera.lat, camera.lng, time, 5200, -31_000)
    near(seen(madeOver(map.lat, map.lng, time), 900, 4000), seen(from, 900 + a.e - b.e + 5200, 4000 + a.n - b.n - 31_000))
  })
  it('go with the wind', () => {
    const [x, y] = [7, 2], after = 600
    near(seen(madeOver(lat, lng, time), 0, 0), seen(madeOver(lat, lng, time + after), x * after, y * after))
    expect(MADE_SPEED).toBeCloseTo(Math.hypot(x, y))
  })
  it('stay at one height over a flight, and over a vehicle that comes near them', () => {
    expect(madeBase(300, 500)).toBe(2700)
    expect(madeBase(300, 1700)).toBe(2700)
    expect(madeBase(300, 4000)).toBe(5000)
  })
  it('are gone before the eye comes to them', () => {
    expect(madeCover(2400)).toBe(MADE_COVER)
    expect(madeCover(550)).toBeCloseTo(MADE_COVER / 2)
    expect(madeCover(200)).toBe(0)
    expect(madeCover(-500)).toBe(0)
  })
  it('have a camera’s own place where it says nothing else', () => { near(madeFrom(0, 0), [0, 0, 0.31, 0.31, 0.57, 0.57, 0.71, 0.71]) })
})

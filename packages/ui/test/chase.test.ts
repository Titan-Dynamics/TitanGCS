import { expect, it } from 'vitest'
import { MercatorCoordinate } from 'maplibre-gl'
import { chaseOf } from '../src/fly/map/chase.ts'
import { along } from '../src/fly/map/show.ts'

it('starts as near as makes the model as large in the picture, by its height or by its width where that is less', () => {
  /** how long a model of 2 m is in a picture 1 high, seen from there at 60 degrees */
  const shown = (range: number) => 2 / (2 * range * Math.tan(Math.PI / 6))
  const wide = chaseOf(() => 2, () => 0.5).place, narrow = chaseOf(() => 2, () => 2).place
  expect(shown(wide.range)).toBeCloseTo(0.4)
  expect(shown(narrow.range) * 2).toBeCloseTo(0.32)
})
it('comes nearer and goes further within its limits, and starts again behind the vehicle', () => {
  const chase = chaseOf(() => 1, () => 0.5), first = chase.place.range
  for (let i = 0; i < 100; i++) chase.closer(0.5)
  expect(chase.place.range).toBeCloseTo(0.8)
  for (let i = 0; i < 100; i++) chase.closer(2)
  expect(chase.place.range).toBeCloseTo(60)
  chase.reset()
  expect(chase.place).toEqual({ range: first, angle: 0, lift: 5.7 })
})
it('stays over the ground by going higher round the vehicle, from where a drag goes on, and comes back down as it climbs', () => {
  const chase = chaseOf(() => 1, () => 0.5), { range } = chase.place, height = () => range * Math.sin((chase.place.lift * Math.PI) / 180)
  // the vehicle stands on the ground, its middle 0.05 m over it
  chase.ground(-0.05)
  expect(height() + 0.05).toBeCloseTo(0.3)
  const low = chase.place.lift
  // dragged down it stays there, and the first of a drag up is up
  for (let i = 0; i < 50; i++) chase.turn(0, -10)
  expect(chase.place.lift).toBeCloseTo(low)
  chase.turn(0, 10)
  expect(chase.place.lift).toBeCloseTo(low + 3)
  chase.reset()
  chase.turn(20, 0)
  expect(chase.place.lift).toBeCloseTo(low)
  chase.ground(-50)
  expect(chase.place).toEqual({ range, angle: 8, lift: 5.7 })
  // no ground is known
  chase.ground(-Infinity)
  expect(chase.place.lift).toBe(5.7)
})
it('looks through the vehicle, wherever along the look the middle of the map’s own view is', () => {
  const at = (p: { lat: number; lng: number; alt: number }) => MercatorCoordinate.fromLngLat([p.lng, p.lat], p.alt)
  const each = at({ lat: 34, lng: -118, alt: 100 }).meterInMercatorCoordinateUnits()
  for (const [bearing, pitch] of [[0, 84.3], [200, 54], [77, 114], [300, 96]] as const) {
    const v = { lat: 34, lng: -118, alt: 100, d: 0.6, bearing, pitch, roll: 0, fov: 60 }
    const eye = at(along(v, -v.d)), to = at(along(v, 600 - v.d)), middle = at(v), k = v.d / 600
    // the line from the eye to a point 600 m on passes within a millimeter of the vehicle
    const off = Math.hypot(eye.x + (to.x - eye.x) * k - middle.x, eye.y + (to.y - eye.y) * k - middle.y, eye.z + (to.z - eye.z) * k - middle.z)
    expect(off / each).toBeLessThan(0.001)
    expect(Math.hypot(eye.x - middle.x, eye.y - middle.y, eye.z - middle.z) / each).toBeCloseTo(0.6, 3)
  }
})

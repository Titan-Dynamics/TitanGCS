import { expect, it } from 'vitest'
import { offsetFlat } from '@tgcs/core/mission/geodesy.ts'
import { eyeOf, middleAt, offMiddle, type View } from '../src/map/views.ts'

/** a map of its own, whose middle is on the ground */
const ground: View = { lat: -27.76, lng: 153.33, alt: 10, d: 1000, bearing: 30, pitch: 60, roll: 0, fov: 40 }

it('has a vehicle high over the ground in the middle where it is seen there, however far its place on the ground is from that', () => {
  // on the look, 300 m over the ground: 520 m nearer the eye, over the ground
  const vehicle = { ...offsetFlat(ground, 30 + 180, 300 * Math.tan(Math.PI / 3)), alt: 310 }
  expect(offMiddle(ground, vehicle)).toBeCloseTo(0, 3)
  // right over the middle it is seen far up the picture: 260 m over the look, 850 m ahead
  expect(offMiddle(ground, { ...ground, alt: 310 })).toBeCloseTo(259.8 / 850 / 2 / Math.tan((20 * Math.PI) / 180), 2)
})
it('is a half at the edge of the picture, and nowhere behind the eye', () => {
  const edge = 1000 * Math.tan((20 * Math.PI) / 180)
  expect(offMiddle(ground, { ...offsetFlat(ground, 120, edge), alt: 10 })).toBeCloseTo(0.5, 3)
  expect(offMiddle(ground, { ...offsetFlat(ground, 30 + 180, 3000), alt: 10 })).toBe(Infinity)
})
it('takes the middle of a view up along the look and leaves the eye where it is, back and forth', () => {
  const up = middleAt(ground, 310)!, eye = eyeOf(ground), now = eyeOf(up)
  expect(up.d).toBeCloseTo(400, 3)
  expect(now.alt).toBeCloseTo(eye.alt, 6)
  expect(now.lat).toBeCloseTo(eye.lat, 6)
  expect(now.lng).toBeCloseTo(eye.lng, 6)
  expect(middleAt(up, 10)!.d).toBeCloseTo(1000, 3)
  // the look does not come down to it
  expect(middleAt(ground, 600)).toBeUndefined()
  expect(middleAt({ ...ground, pitch: 88 }, 0)).toBeUndefined()
})

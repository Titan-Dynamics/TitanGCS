import { expect, it } from 'vitest'
import { chaseOf } from '../src/fly/map/chase.ts'

it('starts as near as fills the picture with the model, by its height or by its width where that is less', () => {
  /** how long a model of 2 m is in a picture 1 high, seen from there at 60 degrees */
  const shown = (range: number) => 2 / (2 * range * Math.tan(Math.PI / 6))
  const wide = chaseOf(() => 2, () => 0.5).place, narrow = chaseOf(() => 2, () => 2).place
  expect(shown(wide.range)).toBeCloseTo(0.9)
  expect(shown(narrow.range) * 2).toBeCloseTo(0.73)
})
it('comes nearer and goes further within its limits, and starts again behind the vehicle', () => {
  const chase = chaseOf(() => 1, () => 0.5), first = chase.place.range
  for (let i = 0; i < 100; i++) chase.closer(0.5)
  expect(chase.place.range).toBeCloseTo(0.7)
  for (let i = 0; i < 100; i++) chase.closer(2)
  expect(chase.place.range).toBeCloseTo(60)
  chase.reset()
  expect(chase.place).toEqual({ range: first, angle: 0, lift: 5.7 })
})

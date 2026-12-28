import { expect, it } from 'vitest'
import { SWAP, SWAP_AFTER, swapped, type Swap } from '../src/map/airspace/swap.ts'

/** a look every 10 ms for so long */
const after = (s: Swap, ms: number, rig: boolean, always = false): Swap => {
  let now = s
  for (let t = 10; t <= ms; t += 10) now = swapped(now, rig, always, s.at + t)
  return now
}
const seen = (s: Swap) => [s.lights, s.models].map((v) => Number(v.toFixed(1)))

it('has models in 2D and 3D, and lights in Chase and FPV once the camera is there', () => {
  const free = swapped(undefined, false, false, 0)
  expect(seen(free)).toEqual([0, 1])
  const waits = after(free, SWAP_AFTER, true)
  expect(seen(waits)).toEqual([0, 1])
  expect(seen(after(waits, SWAP / 2, true))).toEqual([0.5, 0.5])
  const there = after(waits, SWAP + 50, true)
  expect(seen(there)).toEqual([1, 0])
  // and back at once
  expect(seen(after(there, SWAP / 2, false))).toEqual([0.5, 0.5])
  expect(seen(after(there, SWAP + 50, false))).toEqual([0, 1])
})
it('keeps the models beside the lights where they are always shown, and changes that at once', () => {
  const both = after(swapped(undefined, false, true, 0), SWAP_AFTER + SWAP + 50, true, true)
  expect(seen(both)).toEqual([1, 1])
  expect(seen(after(both, SWAP + 50, true))).toEqual([1, 0])
})

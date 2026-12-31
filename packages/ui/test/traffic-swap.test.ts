import { expect, it } from 'vitest'
import { SWAP, SWAP_AFTER, swapped, type Swap } from '../src/map/airspace/swap.ts'

/** a look every 10 ms for so long */
const after = (s: Swap, ms: number, rig: boolean, always = false): Swap => {
  let now = s
  for (let t = 10; t <= ms; t += 10) now = swapped(now, rig, always, s.at + t)
  return now
}
const marks = (s: Swap) => Number(s.marks.toFixed(1))

it('has models in 2D and 3D, and marks in Chase and FPV once the camera is there', () => {
  const free = swapped(undefined, false, false, 0)
  expect(marks(free)).toBe(0)
  const waits = after(free, SWAP_AFTER, true)
  expect(marks(waits)).toBe(0)
  expect(marks(after(waits, SWAP / 2, true))).toBe(0.5)
  const there = after(waits, SWAP + 50, true)
  expect(marks(there)).toBe(1)
  // and back at once
  expect(marks(after(there, SWAP / 2, false))).toBe(0.5)
  expect(marks(after(there, SWAP + 50, false))).toBe(0)
})
it('has no marks where the models are always shown, and changes that at once', () => {
  const always = after(swapped(undefined, false, true, 0), SWAP_AFTER + SWAP + 50, true, true)
  expect(marks(always)).toBe(0)
  const off = after(always, SWAP + 50, true)
  expect(marks(off)).toBe(1)
  expect(marks(after(off, SWAP + 50, true, true))).toBe(0)
})

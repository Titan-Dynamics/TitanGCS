import { expect, it } from 'vitest'
import { SWAP, SWAP_AFTER, swapped, type Swap } from '../src/map/airspace/swap.ts'

/** a look every 10 ms for so long */
const after = (s: Swap, ms: number, rig: boolean, always = false): Swap => {
  let now = s
  for (let t = 10; t <= ms; t += 10) now = swapped(now, rig, always, s.at + t)
  return now
}
const lights = (s: Swap) => Number(s.lights.toFixed(1))

it('has models in 2D and 3D, and lights in Chase and FPV once the camera is there', () => {
  const free = swapped(undefined, false, false, 0)
  expect(lights(free)).toBe(0)
  const waits = after(free, SWAP_AFTER, true)
  expect(lights(waits)).toBe(0)
  expect(lights(after(waits, SWAP / 2, true))).toBe(0.5)
  const there = after(waits, SWAP + 50, true)
  expect(lights(there)).toBe(1)
  // and back at once
  expect(lights(after(there, SWAP / 2, false))).toBe(0.5)
  expect(lights(after(there, SWAP + 50, false))).toBe(0)
})
it('has no lights where the models are always shown, and changes that at once', () => {
  const always = after(swapped(undefined, false, true, 0), SWAP_AFTER + SWAP + 50, true, true)
  expect(lights(always)).toBe(0)
  const off = after(always, SWAP + 50, true)
  expect(lights(off)).toBe(1)
  expect(lights(after(off, SWAP + 50, true, true))).toBe(0)
})

import { expect, it } from 'vitest'
import { Lightning, lightAt, stormsIn } from '../src/map/lightning.ts'
import { stormOf, type Satellite } from '../src/map/satellite.ts'

const picture = (storm: number): Satellite => {
  const pixels = new Uint8Array(4 * 4 * 4)
  pixels[(2 * 4 + 1) * 4 + 3] = storm
  return { frames: [], level: 5, left: 0.5, top: 0.4, span: 0.04, size: 4, pixels }
}

it('takes only the coldest tops for a storm', () => {
  expect(stormOf(-65, 28)).toBe(1)
  expect(stormOf(-35, 28)).toBe(0) // high cloud
  expect(stormOf(-65, -20)).toBe(0) // over the ice of the poles
})

it('flashes where the storm is, and never where there is none', () => {
  const storm = picture(255)
  expect([...stormsIn(storm)].map((v) => +v.toFixed(4))).toEqual([0.515, 0.425])
  const run = (pictures: Satellite[], x: number) => {
    const lightning = new Lightning(() => 0.5)
    const seen: { t: number; x: number }[] = []
    for (let t = 0, was = 0; t < 60_000; t += 16) {
      const { flash } = lightning.at(pictures, x, 0.42, 0.02, t)
      if (flash && !was) seen.push({ t, x: flash.x })
      was = flash?.light ?? 0
    }
    return seen
  }
  const seen = run([storm], 0.51)
  expect(seen.length).toBeGreaterThan(10)
  expect(seen.every((f) => Math.abs(f.x - 0.515) < 1e-4)).toBe(true)
  expect(run([storm], 0.6)).toEqual([])
  expect(run([picture(0)], 0.51)).toEqual([])
})

it('never lights up more than three times in a second, however soon the next comes', () => {
  const lightning = new Lightning(() => 0)
  const lit: number[] = []
  for (let t = 0, was = 0; t < 30_000; t += 5) {
    const light = lightning.at([picture(255)], 0.515, 0.425, 0.02, t).flash?.light ?? 0
    if (light > was + 0.2) lit.push(t)
    was = light
  }
  expect(lit.length).toBeGreaterThan(20)
  for (const t of lit) expect(lit.filter((u) => u >= t && u < t + 1000).length).toBeLessThanOrEqual(3)
  expect(lightAt(-1)).toBe(0)
  expect(lightAt(700)).toBe(0)
})

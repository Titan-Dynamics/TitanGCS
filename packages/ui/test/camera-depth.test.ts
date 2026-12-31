import { expect, it } from 'vitest'
import { NEAR, timesFor } from '../src/map/camera.ts'

it('draws the ground under a vehicle the map is zoomed in on, however high that is', () => {
  // the camera over the middle of the view, that middle over the sea, in meters: the ground is as far under it at the most
  for (const [away, middle] of [[145, 2000], [145, 150], [40, 6000], [3000, 2000], [50_000, 100], [20, -400]] as const) {
    expect(away * timesFor(away, middle)).toBeGreaterThan(away + middle)
  }
  // no further than that needs, for the depth to stay fine
  expect(timesFor(3000, 2000)).toBe(4)
  expect(timesFor(145, 2000)).toBe(32)
})
it('has the ground read back from its depth where it is, for the clouds to be before or behind it', () => {
  // as MapLibre packs it (terrain_depth.fragment.glsl), as 8 bits keep it, and as weather-shaders.ts past reads it
  const digits = (z: number) => [2 ** 24, 65536, 256, 1].map((by) => z * by - Math.floor(z * by)).map((v, i, all) => Math.round((v - (i ? all[i - 1]! / 256 : 0)) * 255))
  const back = (kept: number[]) => kept.map((v) => v + 0.5 * (Number(v >= 127.5) + Number(v >= 128.5))).reduce((sum, v, i) => sum + v / 256 / [2 ** 24, 65536, 256, 1][i]!, 0)
  for (const times of [4, 8, 16, 32]) {
    const x = (times + NEAR) / (times - NEAR), y = (-2 * times * NEAR) / (times - NEAR)
    // of the way to the middle of the view, from hills to valleys
    for (let w = 0.75; w < 1.5; w += 0.0001) expect(Math.abs(y / (back(digits(x + y / w)) - x) - w), `at ${w} of ${times}`).toBeLessThan(0.0003)
  }
})

import { expect, it } from 'vitest'
import { timesFor } from '../src/map/camera.ts'

it('draws the ground under a vehicle the map is zoomed in on, however high that is', () => {
  // the camera over the middle of the view, that middle over the sea, in meters: the ground is as far under it at the most
  for (const [away, middle] of [[145, 2000], [145, 150], [40, 6000], [3000, 2000], [50_000, 100], [20, -400]] as const) {
    expect(away * timesFor(away, middle)).toBeGreaterThan(away + middle)
  }
  // no further than that needs, for the depth to stay fine
  expect(timesFor(3000, 2000)).toBe(4)
  expect(timesFor(145, 2000)).toBe(32)
})

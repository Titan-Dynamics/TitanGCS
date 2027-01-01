import { MercatorCoordinate } from 'maplibre-gl'
import { expect, it } from 'vitest'
import { groundCamera, NEAR, timesFor } from '../src/map/camera.ts'
import { atFarEnd } from '../src/map/models/math.ts'
import { floorUnder } from '../src/map/weather-layer.ts'

it('draws an aircraft that is farther than the map draws at its far end, where it was on the screen', () => {
  // a place so far along the look, from a picture that begins at 0.3 m and ends at 300 km
  const near = 0.3, far = 300_000, place = (away: number) => [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, (far + near) / (far - near), 1, 40, 9, (away * (far + near) - 2 * far * near) / (far - near), away]
  for (const away of [299_999, 300_000, 300_001, 340_000, 460_000]) {
    const at = atFarEnd(place(away)), [z, w] = [Math.fround(at[14]!), Math.fround(at[15]!)]
    // inside, as the graphics card has it
    expect(z / w).toBeLessThan(1)
    expect(z / w).toBeGreaterThan(0.9999995)
    expect([at[12], at[13], at[15]]).toEqual([40, 9, away])
    // and the whole of its model
    expect(at[10]! / at[11]!).toBeCloseTo(at[14]! / at[15]!, 12)
  }
  // one that is nearer is where it was
  const nearer = place(100_000)
  expect(atFarEnd(nearer)).toBe(nearer)
})
it('has the shade of the ground by the camera on a plane that is under it, however low the camera is', () => {
  expect(floorUnder(430, 480)).toBe(430)
  // the ground as it is said to be, higher than the camera, or not loaded yet
  expect(floorUnder(431, 430.5)).toBe(429.5)
  expect(floorUnder(null, 500)).toBe(0)
  // under the sea's level
  expect(floorUnder(0, -2)).toBe(-3)
})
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
it('has the ground’s own tiles chosen for a camera straight over the ground: for a level look MapLibre took it to be at no height, and drew the far ground in a few tiles', () => {
  // an FPV camera 600 m from the middle of its view, which is at its own height, 330 m over the ground
  const worldSize = 512 * 2 ** 16, eye = { lat: 46, lng: 7.7, alt: 3100 }, camera = { zoom: 16, cameraToCenterDistance: 1040, worldSize }
  const g = groundCamera(camera, eye, 330), each = MercatorCoordinate.fromLngLat([7.7, 46], 0).meterInMercatorCoordinateUnits() * worldSize
  // where the eye is, the ground under it in the middle, and as far from that as the eye is high
  expect([g.center.lat, g.center.lng, g.elevation, g.pitch, g.pitchInRadians]).toEqual([46, 7.7, 2770, 0, 0])
  expect(g.cameraToCenterDistance / each).toBeCloseTo(330, 6)
  // what is as far is as large: the zoom is deeper by as much as the middle is nearer
  expect(2 ** g.zoom * g.cameraToCenterDistance).toBeCloseTo(2 ** 16 * 1040, 3)
  // and whichever way the nose is, where the middle of the driven camera's view goes with it
  expect(groundCamera({ ...camera, zoom: 14.5, cameraToCenterDistance: 1040 * 2 ** 1.5 }, eye, 330).zoom).toBeCloseTo(g.zoom, 9)
  expect(groundCamera(camera, eye, 1).zoom - g.zoom).toBeCloseTo(Math.log2(330), 9)
})

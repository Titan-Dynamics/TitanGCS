/** The Time of day of the map: where the sun is, and what its light makes of the ground and the clouds. map/daylight.ts */
import type { Map as GlMap } from 'maplibre-gl'
import { describe, expect, it } from 'vitest'
import { AFTERNOON, GOLDEN_HOUR, lightOf, OFF, REALTIME, SET_TIME, skyLight, sunFor } from '@tgcs/core/map3d/daylight.ts'
import { clockOf, litOf, partOf, skyReady, tiltOf } from '../src/map/daylight.ts'
import { cameraLight, exposureOf, PLAIN, shown, type CameraLight } from '../src/sitl/camera/light.ts'

const now = new Date('2026-12-30T03:00:00Z'), [lat, lng] = [-27.5, 153]
const light = (kind: string, hour = 12) => lightOf(sunFor(kind, hour, lat, lng, now), 100, 0.5)

describe('the time of day', () => {
  it('has the sun highest at 12 by the sun wherever the place is, and under the horizon at midnight', () => {
    for (const place of [-120, 0, 153]) {
      const up = (hour: number) => sunFor(SET_TIME, hour, 47, place, now).elevation
      expect(up(12)).toBeGreaterThan(up(11))
      expect(up(12)).toBeGreaterThan(up(13))
      expect(up(0)).toBeLessThan(-10)
    }
  })
  it('has it where it is now with Realtime: near noon at 03:00 UTC in Brisbane, and night over London', () => {
    expect(sunFor(REALTIME, 0, lat, lng, now).elevation).toBeGreaterThan(70)
    expect(sunFor(REALTIME, 0, 51.5, 0, now).elevation).toBeLessThan(-20)
  })
  it('has the map’s own sky under a high sun, and the cameras’ under a low one and by night', () => {
    expect([light(AFTERNOON), light(GOLDEN_HOUR), light(SET_TIME, 0)].map((l) => l.high)).toEqual([1, 0, 0])
  })
  it('never turns a low sun’s light blue, morning or evening', () => {
    for (let hour = 4; hour <= 20; hour += 0.1) {
      const { color, white, night } = light(SET_TIME, hour), { sunlight } = cameraLight(SET_TIME, hour, lat, lng, now)
      for (const v of white) { expect(v, `at ${hour}`).toBeGreaterThan(0.85); expect(v, `at ${hour}`).toBeLessThan(1.5) }
      if (night > 0) continue
      expect(color[2] * white[2], `at ${hour}`).toBeLessThanOrEqual(color[0] * white[0] + 1e-9)
      if (sunFor(SET_TIME, hour, lat, lng, now).elevation < 30) expect(sunlight[2], `at ${hour}`).toBeLessThanOrEqual(sunlight[0] + 1e-9)
    }
  })
  it('lets more light in as there is less, and leaves a night dark', () => {
    const [noon, golden, night] = ([[AFTERNOON, 12], [GOLDEN_HOUR, 12], [SET_TIME, 0]] as const).map(([kind, hour]) => cameraLight(kind, hour, lat, lng, now)) as [CameraLight, CameraLight, CameraLight]
    expect(exposureOf(golden)).toBeGreaterThan(exposureOf(noon))
    expect(exposureOf(night)).toBeGreaterThan(exposureOf(golden))
    const cloud = (l: CameraLight) => Math.max(...l.clouds.map((v) => shown(v * exposureOf(l))))
    expect(cloud(night)).toBeLessThan(cloud(noon) * 0.75)
  })
  it('has the sky blue overhead by day, and red by the horizon under a setting sun', () => {
    const [r, , b] = skyLight(60, 90, 40, 0, 0.5), low = skyLight(3, 0, 2, 0, 0.5)
    expect(b).toBeGreaterThan(r * 1.5)
    expect(low[0]).toBeGreaterThan(low[2] * 2)
    expect(Math.max(...skyLight(60, 90, -20, 0, 0.5))).toBeLessThan(0.001)
  })
  it('gives a simulated vehicle’s camera the map’s sun, and the light it always had with Off', () => {
    expect(cameraLight(OFF, 12, lat, lng, now)).toBe(PLAIN)
    const noon = cameraLight(AFTERNOON, 12, lat, lng, now), dir = light(AFTERNOON).dir
    noon.sun.forEach((v, i) => { expect(v).toBeCloseTo(dir[i]!, 9) })
    for (const c of [noon.sunlight, noon.top, noon.toward, noon.away]) for (const v of c) expect(v).toBeCloseTo(1, 9)
    const golden = cameraLight(GOLDEN_HOUR, 12, lat, lng, now), night = cameraLight(SET_TIME, 0, lat, lng, now)
    expect(golden.sunlight[0]).toBeGreaterThan(golden.sunlight[2] * 2)
    expect(Math.max(...night.sunlight, ...night.top)).toBeLessThan(0.2)
    // no sun is seen, and the picture is let be dark
    expect([night.disc, night.meter < PLAIN.meter]).toEqual([0, true])
  })
  it('lights the ground from straight above as at a tilt, where alone there is a sky', () => {
    const at = (pitch: number) => ({ getPitch: () => pitch, terrain: { _fboDepthTexture: { texture: {} } } }) as unknown as GlMap
    const [above, tilted] = [at(0), at(50)]
    expect([litOf(above), litOf(tilted)]).toEqual([0, 0])
    for (const map of [above, tilted]) skyReady(map, true)
    expect([litOf(above), litOf(tilted)]).toEqual([1, 1])
    expect([tiltOf(above), tiltOf(tilted)]).toEqual([0, 1])
    skyReady(above, false)
    expect(litOf(above)).toBe(0)
  })
  it('tints as far as the map has the light', () => { expect(partOf([0.5, 1, 1.2], 0.5)).toEqual([0.75, 1, 1.1]) })
  it('writes the hour as a clock', () => { expect([0, 6.25, 17, 23.999, 24].map(clockOf)).toEqual(['00:00', '06:15', '17:00', '24:00', '24:00']) })
})

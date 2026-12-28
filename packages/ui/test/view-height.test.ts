import type { Map as GlMap } from 'maplibre-gl'
import { expect, it } from 'vitest'
import { fovFor, viewHeight } from '../src/map/camera.ts'

const map = (zoom: number, pitch: number) => ({
  getZoom: () => zoom, getPitch: () => pitch, getVerticalFieldOfView: () => fovFor(pitch), getBearing: () => 0,
  getCenter: () => ({ lat: -27.75, lng: 153.25 }), getCenterElevation: () => 0, getContainer: () => ({ clientHeight: 800 }),
}) as unknown as GlMap

it('has the view from above come under the clouds as it zooms in, though its camera is far off', () => {
  expect(viewHeight(map(18, 0))).toBeLessThan(500)
  expect(viewHeight(map(14, 0))).toBeGreaterThan(3000)
  // no jump as it tilts, and lower as it looks to the side
  expect(viewHeight(map(16, 1))).toBeCloseTo(viewHeight(map(16, 0)), -1)
  expect(viewHeight(map(16, 60))).toBeCloseTo(viewHeight(map(16, 0)) / 2, 0)
})

import { expect, test } from 'vitest'
import type { Map as GlMap } from 'maplibre-gl'
import { mapInView, offerMap, viewNow, viewOf } from '../src/map/capture.ts'

// a map of 800 by 600 pixels over the Sepulveda Basin, north up, flat: what viewOf reads of MapLibre's
function fakeMap(visible = true): GlMap {
  const center = { lat: 34.1766, lng: -118.4828 }, perPixel = 0.0001
  return {
    getContainer: () => ({ clientWidth: visible ? 800 : 0, clientHeight: visible ? 600 : 0, checkVisibility: () => visible }),
    getCenter: () => center, getZoom: () => 15, getBearing: () => 0, getPitch: () => 0,
    unproject: ([x, y]: [number, number]) => ({ lat: center.lat + (300 - y) * perPixel, lng: center.lng + (x - 400) * perPixel }),
  } as unknown as GlMap
}

test('a plugin sees the FLY map where both FLY and PLAN are shown, PLAN alone when it is the one open, and none otherwise', () => {
  const fly = fakeMap(), plan = fakeMap()
  let flyShown = false, planShown = true
  const offers = [offerMap(plan, 'plan', () => planShown), offerMap(fly, 'fly', () => flyShown)]
  expect(mapInView()?.screen).toBe('plan')
  flyShown = true
  expect(mapInView()?.screen).toBe('fly')
  flyShown = planShown = false
  expect(mapInView()).toBeUndefined()
  expect(() => viewNow()).toThrow('No map is shown')
  for (const off of offers) off()
})

test('a map out of sight, or with no size, is not seen', () => {
  const off = offerMap(fakeMap(false), 'fly', () => true)
  expect(mapInView()).toBeUndefined()
  off()
})

test('the view has the picture’s corners, clockwise from its top left, and its size', () => {
  const v = viewOf(fakeMap(), 'fly', 640, 480)
  expect(v.corners[0]).toEqual({ lat: 34.1766 + 0.03, lng: -118.4828 - 0.04 })
  expect(v.corners[2]).toEqual({ lat: 34.1766 - 0.03, lng: -118.4828 + 0.04 })
  expect(v.corners[1].lat).toBeCloseTo(v.corners[0].lat)
  expect(v.corners[1].lng).toBeCloseTo(v.corners[2].lng)
  expect(v).toMatchObject({ screen: 'fly', zoom: 15, bearing: 0, pitch: 0, width: 640, height: 480 })
})

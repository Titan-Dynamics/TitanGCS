import { expect, test } from 'vitest'
import type { Map as GlMap } from 'maplibre-gl'
import { isRound, mapInView, offerMap, viewNow, viewOf } from '../src/map/capture.ts'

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

// the Earth as a globe from `zoom`, seen from straight above 34 north, in a map of 800 by 600 pixels with MapLibre's 36.87 degrees across its height
function globe(zoom: number): GlMap {
  const rad = Math.PI / 180, lat0 = 34 * rad, r = 512 * 2 ** zoom / (2 * Math.PI) / Math.cos(lat0), eye = r + 300 / Math.tan(36.87 / 2 * rad)
  return {
    getContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
    unproject: ([px, py]: [number, number]) => {
      // where the ray through the pixel meets the ball, or its edge where it goes past: x east, y north, z toward the eye
      const x = px - 400, y = 300 - py, f = eye - r, a = x * x + y * y + f * f, t = (eye * f - Math.sqrt(Math.max(0, (eye * f) ** 2 - a * (eye * eye - r * r)))) / a
      const [e, n, u] = [x * t / r, y * t / r, (eye - f * t) / r]
      const lat = Math.asin(Math.max(-1, Math.min(1, u * Math.sin(lat0) + n * Math.cos(lat0))))
      return { lat: lat / rad, lng: -118 + Math.atan2(e, u * Math.cos(lat0) - n * Math.sin(lat0)) / rad }
    },
  } as unknown as GlMap
}

test('a picture of the map zoomed out to a globe is not given, as its places are not between its corners', () => {
  expect(isRound(globe(3))).toBe(true)
  expect(isRound(globe(5))).toBe(true)
  // MapLibre has it flat from 12 on: by 11 nothing is seen of the difference
  expect(isRound(globe(11))).toBe(false)
  expect(isRound(fakeMap())).toBe(false)
})

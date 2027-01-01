import { expect, test } from 'vitest'
import { isPlaced } from '@tgcs/core/mission/geodesy.ts'
import { missionOverlay, segmentHeights } from '@tgcs/core/mission/overlay.ts'
import { missionHeights, targetHeight } from '../src/map/MissionLayer.tsx'
import { goingTo, legTo, lineAhead, pathTo } from '../src/map/path.ts'
import { placeOnReturn } from '../src/map/place.ts'
import { addPoint } from '../src/map/track-math.ts'
import { scaleBar } from '../src/map/scale.ts'

test('the track skips no-fix and repeated positions and keeps the latest', () => {
  expect(addPoint([], { lat: 0, lng: 0 }, 5)).toBeUndefined()
  let t = addPoint([], { lat: 1, lng: 1 }, 3)!
  expect(addPoint(t, { lat: 1, lng: 1 }, 3)).toBeUndefined()
  for (const i of [2, 3, 4, 5]) t = addPoint(t, { lat: 1 + i / 1000, lng: 1 }, 3)!
  expect(t.map((p) => p.lat)).toEqual([1.003, 1.004, 1.005])
})
test('the track has no line from where a vehicle without a fix says it is', () => {
  // near 0, 0 and not exactly there: left out
  expect(addPoint([], { lat: 0.0004, lng: -0.0007 }, 5)).toBeUndefined()
  // and from a place far off it starts again
  const t = addPoint([{ lat: 3, lng: -10 }, { lat: 3.001, lng: -10 }], { lat: 34.17, lng: -118.48 }, 5)!
  expect(t).toEqual([{ lat: 34.17, lng: -118.48 }])
  expect(addPoint(t, { lat: 34.171, lng: -118.48 }, 5)).toHaveLength(2)
})
test('a vehicle knows where it is once it is not at 0, 0, nor about there', () => {
  expect([[0, 0], [0.0004, -0.0007], [NaN, 5], [95, 5], [5, 181]].map(([lat, lng]) => isPlaced({ lat: lat!, lng: lng! }))).toEqual([false, false, false, false, false])
  // on the equator, and on the first meridian
  expect([[0, 12], [51.5, 0], [-27.7, 153.3]].map(([lat, lng]) => isPlaced({ lat: lat!, lng: lng! }))).toEqual([true, true, true])
})
test('the scale bar has a round length that fits', () => {
  expect(scaleBar(1, false)).toMatchObject({ width: 100, text: '100 m' })
  expect(scaleBar(5, false)).toMatchObject({ width: 100, text: '500 m' })
  expect(scaleBar(30, false)).toMatchObject({ text: '2 km' })
  expect(scaleBar(1, true)).toMatchObject({ text: '200 ft' })
  expect(scaleBar(100, true)).toMatchObject({ text: '5 mi' })
  expect(scaleBar(0.005, false)).toMatchObject({ text: '0.5 m' })
  // in meters, whatever it is said in
  expect(scaleBar(1, false).meters).toBe(100)
  expect(scaleBar(100, true).meters).toBeCloseTo(5 * 1609.344, 0)
})

test('a leg up to where the vehicle is along it', () => {
  const path = [{ lng: 0, lat: 0 }, { lng: 1, lat: 0 }, { lng: 1, lat: 1 }]
  expect(pathTo(path, { lng: 0.5, lat: 0.1 })).toEqual([path[0], { lng: 0.5, lat: 0 }])
  expect(pathTo(path, { lng: 1.2, lat: 0.4 })).toEqual([path[0], path[1], { lng: 1, lat: 0.4 }])
  expect(pathTo(path, { lng: -1, lat: 0 })).toEqual([path[0], path[0]])
  expect(pathTo([], { lng: 0, lat: 0 })).toEqual([])
})

test('where the vehicle is going: the end of the leg to the waypoint it flies to', () => {
  const at = (lat: number, lng: number, command = 16) => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat, lng, alt: 50 })
  const units = { dist: { name: 'm', multiplier: 1 }, alt: { name: 'm', multiplier: 1 }, speed: { name: 'm/s', multiplier: 1 } }
  // home, two waypoints, and a camera trigger, which has no place
  const overlay = missionOverlay({ lat: 0, lng: 0, alt: 0 }, [at(0.01, 0), at(0.01, 0.01), at(0, 0, 206)], { vehicle: 'Copter', wpRadius: 2, loiterRadius: 0, units: units as never })
  expect(goingTo(overlay, 1)).toEqual({ lat: 0.01, lng: 0 })
  expect(goingTo(overlay, 2)).toEqual({ lat: 0.01, lng: 0.01 })
  // it is the leg from the waypoint before, which the vehicle need not be on
  expect(legTo(overlay, 2)?.path[0]).toMatchObject({ lat: 0.01, lng: 0 })
  // none while no waypoint is flown to, nor for one that isn't there
  expect([goingTo(overlay, 0), goingTo(overlay, 9)]).toEqual([undefined, undefined])
})

test('the leg from a takeoff straight up starts at the height it climbs to, and not at the next waypoint’s', () => {
  const at = (lat: number, alt: number, command = 16) => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat, lng: 0, alt })
  const units = { dist: { name: 'm', multiplier: 1 }, alt: { name: 'm', multiplier: 1 }, speed: { name: 'm/s', multiplier: 1 } }
  const overlay = missionOverlay({ lat: 1, lng: 0, alt: 0 }, [at(0, 20, 22), at(1.01, 80)], { vehicle: 'Copter', wpRadius: 2, loiterRadius: 0, units: units as never })
  expect(overlay.segments.map((s) => segmentHeights(s, missionHeights(overlay, () => 500)))).toEqual([[520, 580]])
})

test('a place flown to in Guided is as high as its altitude frame says: above home, the sea, or the ground there', () => {
  // from the field at Mount Si to the top of it
  const peak = { command: 16, p1: 0, p2: 0, p3: 0, p4: 0, lat: 47.5077, lng: -121.7408, alt: 200 }, field = 126, ground = () => 1199
  expect([3, 6].map((frame) => targetHeight({ ...peak, frame }, field, ground))).toEqual([326, 326])
  expect([0, 5].map((frame) => targetHeight({ ...peak, frame, alt: 1500 }, field, ground))).toEqual([1500, 1500])
  expect([10, 11].map((frame) => targetHeight({ ...peak, frame }, field, ground))).toEqual([1399, 1399])
})

test('the track is drawn as a curve through where the vehicle was, its ends where they were', async () => {
  const { smoothTrack } = await import('../src/map/track-math.ts')
  // a quarter of a circle of 100 m, a point every 5 degrees, each a little off it and its height trembling
  const fixes = Array.from({ length: 19 }, (_, i) => {
    const a = (i * 5 * Math.PI) / 180, off = i % 2 ? 1.5 : -1.5
    return { lat: ((100 + off) * Math.sin(a)) / 111_320, lng: ((100 + off) * (1 - Math.cos(a))) / 111_320, alt: 50 + (i % 2 ? 0.6 : -0.6), time: i * 300 }
  })
  const curve = smoothTrack(fixes)
  expect(curve).toHaveLength(18 * 4 + 1)
  expect([curve[0], curve.at(-1)]).toEqual([fixes[0], fixes.at(-1)])
  // off the circle by less than the fixes are, and its height nearly level
  const radius = (q: { lat: number; lng: number }) => Math.hypot(q.lat * 111_320, 100 - q.lng * 111_320)
  const inner = curve.slice(12, -12)
  expect(Math.max(...inner.map((q) => Math.abs(radius(q) - 100)))).toBeLessThan(0.8)
  expect(Math.max(...inner.map((q) => Math.abs(q.alt - 50)))).toBeLessThan(0.25)
  expect(smoothTrack(fixes.slice(0, 2))).toEqual(fixes.slice(0, 2))
})

test('a map that stayed goes where the last one was left, but for FLY’s with a vehicle', () => {
  const here = { lat: -35.36, lng: 149.16, zoom: 15 }, left = { lat: 34.17, lng: -118.48, zoom: 12 }
  expect(placeOnReturn(here, left, false)).toEqual(left)
  // that one goes with the vehicle
  expect(placeOnReturn(here, left, true)).toBeUndefined()
  // where it is already, as far as a place is written down, it does not move
  expect(placeOnReturn(here, { lat: -35.36000004, lng: 149.15999996, zoom: 15.004 }, false)).toBeUndefined()
  expect(placeOnReturn(here, { ...here, zoom: 16 }, false)).toEqual({ ...here, zoom: 16 })
})

test('the line from the vehicle goes over the terrain to an altitude above it, and doesn’t ask for more ground each time it is drawn', () => {
  const ridge = (p: { lat: number }) => 200 + 150 * Math.exp(-(((p.lat - 47.01) / 0.002) ** 2)), asked = new Set<string>()
  const ground = (p: { lat: number; lng: number }) => {
    asked.add(`${p.lat},${p.lng}`)
    return ridge(p)
  }
  const ahead = lineAhead(), to = { lat: 47.02, lng: -121, alt: 300 }, at = (m: number) => ({ lat: 47 + m / 111_195, lng: -121, alt: 300 })
  const line = ahead(at(0), to, 100, ground)
  for (const p of line) expect(Math.abs(p.alt - ridge(p) - 100)).toBeLessThan(5)
  expect([line[0], line.at(-1)]).toEqual([at(0), to])
  const before = asked.size
  expect(ahead(at(5), to, 100, ground)[0]).toEqual(at(5))
  expect(asked.size).toBe(before)
  // straight to one above home or the sea
  expect(ahead(at(5), to, undefined, ground)).toEqual([at(5), to])
})

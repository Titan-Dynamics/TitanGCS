import { expect, test } from 'vitest'
import { coordParts, coordText, copyText, nextSystem, parseCoords, placeOf, readPlace } from '../src/map/coords.ts'
import { easeInOutCubic } from '@tgcs/core/util/math.ts'
import { arc, blend, eyeDistance, eyeOf, zoomOf, type View } from '../src/map/views.ts'

test('coordinates as TP’s readout writes them', () => {
  const p = { lat: 37.4219983, lng: -122.0840001 }
  expect(coordText(p, 'GEO')).toBe('37.4219983  -122.0840001')
  expect(copyText(p, 'GEO')).toBe('37.4219983, -122.0840001')
  expect(coordText(p, 'UTM')).toMatch(/^10S 58\d{4}(\.\d+)? 414\d{4}(\.\d+)?$/)
  expect(coordText(p, 'MGRS')).toMatch(/^10SEG\d+$/)
  // in the south the northing counts from 10,000 km
  expect(coordText({ lat: -35.363261, lng: 149.165230 }, 'UTM')).toMatch(/^55H 69\d{4}(\.\d+)? 608\d{4}(\.\d+)?$/)
  expect(coordText({ lat: 88, lng: 0 }, 'UTM')).toBeUndefined()
  expect([nextSystem('GEO'), nextSystem('UTM'), nextSystem('MGRS')]).toEqual(['UTM', 'MGRS', 'GEO'])
})
test('the coordinate boxes take lat;long and lat;long;alt and nothing else', () => {
  expect(parseCoords('-35.1; 149.2')).toEqual({ lat: -35.1, lng: 149.2 })
  expect(parseCoords('-35.1;149.2;50')).toEqual({ lat: -35.1, lng: 149.2, alt: 50 })
  for (const bad of ['', '1', '1,2', '1;', 'a;b', '95;10', '10;190', '1;2;3;4']) expect(parseCoords(bad)).toBeUndefined()
})

test('a position is typed in any system, and comes out where it was', () => {
  const near = { lat: 0, lng: 0 }
  // north, south of the equator, and in the band whose letter is S
  for (const p of [{ lat: 55.5, lng: 12.25 }, { lat: -35.3632610, lng: 149.1652300 }, { lat: 37.4219983, lng: -122.0840001 }, { lat: -51.7, lng: -57.85 }]) {
    const parts = coordParts(p, near)
    expect(placeOf(parts, 'GEO')).toEqual(p)
    for (const [system, digits] of [['UTM', 6], ['MGRS', 4]] as const) {
      const back = placeOf(parts, system)!
      expect(back.lat, system).toBeCloseTo(p.lat, digits)
      expect(back.lng, system).toBeCloseTo(p.lng, digits)
    }
  }
  // N and S for the halves of the world, as others write them: an S where its band can't be is south
  const canberra = { ...coordParts({ lat: -35.363261, lng: 149.16523 }, near), zone: '55S' }
  expect(placeOf(canberra, 'UTM')!.lat).toBeCloseTo(-35.363261, 6)
  expect(placeOf({ ...coordParts({ lat: 55.5, lng: 12.25 }, near), zone: '33 n' }, 'UTM')!.lat).toBeCloseTo(55.5, 6)
})
test('what is no position yet is none', () => {
  // empty but for the zone of the place it was asked for at
  const empty = coordParts(undefined, { lat: 37.4, lng: -122 })
  expect(empty).toEqual({ zone: '10S', mgrs: '' })
  for (const s of ['GEO', 'UTM', 'MGRS'] as const) expect(placeOf(empty, s)).toBeUndefined()
  expect(placeOf({ ...empty, lat: 1 }, 'GEO')).toBeUndefined()
  for (const zone of ['', '10', 'S', '61S', '10I']) expect(placeOf({ ...empty, x: 580_000, y: 4_140_000, zone }, 'UTM'), zone).toBeUndefined()
  for (const mgrs of ['10S', '10SEG123', 'hello']) expect(placeOf({ ...empty, mgrs }, 'MGRS'), mgrs).toBeUndefined()
  // no zones at the poles
  expect(coordParts({ lat: 88, lng: 10 }, { lat: 0, lng: 0 })).toEqual({ lat: 88, lng: 10, zone: '', mgrs: '' })
})
test('a position is pasted as the maps copy it, and as others write it', () => {
  const p = { lat: 37.4219983, lng: -122.0840001 }
  for (const s of ['GEO', 'UTM', 'MGRS'] as const) {
    const back = readPlace(` ${copyText(p, s)}\n`)!
    expect(back.lat, s).toBeCloseTo(p.lat, 4)
    expect(back.lng, s).toBeCloseTo(p.lng, 4)
  }
  for (const text of ['37.4219983,-122.0840001', '37.4219983;-122.0840001', '37.4219983  -122.0840001']) expect(readPlace(text), text).toEqual(p)
  expect(readPlace('10S EG 81060 42040')).toEqual(readPlace('10SEG8106042040'))
  // as other maps write them
  for (const text of ['34.1744° N, 118.481° W', 'N34.1744 W118.481', '34.1744N 118.481W', '118.481 W, 34.1744 N', '(34.1744, -118.481)', '34°10\'27.84"N 118°28\'51.6"W', '34 10 27.84 N 118 28 51.6 W', "34° 10.464' N, 118° 28.86' W"])
    expect(readPlace(text), text).toEqual({ lat: 34.1744, lng: -118.481 })
  for (const text of ['34 N 35 S', '95 N 10 E', '34°70\'N 118°W', '34.17° 118.48°', '90210', '2150 Main St', '5 E 5th St'])
    expect(readPlace(text), text).toBeUndefined()
  // a number alone is for its own box, also with a comma for its point
  for (const text of ['', '37.42', '37,42', '95 10', 'here', '1 2 3']) expect(readPlace(text), text).toBeUndefined()
})

test('a view goes over into another by the short way, the size it draws at evenly', () => {
  const above: View = { lat: -27.7, lng: 153.3, alt: 10, d: 23_000, bearing: 350, pitch: 0, roll: 0, fov: 2 }
  const behind: View = { lat: -27.69, lng: 153.31, alt: 90, d: 1, bearing: 20, pitch: 76, roll: 0, fov: 60 }
  expect(blend(above, behind, 0)).toEqual(above)
  const end = blend(above, behind, 1)
  expect([end.lat, end.lng, end.alt, end.d, end.pitch, end.fov].map((v) => +v.toFixed(6))).toEqual([behind.lat, behind.lng, behind.alt, behind.d, behind.pitch, behind.fov])
  // through north, 30 degrees, and not the 330 the other way
  expect(blend(above, behind, 0.5).bearing).toBeCloseTo(365)
  // half way the picture is the mean of the two sizes, as doublings go
  const size = (v: View) => 1 / (v.d * Math.tan((v.fov * Math.PI) / 360))
  expect(size(blend(above, behind, 0.5))).toBeCloseTo(Math.sqrt(size(above) * size(behind)))
  // the place looked at has all but arrived while the view is still wide
  expect(blend(above, behind, 0.5).alt).toBeGreaterThan(85)
  expect(easeInOutCubic(0)).toBe(0)
  expect(easeInOutCubic(1)).toBe(1)
})
test('the eye of a view, and MapLibre’s zoom for its distance', () => {
  const level: View = { lat: 0, lng: 0, alt: 100, d: 111_320, bearing: 0, pitch: 90, roll: 0, fov: 60 }
  const eye = eyeOf(level)
  expect([eye.lat, eye.lng, eye.alt].map((v) => +v.toFixed(6))).toEqual([-1, 0, 100])
  expect(eyeOf({ ...level, pitch: 0, d: 500 }).alt).toBeCloseTo(600)
  expect(eyeDistance(zoomOf(1234, 36.87, 45, 800), 36.87, 45, 800)).toBeCloseTo(1234)
  // a zoom more is half as far
  expect(eyeDistance(11, 36.87, 45, 800)).toBeCloseTo(eyeDistance(10, 36.87, 45, 800) / 2)
})

test('a long way back to the vehicle goes out, over the ground and in again; a short one goes straight', () => {
  // meters across the picture's height
  const size = (v: View) => 2 * v.d * Math.tan((v.fov * Math.PI) / 360)
  const tilted: View = { lat: 10, lng: 20, alt: 0, d: 3000, bearing: 30, pitch: 50, roll: 0, fov: 36.87 }
  const over: View = { lat: 10.3, lng: 20.4, alt: 80, d: 200_000, bearing: 0, pitch: 0, roll: 0, fov: 2 }
  const way = arc(tilted, over, 1.5)
  expect(way.at(0)).toEqual(tilted)
  expect(way.at(1)).toEqual(over)
  // 55 km at two and seven kilometers across: far out in the middle, and the place goes on all the way, most of it while far out
  const steps = Array.from({ length: 21 }, (_, i) => way.at(i / 20))
  expect(Math.max(...steps.map(size))).toBeGreaterThan(4 * size(over))
  for (let i = 1; i < steps.length; i++) expect(steps[i]!.lat).toBeGreaterThanOrEqual(steps[i - 1]!.lat)
  expect(steps[2]!.lat - tilted.lat).toBeLessThan(0.02)
  expect(steps[10]!.pitch).toBeCloseTo(25)
  // no further out than it is let
  expect(Math.max(...Array.from({ length: 21 }, (_, i) => size(arc(tilted, over, 1.5, 9000).at(i / 20))))).toBeLessThanOrEqual(9000 + 1e-6)
  // longer the further it is
  expect(way.long).toBeGreaterThan(arc(tilted, { ...over, lat: 10.01, lng: 20.01 }, 1.5).long)
  // a few meters away: never further out than the further of the two
  const near = arc(tilted, { ...over, lat: 10.00001, lng: 20 }, 1.5)
  for (let i = 0; i <= 20; i++) expect(size(near.at(i / 20))).toBeLessThanOrEqual(size(over) * 1.001)
  // and with no way at all it is the change of view
  expect(arc(tilted, { ...over, lat: 10, lng: 20 }, 1.5).at(0.5)).toEqual(blend(tilted, { ...over, lat: 10, lng: 20 }, 0.5))
})

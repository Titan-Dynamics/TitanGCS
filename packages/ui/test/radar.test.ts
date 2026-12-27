import { expect, it } from 'vitest'
import { newpos } from '@tgcs/core/mission/geodesy.ts'
import type { Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { blips, nextRange, ringStep, wheeled } from '../src/map/airspace/blips.ts'
import { outlines } from '../src/map/airspace/outline.ts'
import { threatColor } from '../src/map/airspace/traffic.ts'

const own = { lat: 34, lng: -118 }
const plane = (bearing: number, meters: number, more: Partial<Plane> = {}) =>
  ({ id: `${bearing}/${meters}`, ...newpos({ ...own, alt: 0 }, bearing, meters), speed: 0, verticalSpeed: 0, heading: 0, trackKnown: true, onGround: false, threat: 0, time: 0, positionTime: 0, ...more }) as unknown as Plane

it('has the aircraft all round the vehicle, turned as the map is', () => {
  const [east] = blips([plane(90, 10_000)], own, 0, 0)
  expect([east!.x, east!.y]).toEqual([expect.closeTo(0.5, 2), expect.closeTo(0, 2)])
  // with east at the top, what is east is ahead, and what is west is behind
  const [ahead] = blips([plane(90, 10_000, { heading: 270 })], own, 90, 0), [behind] = blips([plane(270, 5000)], own, 90, 0)
  expect([ahead!.x, ahead!.y, ahead!.heads]).toEqual([expect.closeTo(0, 2), expect.closeTo(-0.5, 2), 180])
  expect([behind!.x, behind!.y]).toEqual([expect.closeTo(0, 2), expect.closeTo(0.25, 2)])
})
it('leaves out those out of its range and obstacles, and has the nearest last, over the others', () => {
  const all = blips([plane(0, 2000), plane(0, 25_000), plane(0, 1000, { obstacle: 5 }), plane(0, 15_000)], own, 0, 0)
  expect(all.map((b) => b.plane.id)).toEqual(['0/15000', '0/2000'])
})
it('has the nose of one without a track to the north, as the map, and carries one that flies on', () => {
  expect(blips([plane(0, 1000, { heading: 100 }), plane(0, 1000, { heading: 100, trackKnown: false })], own, 90, 0).map((b) => b.heads)).toEqual([10, 270])
  expect(blips([plane(0, 1000, { speed: 100, time: 1000, positionTime: 1000 })], own, 0, 6000)[0]!.away).toBeCloseTo(1500, -1)
})
it('has one color for an aircraft by how far it is, red where it is about to collide, and faint on the ground', () => {
  const of = (away: number, more: Partial<Plane> = {}) => threatColor(plane(0, 0, more), away)
  expect([of(3000), of(10_000), of(25_000)]).toEqual(['color(display-p3 1.000 0.000 0.200)', 'color(display-p3 1.000 0.690 0.000)', 'color(display-p3 0.749 1.000 0.000)'])
  expect([of(25_000, { threat: 2 }), of(1000, { onGround: true, threat: 2 })]).toEqual(['color(display-p3 1.000 0.000 0.200)', 'rgb(69,73,77)'])
})
it('zooms through its ranges by its buttons and anywhere between by the wheel, and stops at both ends', () => {
  expect([nextRange(20_000, 1), nextRange(50_000, 1), nextRange(20_000, -1), nextRange(1000, -1), nextRange(13_000, -1), nextRange(13_000, 1)]).toEqual([50_000, 50_000, 10_000, 1000, 10_000, 20_000])
  expect([wheeled(20_000, 100) > 20_000, wheeled(20_000, -100) < 20_000, wheeled(20_000, 1e5), wheeled(20_000, -1e5)]).toEqual([true, true, 50_000, 1000])
  expect([1000, 2000, 5000, 10_000, 20_000, 50_000].map(ringStep)).toEqual([200, 500, 1000, 2000, 5000, 10_000])
  // past its range, to its corners
  expect(blips([plane(0, 8000), plane(0, 13_000)], own, 0, 0, 5000, 10_000).map((b) => Math.round(b.y * 10) / 10)).toEqual([-1.6])
})
it('has the outline of a picture as closed lines, with a hole the other way round', () => {
  // a square of 4 by 4 with a hole of 2 by 2 in it
  const at = (x: number, y: number) => (x >= 1 && x <= 4 && y >= 1 && y <= 4 && !(x >= 2 && x <= 3 && y >= 2 && y <= 3) ? 1 : 0)
  const area = (l: readonly (readonly [number, number])[]) => l.reduce((sum, [x, y], i) => { const [a, b] = l[(i + 1) % l.length]!; return sum + (x * b - a * y) / 2 }, 0)
  const lines = outlines(at, 6), areas = lines.map(area).sort((a, b) => Math.abs(b) - Math.abs(a))
  expect(lines).toHaveLength(2)
  expect(Math.abs(areas[0]!)).toBeCloseTo(15.5)
  expect(Math.abs(areas[1]!)).toBeCloseTo(3.5, 0)
  expect(Math.sign(areas[0]!)).toBe(-Math.sign(areas[1]!))
})

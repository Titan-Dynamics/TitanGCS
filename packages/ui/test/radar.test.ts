import { expect, it } from 'vitest'
import { newpos } from '@tgcs/core/mission/geodesy.ts'
import type { Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { blips, nextRange, ringStep, wheeled } from '../src/map/airspace/blips.ts'
import { ADSB_MOST, bankOf, nearestTraffic, shownHeading, threatColor } from '../src/map/airspace/traffic.ts'
import { writeSetting } from '../src/stores/index.ts'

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
it('turns an aircraft to the heading it reports over about a second, the short way round', () => {
  expect(shownHeading('t1', 350, 0)).toBe(350)
  // past north, the short way: up, not down through 180
  const soon = shownHeading('t1', 20, 300), later = shownHeading('t1', 20, 3000)
  expect((soon - 350 + 360) % 360).toBeGreaterThan(0)
  expect((soon - 350 + 360) % 360).toBeLessThan(30)
  expect(later).toBeCloseTo(20, 0)
})
it('banks an aircraft into its turn as its speed asks, to 30 degrees, and levels it flying straight', () => {
  // 3 degrees a second to the right at 60 m/s: about 18 degrees once it has leant in
  for (let t = 0; t <= 6000; t += 100) shownHeading('b1', 90 + Math.floor(t / 1000) * 3, t)
  expect(bankOf('b1', 60)).toBeGreaterThan(14)
  expect(bankOf('b1', 60)).toBeLessThan(19)
  // as fast at 250 m/s: no more than 30
  expect(bankOf('b1', 250)).toBe(30)
  // the same heading for a while: level again
  for (let t = 6100; t <= 14_000; t += 100) shownHeading('b1', 108, t)
  expect(Math.abs(bankOf('b1', 60))).toBeLessThan(1)
})
it('shows as many aircraft as Max, the nearest', () => {
  const near = (d: number, id: string) => ({ ...plane(0, d), id })
  const all = [near(9000, 'far'), near(100, 'a'), near(3000, 'c'), near(500, 'b')]
  writeSetting(ADSB_MOST, 2)
  expect(nearestTraffic(all, own, 0).map((p) => p.id)).toEqual(['a', 'b'])
  writeSetting(ADSB_MOST, 10)
  expect(nearestTraffic(all, own, 0)).toHaveLength(4)
})
it('keeps the last that Max allows until another is clearly nearer, for the two not to come and go in turn', () => {
  const near = (d: number, id: string) => ({ ...plane(0, d), id }), shown = (x: number, y: number) => nearestTraffic([near(100, 'n'), near(x, 'x'), near(y, 'y')], own, 0).map((p) => p.id).sort().join('')
  writeSetting(ADSB_MOST, 2)
  expect(shown(8000, 8100)).toBe('nx')
  // as they fly side by side
  for (const y of [7900, 8050, 7600, 7990]) expect(shown(8000, y)).toBe('nx')
  expect(shown(8000, 7000)).toBe('ny')
  expect(shown(7500, 8000)).toBe('ny')
  writeSetting(ADSB_MOST, 10)
})

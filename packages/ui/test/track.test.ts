/** The way a vehicle came, right behind it: with its movement eased it has no corners there, whatever its reports are like. */
import { expect, test } from 'vitest'
import { WorldFrame } from '@tgcs/core/map3d/frame.ts'
import { VehicleTracker } from '@tgcs/core/map3d/tracker.ts'
import { DrawnWay, growTrack, smoothTrack, type Flown } from '../src/map/track-math.ts'

const METERS = 111_320, HOME = { lat: 34, lng: -118 }, EAST = METERS * Math.cos((HOME.lat * Math.PI) / 180)
interface Flight { speed: number; radius: number; hz: number; noise: number }
/** A circle, reported so many times a second, each place off by some and each report late by another time. */
function reports({ speed, radius, hz, noise }: Flight) {
  let seed = 1
  const some = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1
  return Array.from({ length: 12 * hz }, (_, i) => {
    const t = i / hz, a = (speed * t) / radius
    return {
      seen: t * 1000 + 40 + Math.abs(some()) * 60, vx: speed * Math.cos(a), vy: speed * Math.sin(a),
      at: { lat: HOME.lat + (radius * Math.sin(a) + some() * noise) / METERS, lng: HOME.lng + (radius * (1 - Math.cos(a)) + some() * noise) / EAST, alt: 100 + some() * 0.3 },
    }
  })
}
/** The sharpest corner of the line in its last 25 m, in degrees, over every frame of a flight. */
function sharpest(flight: Flight, eased: boolean): number {
  const said = reports(flight), tracker = new VehicleTracker(), frame = new WorldFrame(), way = new DrawnWay()
  frame.update(HOME.lat, HOME.lng)
  let track: Flown[] = [], next = 0, tick = 0, worst = 0
  for (let now = 200; now < 11_500; now += 1000 / 60) {
    while (said[next + 1] && said[next + 1]!.seen <= now) next++
    const r = said[next]!
    tracker.update(frame, { position: r.at, time: r.seen, velocity: { x: r.vx, y: r.vy, z: 0 }, roll: 0, pitch: 0, yaw: 0, navBearing: 0, gpsHeading: 0, targetBearing: 0, turn: 0, armed: true }, 0, true, now)
    const vehicle = { ...frame.toLatLng(tracker.x, tracker.y), alt: tracker.z }
    if (eased) way.add(vehicle, now)
    if (now >= tick) {
      tick = now + 300
      track = growTrack(track, eased ? way : undefined, r.at, 200, now) ?? track
    }
    const newest = track.at(-1), last = track.at(-2)
    if (now < 4000 || !last) continue
    worst = Math.max(worst, cornerOf([...smoothTrack(track.slice(0, -1), newest?.drawn && newest), ...way.since(last), vehicle]))
  }
  return worst
}
function cornerOf(line: Flown[]): number {
  const flat = line.map((p) => ({ x: (p.lng - HOME.lng) * EAST, y: (p.lat - HOME.lat) * METERS })).filter((p, i, all) => i === 0 || Math.hypot(p.x - all[i - 1]!.x, p.y - all[i - 1]!.y) > 0.02)
  let left = 25, worst = 0
  for (let i = flat.length - 2; i > 0 && left > 0; i--) {
    const [a, b, c] = [flat[i - 1]!, flat[i]!, flat[i + 1]!], turned = Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x)
    worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))) * 57.3)
    left -= Math.hypot(c.x - b.x, c.y - b.y)
  }
  return worst
}

test.each([
  { speed: 20, radius: 80, hz: 4, noise: 0.3 }, { speed: 18, radius: 40, hz: 4, noise: 0.3 }, { speed: 20, radius: 80, hz: 10, noise: 0.3 },
  { speed: 20, radius: 80, hz: 2, noise: 0 }, { speed: 6, radius: 15, hz: 4, noise: 0.3 },
])('no corners behind a vehicle whose movement is eased: $speed m/s, $radius m, $hz Hz', (flight) => {
  const corner = sharpest(flight, true)
  expect(corner).toBeLessThan(13)
  // of what it says, with a straight piece to where it is drawn, they are of up to 44
  expect(corner).toBeLessThan(sharpest(flight, false) * 0.55)
})

test('a vehicle that is not eased has its track of what it says, and one that stands still adds nothing to it', () => {
  const at = (north: number): Flown => ({ lat: HOME.lat + north / METERS, lng: HOME.lng, alt: 10 }), way = new DrawnWay()
  let track = growTrack([], undefined, at(0), 5, 0)!
  expect(track).toEqual([at(0)])
  way.add(at(6), 300)
  track = growTrack(track, way, at(5), 5, 300)!
  expect(track.at(-1)).toEqual({ ...at(6), drawn: true })
  way.add(at(6.01), 600)
  expect(growTrack(track, way, at(5.9), 5, 600)).toBeUndefined()
  // no map has drawn it for a while: what it says again, and nothing of where it was drawn before
  track = growTrack(track, way, at(20), 5, 3000)!
  expect(track.at(-1)).toEqual(at(20))
  expect(way.since(track.at(-1)!)).toEqual([])
})

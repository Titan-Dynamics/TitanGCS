/** The way a vehicle came, right behind it: it is where the vehicle was drawn, and has no corners, whatever its reports are like. */
import { expect, test } from 'vitest'
import { WorldFrame } from '@tgcs/core/map3d/frame.ts'
import { VehicleTracker } from '@tgcs/core/map3d/tracker.ts'
import { drawnOn, wayCame, type Flown } from '../src/map/track-math.ts'

const METERS = 111_320, HOME = { lat: 34, lng: -118 }, EAST = METERS * Math.cos((HOME.lat * Math.PI) / 180)
/** `fro`: every other place is off by so many meters; `says`: the speed it says, by the one it flies at; `faster`: a log played so fast */
interface Flight { speed: number; radius: number; hz: number; fro?: number; says?: number; faster?: number }
/** A circle, reported so many times a second, each report late by another time. */
function reports({ speed, radius, hz, fro = 0, says = 1, faster = 1 }: Flight) {
  let seed = 1
  const some = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  return Array.from({ length: 20 * hz }, (_, i) => {
    const t = i / hz, a = (speed * faster * t) / radius, off = i % 2 ? fro : -fro
    return {
      seen: t * 1000 + 40 + some() * 40, vx: speed * says * Math.cos(a), vy: speed * says * Math.sin(a),
      at: { lat: HOME.lat + (radius * Math.sin(a) + off / 2) / METERS, lng: HOME.lng + (radius * (1 - Math.cos(a)) + off / 2) / EAST, alt: 100 + off },
    }
  })
}
/** Flies it, and says how sharp the sharpest corner of its way is, sideways or up and down, in degrees a meter over a circle's own, and how far it is off the circle. */
function fly(flight: Flight): { corner: number; off: number } {
  const said = reports(flight), tracker = new VehicleTracker(), frame = new WorldFrame(), way: Flown[] = []
  frame.update(HOME.lat, HOME.lng)
  let next = 0, off = 0
  for (let now = 200; now < 19_000; now += 1000 / 60) {
    while (said[next + 1] && said[next + 1]!.seen <= now) next++
    const r = said[next]!
    tracker.update(frame, { position: r.at, time: r.seen, velocity: { x: r.vx, y: r.vy, z: 0 }, roll: 0, pitch: 0, yaw: 0, navBearing: 0, gpsHeading: 0, targetBearing: 0, turn: 0, armed: true }, 0, true, now)
    const at = { ...frame.toLatLng(tracker.x, tracker.y), alt: tracker.z, time: now }
    drawnOn(way, at)
    if (now > 8000) off = Math.max(off, Math.abs(Math.hypot((at.lng - HOME.lng) * EAST - flight.radius, (at.lat - HOME.lat) * METERS) - flight.radius))
  }
  const at = way.filter((p) => p.time > 8000).map((p) => [(p.lng - HOME.lng) * EAST, (p.lat - HOME.lat) * METERS, p.alt] as const)
  const ways = at.slice(1).map((p, i) => p.map((v, k) => v - at[i]![k]!))
  const corner = Math.max(...ways.slice(1).map((b, i) => {
    const a = ways[i]!, long = Math.hypot(...b)
    return (Math.acos(Math.min(1, a.reduce((sum, v, k) => sum + v * b[k]!, 0) / Math.hypot(...a) / long)) * 57.3) / long
  })) - 57.3 / flight.radius
  return { corner, off }
}

test.each<Flight>([
  { speed: 22, radius: 80, hz: 10 }, { speed: 22, radius: 80, hz: 4 }, { speed: 18, radius: 50, hz: 4 }, { speed: 22, radius: 80, hz: 2 }, { speed: 22, radius: 80, hz: 1 },
  // as a simulator had it: the place goes to and fro with each report, and moves on faster than the speed it says
  { speed: 22, radius: 80, hz: 2, fro: 0.25 }, { speed: 26, radius: 100, hz: 2, fro: 0.25, says: 0.83 },
  // it says no speed; a log is played four times as fast
  { speed: 22, radius: 120, hz: 4, says: 0 }, { speed: 15, radius: 200, hz: 8, faster: 4 },
])('no corners behind a vehicle: %o', (flight) => {
  const { corner, off } = fly(flight)
  expect(corner).toBeLessThan(1.5)
  // by no more than it flies in a third of a second
  expect(off).toBeLessThan((flight.speed * (flight.faster ?? 1)) / 3)
})

test('is where the vehicle was drawn, and before that by the places it said', () => {
  const north = (m: number, time: number, lng = 0): Flown => ({ lat: HOME.lat + m / METERS, lng: HOME.lng + lng / EAST, alt: 10, time })
  const said = Array.from({ length: 20 }, (_, i) => north(6 * i, 300 * i)), drawn: Flown[] = []
  for (let t = 3000; t <= 5700; t += 10) drawnOn(drawn, north(t / 50, t, 1))
  expect(drawn.length).toBeLessThan(60)
  const way = wayCame(said, drawn)
  expect(way.slice(-drawn.length)).toEqual(drawn)
  expect(way[0]).toEqual(said[0])
  way.slice(1).forEach((p, i) => { expect(p.time).toBeGreaterThan(way[i]!.time) })
  // without what was drawn, as for a map that was not in sight; and a track that began again has nothing of before
  expect(wayCame(said, []).at(-1)).toEqual(said.at(-1))
  expect(wayCame(said.slice(-2), drawn)[0]!.time).toBe(said.at(-2)!.time)
  expect(wayCame([], drawn)).toEqual([])
  // to another place at once: it starts there
  drawnOn(drawn, north(5000, 6000))
  expect(drawn).toHaveLength(1)
})

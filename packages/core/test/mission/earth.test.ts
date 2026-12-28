/** The earth's numbers, and distances, bearings and moves on the sphere and on a flat earth (mission/geodesy.ts). */
import { describe, expect, it } from 'vitest'
import { groundDistance } from '../../src/logs/summary.ts'
import {
  ARDUPILOT_METERS_PER_DEGREE, bearing, bearingOf, DEG, distance, distanceOf, EARTH_RADIUS, flatDistance, fromNorthEast, haversine,
  headingOf, MEAN_RADIUS, METERS_PER_DEGREE, newpos, NEWPOS_RADIUS, northEastOf, offsetFlat, WGS84_A, WGS84_F, WGS84_INVERSE_FLATTENING,
} from '../../src/mission/geodesy.ts'
import * as geo from '../../src/state/geo.ts'

const home = { lat: -35.363261, lng: 149.165230, alt: 584 }
const places = [
  { lat: -35.36, lng: 149.17, alt: 0 }, { lat: 51.5072, lng: -0.1276, alt: 10 }, { lat: 0, lng: 179.9, alt: 0 }, { lat: 89.9, lng: 10, alt: 0 },
  { lat: -35.363261, lng: 149.165230, alt: 0 },
]

describe('the earth\'s numbers', () => {
  it('are the ones in use', () => {
    expect([WGS84_A, WGS84_INVERSE_FLATTENING, EARTH_RADIUS, NEWPOS_RADIUS, MEAN_RADIUS]).toEqual([6378137, 298.257223563, 6371000, 6378100, 6371008.8])
    expect(1 / WGS84_F).toBe(298.257223563)
    expect(METERS_PER_DEGREE).toBe(111_320)
    // ArduPilot's former LOCATION_SCALING_FACTOR, in meters a 1e-7 degree
    expect(ARDUPILOT_METERS_PER_DEGREE).toBe(1e7 * 0.01113195)
  })
})

describe('on the sphere', () => {
  it('distance and bearing are those of the state, to the bit', () => {
    for (const p of places) {
      expect(distance(home, p)).toBe(geo.distance(home, p))
      expect(bearing(home, p)).toBe(geo.bearing(home, p))
      expect(distanceOf(p, home)).toBe(geo.distance(p, home))
      expect(bearingOf(p, home)).toBe(geo.bearing(p, home))
    }
  })
  it('bearing is 0 to under 360', () => {
    expect(bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 })).toBe(0)
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(90, 12)
    expect(bearing({ lat: 0, lng: 0 }, { lat: 0, lng: -1 })).toBeCloseTo(270, 12)
    expect(bearing({ lat: 1, lng: 0 }, { lat: 0, lng: 0 })).toBe(180)
  })
  it('haversine is the logs\' ground distance on the mean radius, and distanceOf on the radius distances have', () => {
    for (const p of places) {
      expect(haversine(home, p, MEAN_RADIUS)).toBe(groundDistance(home, p))
      expect(haversine(home, p)).toBeCloseTo(distanceOf(home, p), 4)
    }
    // a degree of the equator
    expect(haversine({ lat: 0, lng: 0 }, { lat: 0, lng: 1 })).toBeCloseTo(EARTH_RADIUS * DEG, 6)
    // to the antipodes, where the square root can pass 1
    expect(haversine({ lat: 0, lng: 0 }, { lat: 0, lng: 180 })).toBeCloseTo(Math.PI * EARTH_RADIUS, 4)
    expect(haversine({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, MEAN_RADIUS / 1000)).toBeCloseTo(111.195, 3)
  })
  it('newpos moves on its own sphere, or on another', () => {
    const p = newpos(home, 30, 1000)
    expect(distanceOf(home, p)).toBeCloseTo((1000 * EARTH_RADIUS) / NEWPOS_RADIUS, 3)
    expect(p.alt).toBe(home.alt)
    const q = newpos(home, 30, 1000, EARTH_RADIUS)
    expect(distanceOf(home, q)).toBeCloseTo(1000, 6)
    expect(bearingOf(home, q)).toBeCloseTo(30, 6)
    expect(newpos(home, 30, 1000, NEWPOS_RADIUS)).toEqual(p)
  })
})

describe('on a flat earth', () => {
  it('offsetFlat is a move by bearing and meters', () => {
    // as the map's views had it written out
    const away = (from: { lat: number; lng: number }, b: number, meters: number) =>
      ({ lat: from.lat + (Math.cos(b * DEG) * meters) / 111_320, lng: from.lng + (Math.sin(b * DEG) * meters) / (111_320 * Math.cos(from.lat * DEG)) })
    for (const b of [0, 45, 90, 200, 359]) expect(offsetFlat(home, b, 1234)).toEqual(away(home, b, 1234))
    // a new place with nothing else of the old
    expect(offsetFlat(home, 0, 0)).toEqual({ lat: home.lat, lng: home.lng })
    const n = offsetFlat(home, 0, 111_320)
    expect(n.lat).toBeCloseTo(home.lat + 1, 12)
    expect(n.lng).toBe(home.lng)
  })
  it('fromNorthEast and northEastOf turn back', () => {
    for (const perDegree of [METERS_PER_DEGREE, ARDUPILOT_METERS_PER_DEGREE, WGS84_A * DEG]) {
      const p = fromNorthEast(home, 300, -400, perDegree)
      const { north, east } = northEastOf(home, p, perDegree)
      expect(north).toBeCloseTo(300, 8)
      expect(east).toBeCloseTo(-400, 8)
      expect(flatDistance(home, p, perDegree)).toBeCloseTo(500, 8)
    }
    expect(fromNorthEast(home, 0, 0)).toEqual({ lat: home.lat, lng: home.lng })
  })
  it('measures as the distance from home did', () => {
    const p = { lat: -35.36, lng: 149.17 }
    // written out as the state had it
    const north = Math.abs(home.lat - p.lat) * 111319.5
    const east = Math.abs(home.lng - p.lng) * 111319.5 * Math.cos(Math.abs(home.lat) * DEG)
    expect(flatDistance(home, p, ARDUPILOT_METERS_PER_DEGREE)).toBeCloseTo(Math.sqrt(north * north + east * east), 9)
    // within a kilometer, as near as makes no difference to the sphere's
    expect(Math.abs(flatDistance(home, p) - distanceOf(home, p))).toBeLessThan(1)
  })
  it('the longitude shrinks with the first point\'s latitude, and nothing is wrapped', () => {
    expect(northEastOf({ lat: 60, lng: 0 }, { lat: 60, lng: 1 }).east).toBeCloseTo(111_320 / 2, 6)
    expect(northEastOf({ lat: 0, lng: 179 }, { lat: 0, lng: -179 }).east).toBeCloseTo(-358 * 111_320, 4)
  })
  it('headingOf a vector north and east', () => {
    expect(headingOf(1, 0)).toBe(0)
    expect(headingOf(0, 1)).toBe(90)
    expect(headingOf(-1, 0)).toBe(180)
    expect(headingOf(0, -1)).toBe(270)
    expect(headingOf(-1, -1e-300)).toBe(180)
    expect(headingOf(1, -1)).toBe(315)
    // as the wind's direction had it written out
    for (const [n, e] of [[3, 4], [-2, 7], [-5, -1], [0.5, -9]] as const) expect(headingOf(n, e)).toBe((Math.atan2(e, n) / DEG + 360) % 360)
  })
})

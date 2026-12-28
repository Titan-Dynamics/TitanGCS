/** TP MissionPlannerTests/Controls/Map3DTerrainTests.cs: UtmProjectionTests, and ViewRadiusGrowsWithAltitudeAndHidesTheEdgeInFog of TerrainQuadtreeTests. */
import { describe, expect, it } from 'vitest'
import { fromCentralMeridian, fromUtm, toUtm, WorldFrame, ZONE_CHANGE, zoneFor } from '../../src/map3d/frame.ts'
import { fogRange, viewRadius } from '../../src/map3d/tiles.ts'
import { toUtm as geodesyUtm, utmZone } from '../../src/mission/geodesy.ts'

const places = [[37.4219, -122.0841], [40.015, -105.2705], [33.749, -84.388], [51.5072, -0.1276], [-33.8688, 151.2093], [-37.8136, 144.9631], [1.3521, 103.8198], [64.1466, -21.9426]] as const

describe('UtmProjection', () => {
  it('matches the conversion the rest uses', () => {
    for (const [lat, lng] of places) {
      const zone = Math.abs(utmZone({ lat, lng }))
      const want = geodesyUtm({ lat, lng })
      const got = toUtm(lat, lng, zoneFor(lat, lng))
      expect(Math.abs(zoneFor(lat, lng))).toBe(zone)
      expect(got.e).toBeCloseTo(want.x, 1)
      expect(Math.abs(got.n - want.y)).toBeLessThan(0.02)
    }
  })
  it('round trips inside and well outside the zone', () => {
    for (const [lat, lng] of places)
      for (const off of [0, 2, -3, 5]) {
        const zone = zoneFor(lat, lng)
        const { e, n } = toUtm(lat, lng + off, zone)
        const back = fromUtm(e, n, zone)
        expect(Math.abs(back.lat - lat)).toBeLessThan(1e-8)
        expect(Math.abs(back.lng - lng - off)).toBeLessThan(1e-8)
      }
  })
  it('keeps the origin near the center without changing zone', () => {
    const f = new WorldFrame()
    expect(f.update(40, -105)).toBe(true)
    const { zoneVersion, version } = f
    expect(f.update(40.01, -105)).toBe(false)
    expect(f.update(40.2, -105)).toBe(true)
    expect([f.version, f.zoneVersion]).toEqual([version + 1, zoneVersion])
    const o = f.toLocal(40.2, -105)
    expect(Math.hypot(o.x, o.y)).toBeLessThan(1e-6)
    const p = f.toLatLng(1000, 2000)
    const back = f.toLocal(p.lat, p.lng)
    expect(back.x).toBeCloseTo(1000, 4)
    expect(back.y).toBeCloseTo(2000, 4)
  })
  it('changes zone during a long flight', () => {
    const f = new WorldFrame()
    f.update(45, -105)
    expect(f.zone).toBe(13)
    const { zoneVersion } = f
    for (let lng = -105; lng < -100;) {
      lng += 0.05
      f.update(45, lng)
      expect(fromCentralMeridian(lng, f.zone)).toBeLessThanOrEqual(ZONE_CHANGE + 0.05)
    }
    expect([f.zone, f.zoneVersion]).toEqual([14, zoneVersion + 1])
  })
})

it('the view radius grows with altitude and hides the edge in fog', () => {
  let previous = 0
  for (const h of [1, 30, 100, 500, 1000, 5000, 20000]) {
    const r = viewRadius(h)
    expect(r).toBeGreaterThanOrEqual(Math.max(previous, 30000))
    expect(r).toBeLessThanOrEqual(150000)
    const { start, end } = fogRange(r)
    expect(start < end && end < r).toBe(true)
    previous = r
  }
})

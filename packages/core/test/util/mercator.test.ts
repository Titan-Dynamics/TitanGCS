import { describe, expect, it } from 'vitest'
import { mod } from '../../src/util/math.ts'
import { EQUATOR, latOfY, lngOfX, MAX_LATITUDE, mercatorX, mercatorY, metersPerPixel, metersPerWorld, tileBounds } from '../../src/util/mercator.ts'

describe('Web Mercator', () => {
  it('is the square of the slippy map tiles, and turns back', () => {
    const lat = 37.4219, lng = -122.0841
    for (const z of [3, 9, 14, 17, 19]) {
      const n = 2 ** z
      // the slippy map's own formula
      expect(mercatorX(lng) * n).toBeCloseTo(((lng + 180) / 360) * n, 6)
      expect(mercatorY(lat) * n).toBeCloseTo(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n, 6)
    }
    expect(latOfY(mercatorY(lat))).toBeCloseTo(lat, 9)
    expect(lngOfX(mercatorX(lng))).toBeCloseTo(lng, 9)
  })
  it('has its edges where they are', () => {
    expect(mercatorX(-180)).toBe(0)
    expect(mercatorX(180)).toBe(1)
    expect(mercatorY(0)).toBe(0.5)
    expect(mercatorY(MAX_LATITUDE)).toBeCloseTo(0, 8)
    expect(mercatorY(-MAX_LATITUDE)).toBeCloseTo(1, 8)
    expect(mercatorY(89)).toBeLessThan(0)
    expect(latOfY(0)).toBeCloseTo(MAX_LATITUDE, 8)
    expect(latOfY(0.5)).toBe(0)
    expect(lngOfX(0.5)).toBe(0)
  })
  it('gives a tile its edges', () => {
    expect(tileBounds(0, 0, 0)).toEqual({ west: -180, east: 180, north: latOfY(0), south: latOfY(1) })
    const b = tileBounds(10, 163, 395)
    expect(b.west).toBeCloseTo(-122.6953125, 9)
    expect(b.east - b.west).toBeCloseTo(360 / 1024, 12)
    expect(b.north).toBeGreaterThan(b.south)
    expect(mercatorY(b.north) * 1024).toBeCloseTo(395, 8)
    expect(mercatorY(b.south) * 1024).toBeCloseTo(396, 8)
    // a column past the edge is the one that far round
    expect(mod(-1, 2 ** 10)).toBe(1023)
    expect(tileBounds(10, mod(-1, 1024), 395).west).toBeCloseTo(tileBounds(10, -1, 395).west + 360, 9)
  })
  it('measures a pixel in meters', () => {
    expect(EQUATOR).toBeCloseTo(2 * Math.PI * 6378137, 2)
    expect(metersPerWorld(0)).toBe(EQUATOR)
    expect(metersPerWorld(60)).toBeCloseTo(EQUATOR / 2, 6)
    // MapLibre's 512-pixel tiles at zoom 0: the world is 512 pixels wide
    expect(metersPerPixel(0, 0)).toBe(EQUATOR / 512)
    expect(metersPerPixel(0, 1, 256)).toBe(EQUATOR / 512)
    expect(metersPerPixel(45, 10)).toBeCloseTo((EQUATOR * Math.cos(Math.PI / 4)) / (512 * 1024), 9)
  })
})

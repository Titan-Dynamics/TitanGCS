/**
 * Web Mercator (EPSG:3857), as map tiles have it: the world as a square of side 1, x from the antimeridian eastward and y
 * from the north. A tile z/x/y is the square x / 2^z to (x + 1) / 2^z across and y / 2^z to (y + 1) / 2^z down; a column
 * past either edge is mod(x, 2 ** z) of util/math.ts.
 */
import { DEG } from './math.ts'

/** Degrees north and south where the square ends. */
export const MAX_LATITUDE = 85.05112878
/** Meters round the equator: 2 * PI * 6378137, to the millimeter. */
export const EQUATOR = 40_075_016.686

/** 0 at 180 W to 1 at 180 E. */
export const mercatorX = (lng: number): number => (lng + 180) / 360
/** 0 at the north edge to 1 at the south, 0.5 at the equator. Not clamped: past MAX_LATITUDE it leaves 0..1, and the poles are infinite. */
export const mercatorY = (lat: number): number => {
  const s = Math.sin((lat * Math.PI) / 180)
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
}
/** The longitude at an x of the square. */
export const lngOfX = (x: number): number => x * 360 - 180
/** The latitude at a y of the square. */
export const latOfY = (y: number): number => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / DEG

/** A tile's edges in degrees. x and y may be fractions, or past the edges. */
export interface TileBounds { west: number; east: number; north: number; south: number }
export function tileBounds(z: number, x: number, y: number): TileBounds {
  const n = 2 ** z
  return { west: lngOfX(x / n), east: lngOfX((x + 1) / n), north: latOfY(y / n), south: latOfY((y + 1) / n) }
}

/** Meters the square's side is at a latitude: the length of that parallel. */
export const metersPerWorld = (lat: number): number => EQUATOR * Math.cos(lat * DEG)
/** Meters a pixel is on the ground at a latitude and zoom, for tiles `tileSize` pixels square (MapLibre's are 512). */
export const metersPerPixel = (lat: number, zoom: number, tileSize = 512): number => metersPerWorld(lat) / (tileSize * 2 ** zoom)

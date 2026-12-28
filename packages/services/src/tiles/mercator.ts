/** Web Mercator tile arithmetic. TP GMap.NET.Projections/MercatorProjection.cs. */
import type { MapArea } from '@tgcs/core/api/services.ts'
import { clamp } from '@tgcs/core/util/math.ts'
import { MAX_LATITUDE, mercatorX, mercatorY } from '@tgcs/core/util/mercator.ts'

const TILE = 256

export interface TileRange { x1: number; y1: number; x2: number; y2: number }

export function latLngToPixel(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const size = TILE * 2 ** zoom
  const x = mercatorX(clamp(lng, -180, 180))
  const y = mercatorY(clamp(lat, -MAX_LATITUDE, MAX_LATITUDE))
  return { x: Math.trunc(clamp(x * size + 0.5, 0, size - 1)), y: Math.trunc(clamp(y * size + 0.5, 0, size - 1)) }
}

export function pixelToLatLng(x: number, y: number, zoom: number): { lat: number; lng: number } {
  const size = TILE * 2 ** zoom
  const yy = 0.5 - clamp(y, 0, size - 1) / size
  return {
    lat: 90 - (360 * Math.atan(Math.exp(-yy * 2 * Math.PI))) / Math.PI,
    lng: 360 * (clamp(x, 0, size - 1) / size - 0.5),
  }
}

/** The tiles covering an area. TP OfflineMapPack.GetTileRange. */
export function tileRange(a: MapArea, zoom: number): TileRange {
  const tl = latLngToPixel(a.north, a.west, zoom)
  const br = latLngToPixel(a.south, a.east, zoom)
  return { x1: Math.floor(tl.x / TILE), y1: Math.floor(tl.y / TILE), x2: Math.floor(br.x / TILE), y2: Math.floor(br.y / TILE) }
}
export const rangeCount = (r: TileRange): number => (r.x2 < r.x1 || r.y2 < r.y1 ? 0 : (r.x2 - r.x1 + 1) * (r.y2 - r.y1 + 1))

/** The area some tiles cover, ending on the last pixel so that it doesn't spill into the next. TP TileBoundsAccumulator.ToRegion. */
export function rangeArea(r: TileRange, zoom: number): MapArea {
  const tl = pixelToLatLng(r.x1 * TILE, r.y1 * TILE, zoom)
  const br = pixelToLatLng((r.x2 + 1) * TILE - 1, (r.y2 + 1) * TILE - 1, zoom)
  return { west: tl.lng, north: tl.lat, east: br.lng, south: br.lat }
}

/** The corners TP gives a WMS server: degrees west, south, east, north. */
export function tileBox(x: number, y: number, zoom: number): [number, number, number, number] {
  const sw = pixelToLatLng(x * TILE, (y + 1) * TILE, zoom)
  const ne = pixelToLatLng((x + 1) * TILE, y * TILE, zoom)
  return [sw.lng, sw.lat, ne.lng, ne.lat]
}

export function quadKey(x: number, y: number, zoom: number): string {
  let key = ''
  for (let i = zoom - 1; i >= 0; i--) key += ((x >> i) & 1) + 2 * ((y >> i) & 1)
  return key
}

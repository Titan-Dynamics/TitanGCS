/** Heights from Mapzen's terrain tiles, open data on AWS (tiles/providers.ts Terrarium): the colors of their pixels are the heights. */
import { decode } from 'fast-png'
import { mod } from '@tgcs/core/util/math.ts'
import { mercatorX, mercatorY } from '@tgcs/core/util/mercator.ts'
import { TERRARIUM_SIDE as SIDE, terrariumHeights } from '@tgcs/core/util/terrarium.ts'

/** The finest zoom asked for: a height every 10 m at the equator. The tiles go one further, where few places have finer ones of their own. */
export const FINEST = 14

export interface HeightTile { data: Float32Array }
/** A tile of that zoom; undefined for a picture that is none. */
export function readHeights(png: Uint8Array, zoom: number): HeightTile | undefined {
  const { width, height, channels, depth, data } = decode(png)
  if (width !== SIDE || height !== SIDE || channels < 3 || depth !== 8) return undefined
  return { data: terrariumHeights(data, channels, zoom) }
}
/** The tile a place is in at a zoom, and where in it, in pixels from the middle of its first one. */
export function spotAt(lat: number, lng: number, zoom: number): { x: number; y: number; px: number; py: number } {
  const n = 2 ** zoom, across = mod(mercatorX(lng), 1) * n, down = Math.min(Math.max(mercatorY(lat) * n, 0), n - 1e-9)
  const x = Math.floor(across), y = Math.floor(down)
  return { x, y, px: (across - x) * SIDE - 0.5, py: (down - y) * SIDE - 0.5 }
}
/** Between the four nearest heights; the half pixel about the tile's edge takes the edge's. */
export function heightAt({ data }: HeightTile, px: number, py: number): number {
  const x = Math.min(Math.max(px, 0), SIDE - 1), y = Math.min(Math.max(py, 0), SIDE - 1)
  const x0 = Math.min(Math.floor(x), SIDE - 2), y0 = Math.min(Math.floor(y), SIDE - 2), at = y0 * SIDE + x0, fx = x - x0, fy = y - y0
  return (data[at]! * (1 - fx) + data[at + 1]! * fx) * (1 - fy) + (data[at + SIDE]! * (1 - fx) + data[at + SIDE + 1]! * fx) * fy
}
/** The zoom whose pixels are that share of the world's width, or the nearest to it. */
export const zoomFor = (share: number): number => Math.min(FINEST, Math.max(0, Math.round(-Math.log2(SIDE * share)) || 0))

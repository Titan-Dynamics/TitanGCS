/** Heights from Mapzen's terrain tiles, open data on AWS (tiles/providers.ts Terrarium): the colors of their pixels are the heights. */
import { promisify } from 'node:util'
import { inflate } from 'node:zlib'
import { decode } from 'fast-png'
import { mod } from '@tgcs/core/util/math.ts'
import { mercatorX, mercatorY } from '@tgcs/core/util/mercator.ts'
import { TERRARIUM_SIDE as SIDE, terrariumHeights } from '@tgcs/core/util/terrarium.ts'

/** The finest zoom asked for: a height every 10 m at the equator. The tiles go one further, where few places have finer ones of their own. */
export const FINEST = 14

export interface HeightTile { data: Float32Array }
/** A tile of that zoom; undefined for a picture that is none. */
export async function readHeights(png: Uint8Array, zoom: number): Promise<HeightTile | undefined> {
  const plain = await readPlain(png)
  if (plain) return { data: terrariumHeights(plain.data, plain.channels, zoom) }
  const { width, height, channels, depth, data } = decode(png)
  if (width !== SIDE || height !== SIDE || channels < 3 || depth !== 8) return undefined
  return { data: terrariumHeights(data, channels, zoom) }
}
const inflated = promisify(inflate)
/**
 * The pixels of a PNG as these tiles are, of 8 bits a color in rows one after the other: unpacked by the system beside this thread,
 * which has the map's pictures to hand out meanwhile. Undefined for any other, which the library reads.
 */
async function readPlain(png: Uint8Array): Promise<{ data: Uint8Array; channels: number } | undefined> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength), packed: Uint8Array[] = []
  if (png.length < 45 || view.getUint32(12) !== 0x49484452 || view.getUint32(16) !== SIDE || view.getUint32(20) !== SIDE) return undefined
  const channels = { 2: 3, 6: 4 }[png[25]!]
  if (channels === undefined || png[24] !== 8 || png[28] !== 0) return undefined
  for (let at = 33; at + 12 <= png.length;) {
    const size = view.getUint32(at), kind = view.getUint32(at + 4)
    if (kind === 0x49444154) packed.push(png.subarray(at + 8, at + 8 + size))
    if (kind === 0x49454e44) break
    at += size + 12
  }
  const wide = SIDE * channels, raw = await inflated(packed.length === 1 ? packed[0]! : Buffer.concat(packed))
  if (raw.length !== (wide + 1) * SIDE) return undefined
  const out = new Uint8Array(wide * SIDE)
  for (let y = 0; y < SIDE; y++) {
    const from = y * (wide + 1), to = y * wide, up = to - wide
    // what each row is kept as: itself, or what it differs by from the one beside, over, both, or the nearest (PNG 9.2)
    switch (raw[from]) {
      case 0: out.set(raw.subarray(from + 1, from + 1 + wide), to); break
      case 1: for (let i = 0; i < wide; i++) out[to + i] = raw[from + 1 + i]! + (i < channels ? 0 : out[to + i - channels]!); break
      case 2: for (let i = 0; i < wide; i++) out[to + i] = raw[from + 1 + i]! + (y ? out[up + i]! : 0); break
      case 3: for (let i = 0; i < wide; i++) out[to + i] = raw[from + 1 + i]! + (((i < channels ? 0 : out[to + i - channels]!) + (y ? out[up + i]! : 0)) >> 1); break
      case 4:
        for (let i = 0; i < wide; i++) {
          const a = i < channels ? 0 : out[to + i - channels]!, b = y ? out[up + i]! : 0, c = i < channels || !y ? 0 : out[up + i - channels]!
          const p = b - c, q = a - c, pa = Math.abs(p), pb = Math.abs(q), pc = Math.abs(p + q)
          out[to + i] = raw[from + 1 + i]! + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c)
        }
        break
      default: return undefined
    }
  }
  return { data: out, channels }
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

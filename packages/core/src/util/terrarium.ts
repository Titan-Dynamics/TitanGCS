/**
 * The heights in Mapzen's terrain tiles (Terrarium), for the ground's (services/elevation/mapzen.ts) and for the picture of a
 * simulated camera (ui/sitl/camera), which are then of the same ground.
 */
import { EQUATOR } from './mercator.ts'

export const TERRARIUM_SIDE = 256
/** The tiles from this zoom on are as they were measured. Those before it have peaks that are none, by the shore most of all: 730 m where the finer ones have the sea. */
const CLEAN = 13
/** what a tile has where nothing is known is far under this */
const NOTHING = -12_000
/** by the sea a height over those about it by more than this is a false one, in meters */
const BY_THE_SEA = 10

/** Meters are red × 256 + green + blue / 256 − 32768. `pixels`: a tile's, `channels` numbers each. The sea has its floor's heights, and what isn't known is NaN. */
export function terrariumHeights(pixels: ArrayLike<number>, channels: number, zoom: number): Float32Array {
  const out = new Float32Array(TERRARIUM_SIDE * TERRARIUM_SIDE)
  for (let i = 0, p = 0; i < out.length; i++, p += channels) out[i] = pixels[p]! * 256 + pixels[p + 1]! + pixels[p + 2]! / 256 - 32_768
  return mended(out, zoom < CLEAN ? EQUATOR / 2 ** zoom / TERRARIUM_SIDE : undefined)
}
/**
 * A height far from the middle one of those about it, two each way, becomes that one: over it, by the sea, or by more than a
 * pixel is wide, which a ridge of 45 degrees on both sides is not. A slope and a cliff are as they were. Without that width
 * only the holes are filled.
 */
function mended(from: Float32Array, wide = Infinity): Float32Array {
  const out = from.slice(), n = TERRARIUM_SIDE, about: number[] = [], near = Math.min(BY_THE_SEA, wide), inland = wide !== Infinity && from.every((h) => h > 0.5)
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x, v = from[i]!
      // most are near one of their neighbors to the one side and to the other, and are not looked at further
      if (wide === Infinity && v > NOTHING) continue
      const w = from[x ? i - 1 : i]!, e = from[x < n - 1 ? i + 1 : i]!, u = from[y ? i - n : i]!, d = from[y < n - 1 ? i + n : i]!
      if (v > NOTHING && v - Math.min(w, e, u, d) <= BY_THE_SEA && Math.max(w, e, u, d) - v <= wide) continue
      // It is as far from the middle one as it is from more than half of them, which is counted: sorting them, for each of a tile's
      // heights in mountains, took a tenth of a second
      const top = Math.max(0, y - 2), foot = Math.min(n - 1, y + 2), left = Math.max(0, x - 2), right = Math.min(n - 1, x + 2)
      let all = 0, sea = false, overSea = 0, over = 0, under = 0
      if (inland) {
        // with no sea in the tile and every height known, it stays as soon as more than half of them are near enough both ways
        const enough = (((foot - top + 1) * (right - left + 1)) >> 1) + 1
        let low = 0, high = 0
        for (let q = top; q <= foot && (low < enough || high < enough); q++) {
          for (let j = q * n + left, end = q * n + right; j <= end; j++) {
            const more = v - from[j]!
            if (more <= wide) low++
            if (-more <= wide) high++
          }
        }
        if (low >= enough && high >= enough) continue
      }
      for (let q = top; q <= foot; q++) {
        for (let j = q * n + left, end = q * n + right; j <= end; j++) {
          const h = from[j]!
          if (h <= NOTHING) continue
          all++
          if (h <= 0.5) sea = true
          const more = v - h
          if (more > near) overSea++
          if (more > wide) over++
          else if (-more > wide) under++
        }
      }
      const half = all >> 1
      if (all && v > NOTHING && (sea ? overSea : over) <= half && under < all - half) continue
      about.length = 0
      for (let q = top; q <= foot; q++) for (let j = q * n + left, end = q * n + right; j <= end; j++) if (from[j]! > NOTHING) about.push(from[j]!)
      out[i] = all ? about.sort((a, b) => a - b)[half]! : NaN
    }
  }
  return out
}

import { CLOUD_SEED, CLOUD_TEXTURE, cloudTexture } from '@tgcs/core/map3d/clouds.ts'

/**
 * The clouds of the weather as they lie over the world, the same from every height and side: how much of it a place has is the
 * satellites' (the finest picture there is of it), and the shapes are a pattern of fixed sizes, laid from the corner of the
 * world. Nothing here depends on the zoom, so that a cloud stays where it is as the map goes through it, until there is a newer
 * picture. Zooming in only shows finer parts of the pattern, as they grow larger than a pixel.
 */

/**
 * How the clouds gather in larger and smaller fields: TP's cloud texture laid at several sizes, from 440 to 24 km at the equator,
 * and how much each counts. Each is turned another way, or their repeats would show as a grid. The two numbers are how often it
 * repeats along the world's width and across it: whole ones, so that it meets at the date line turned as well,
 * and times of ROUND.
 */
export const OCTAVES = [[64, 64, 0.3], [128, -64, 0.45], [320, 448, 0.5], [1536, -576, 0.45]] as const
/**
 * The same for the clouds themselves: 18 km of them, and 28 km turned another way, as the one alone shows as a pattern of tiles;
 * then a third and a ninth of the first, for the edges, each turned another way too, or the grid of the noise shows.
 */
export const PUFFS = [[1280, -1792], [1088, 896], [2048, 6272], [19200, 4928]] as const
/** no two of them begin at the same place */
const APART = 0.381966
const wrap = (v: number): number => v - Math.floor(v)
/** The shader takes each of the pattern's repeats from another part of it (tiled in weather-shaders.ts), and begins again after so many. */
export const ROUND = 64
const round = (v: number): number => v - ROUND * Math.floor(v / ROUND)
/**
 * Where the pattern's repeats are for a plane whose middle is at x and y of the world and of which 1 is `unit` of it: what to
 * add, and by what to turn and multiply it. It is worked out here as the graphics card's numbers are too short for it.
 */
export const octaveAt = (i: number, x: number, y: number, unit: number, [a, b]: readonly [number, number, ...number[]] = OCTAVES[i]!): [number, number, number, number] => {
  return [round(x * a - y * b + i * APART), round(x * b + y * a + i * APART * 1.7), unit * a, unit * b]
}
/** The veils high up: the pattern again, drawn out into streaks by a whole number of times. */
export const STREAKS = [[151, 97, 6], [433, -611, 4]] as const
export const streakAt = (i: number, x: number, y: number, unit: number): [number, number, number, number] => {
  const [a, b, times] = STREAKS[i]!
  return [wrap(x * a - y * b + i * APART), wrap((x * b + y * a) * times + i * APART), unit * a, unit * b]
}
/** The same for a square of the world, whichever time round it is nearest. */
export const squareAt = (s: { left: number; top: number; span: number }, x: number, y: number, unit: number): [number, number, number] =>
  [(x - Math.round(x - s.left - s.span / 2) - s.left) / s.span, (y - s.top) / s.span, unit / s.span]

/** `n` by `n` values that repeat, `times` as fine by a cubic spline that smooths them: straight lines between them, and each one's own bump, show as a weave in the light. */
export function finer(from: ArrayLike<number>, n: number, times: number): Float32Array {
  const size = n * times, rows = new Float32Array(size * n), all = new Float32Array(size * size)
  const curve = Array.from({ length: times }, (_, k) => {
    const t = k / times
    return [(1 - t) ** 3 / 6, (4 - 6 * t * t + 3 * t ** 3) / 6, (1 + 3 * t + 3 * t * t - 3 * t ** 3) / 6, t ** 3 / 6]
  })
  const between = (at: (i: number) => number, i: number) => {
    const w = curve[i % times]!, k = Math.floor(i / times)
    return w[0]! * at((k + n - 1) % n) + w[1]! * at(k) + w[2]! * at((k + 1) % n) + w[3]! * at((k + 2) % n)
  }
  for (let j = 0; j < n; j++) for (let i = 0; i < size; i++) rows[j * size + i] = between((k) => from[j * n + k]!, i)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) all[j * size + i] = between((k) => rows[k * size + i]!, j)
  return all
}
const FINER = 4
/** TP's cloud texture (Scene/CloudField.cs), finer: this many values each way */
export const FINE_NOISE = CLOUD_TEXTURE * FINER
export const fineNoise = (): Float32Array => finer(cloudTexture(CLOUD_TEXTURE, CLOUD_SEED), CLOUD_TEXTURE, FINER)

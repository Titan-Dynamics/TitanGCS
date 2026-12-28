/** The colors that terrain gets on the map, by its height. */

/** From pink at the lowest over blue, cyan, green and yellow to red at the highest, each a fifth of the way from the last. */
const RAINBOW = [[255, 0, 255], [0, 0, 255], [0, 255, 255], [0, 255, 0], [255, 255, 0], [255, 0, 0]] as const
const OPACITY = 0.39, CLEAR = 'rgba(0,0,0,0)'
/** A place whose height is not known, or that is sea, has this one, which no ground has: it gets no color. */
export const NO_HEIGHT = -32768
/** under any ground there is, in meters */
const DEPTHS = -20_000
/** how far apart in meters two colors are that meet without a passage */
const EDGE = 0.02

/** A height in meters above sea level and its color. Between two it is mixed, and past the last it is the last one's. */
export type ColorAt = readonly [height: number, color: string]
/** no ground has a color */
export const NO_COLORS: readonly ColorAt[] = [[0, CLEAR], [1, CLEAR]]
const rainbow = (low: number, high: number): ColorAt[] =>
  RAINBOW.map(([r, g, b], i) => [low + (Math.max(high - low, 10 * EDGE) * i) / (RAINBOW.length - 1), `rgba(${r},${g},${b},${OPACITY})`])

/** Red where the vehicle would touch the ground at its altitude, to pink and then nothing where it passes it by `clearance` or more. */
export function clearanceColors(altitude: number, clearance: number): ColorAt[] {
  const low = altitude - Math.max(0, clearance)
  return [[low - EDGE, CLEAR], ...rainbow(low, altitude)]
}
/** Pink at the lowest, red at the highest. With a band, what is outside of it isn't colored. */
export function heightColors(low: number, high: number, band: boolean): ColorAt[] {
  const colors = rainbow(low, high), [bottom, pink] = colors[0]!, top = colors.at(-1)![0]
  return band ? [[bottom - EDGE, CLEAR], ...colors, [top + EDGE, CLEAR]] : [[DEPTHS, CLEAR], [DEPTHS + EDGE, pink], ...colors]
}
/** The rainbow as a CSS gradient, red first. */
export const rainbowGradient = `linear-gradient(90deg,${RAINBOW.toReversed().map((c) => `rgb(${c.join(' ')})`).join(',')})`

export function heightRange(heights: Float32Array): { low: number; high: number } | undefined {
  let low = Infinity
  let high = -Infinity
  for (const h of heights) {
    if (h < low) low = h
    if (h > high) high = h
  }
  return low <= high ? { low, high } : undefined
}

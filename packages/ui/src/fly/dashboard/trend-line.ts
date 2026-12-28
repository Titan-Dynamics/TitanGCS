/** A tile's trend: what it showed over the last minute. TP Controls/DashboardData.cs and Dashboard.cs DrawTrend. */
export const TREND_MS = 60_000, TREND_STEP_MS = 250
export interface TrendPoint { at: number; value: number }

/** Adds a reading, and takes out those of more than a minute ago. */
export function addToTrend(points: TrendPoint[], value: number, at: number): void {
  if (Number.isFinite(value)) points.push({ at, value })
  const first = points.findIndex((p) => p.at >= at - TREND_MS)
  points.splice(0, first < 0 ? points.length : first)
}
/** kept off the very edges, for the line's width and the dot */
const EDGE = 3
/** below the lowest of the line, this many times as much again as it spans is room: a jitter is a ripple on its top, not the whole height (by the maintainer) */
const BELOW = 1.5
/**
 * Its points in the room, now at the right; none for less than two. Each is the mean of the `window` readings up to it (the
 * graphs' smoothing: 1 is none). A change of less than `least` isn't drawn from the top to the bottom.
 */
export function trendPoints(points: readonly TrendPoint[], now: number, room: { width: number; height: number }, least: number, window = 1): [number, number][] {
  if (points.length < 2 || room.width < 8 || room.height < 6) return []
  const values: number[] = []
  let sum = 0
  for (const [i, { value }] of points.entries()) {
    sum += value - (i >= window ? points[i - window]!.value : 0)
    values.push(sum / Math.min(i + 1, window))
  }
  let low = Infinity, high = -Infinity
  for (const v of values) {
    low = Math.min(low, v)
    high = Math.max(high, v)
  }
  if (high - low < least) {
    const middle = (low + high) / 2
    low = middle - least / 2
    high = middle + least / 2
  }
  low -= (high - low) * BELOW
  const wide = room.width - EDGE * 2, tall = room.height - EDGE * 2
  return points.map((p, i) => [room.width - EDGE - ((now - p.at) / TREND_MS) * wide, EDGE + tall - ((values[i]! - low) / (high - low)) * tall])
}
/** Ten of the last figure shown, in the base unit. */
export const leastSpan = (decimals: number, perBase = 1): number => Math.max(1e-9, 10 ** (1 - decimals) / (perBase || 1))

/** The trend as it is drawn, to a tenth of a pixel: its line, the area under it down to the foot, and the dot at its end. */
export interface TrendDrawn { line: string; area: string; dot: readonly [number, number] }
const tenth = (v: number): string => v.toFixed(1)
/** None for less than two points. Two trends with the same `area` look the same. */
export function trendDrawn(points: readonly (readonly [number, number])[], height: number): TrendDrawn | undefined {
  const first = points[0], last = points.at(-1)
  if (!first || !last || points.length < 2) return undefined
  const line = points.map(([x, y]) => `${tenth(x)},${tenth(y)}`).join(' ')
  return { line, area: `${line} ${tenth(last[0])},${height} ${tenth(first[0])},${height}`, dot: [Number(tenth(last[0])), Number(tenth(last[1]))] }
}

const away = new Set<() => unknown>()
let taking: ReturnType<typeof setInterval> | undefined
/**
 * Takes a trend's readings while it is out of sight, with one timer for all of them and nothing drawn, so that its minute is
 * whole when it is back. Returns what stops it; the timer stops with the last of them.
 */
export function whileAway(take: () => unknown): () => void {
  away.add(take)
  taking ??= setInterval(() => { for (const t of away) t() }, TREND_STEP_MS)
  return () => {
    away.delete(take)
    if (away.size > 0 || taking === undefined) return
    clearInterval(taking)
    taking = undefined
  }
}

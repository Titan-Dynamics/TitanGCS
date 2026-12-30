/**
 * Where the map's own parts go when something floats over them (layout/model.ts), by the maintainer: those at its foot go over
 * what covers them, the radar over it or under it by the end of the map the person put it at, and the controls at the top and
 * the zoom's bar take the room beside it. Nothing here draws (Corners.tsx).
 */
import type { Box, Point, Size } from '../layout/model.ts'

/** between a part and what covers the map, and from the map's edge */
export const GAP = 8, PAD = 12
/** the zoom's bar: how wide, and the shortest it is of use */
export const RAIL = 36, LEAST_RAIL = 150

/** The map's parts as they stand with nothing over them; one that isn't there is left out. */
export interface Parts {
  /** the strip of the mission with the line of controls under it. `need`: how wide that line is with all of it side by side */
  top?: { h: number; need: number; /** the strip's height; 0 without one */ strip: number; line: Size }
  rail?: boolean
  /** the wind and the position, at the lower left */
  where?: Box
  credit?: Box
  radar?: Box
  /** the person put the radar at the top */
  radarTop?: boolean
}
export interface Places {
  /** from the map's edges */
  top?: { left: number; right: number; top: number }
  rail?: { right: number; top: number; bottom: number }
  /** by how much each goes */
  where?: Point; credit?: Point; radar?: Point
}

const meets = (a: Box, b: Box): boolean => a.x < b.x + b.w + GAP && a.x + a.w + GAP > b.x && a.y < b.y + b.h + GAP && a.y + a.h + GAP > b.y
type Span = readonly [from: number, to: number]
/** What is left between two ends beside some spans. */
function between(from: number, to: number, taken: readonly Span[]): Span[] {
  const free: Span[] = []
  let at = from
  for (const [a, b] of [...taken].sort((x, y) => x[0] - y[0])) {
    if (a > at) free.push([at, Math.min(a, to)])
    at = Math.max(at, b)
    if (at >= to) return free
  }
  return [...free, [at, to]]
}
const least = <T>(list: readonly T[], cost: (t: T) => number): T | undefined => list.reduce<T | undefined>((best, t) => (best === undefined || cost(t) < cost(best) ? t : best), undefined)

/**
 * How far a part goes to be clear of the others: up or down, whichever it is to try first, and to a side only where there is no
 * room for either. It stays where there is none at all.
 */
export function clearOf(part: Box, others: readonly Box[], room: Size, first: 'up' | 'down'): Point {
  const free = (x: number, y: number) => x >= 0 && y >= 0 && x + part.w <= room.w && y + part.h <= room.h && others.every((o) => !meets({ ...part, x, y }, o))
  const ys = others.flatMap((o) => [o.y - GAP - part.h, o.y + o.h + GAP]), xs = others.flatMap((o) => [o.x - GAP - part.w, o.x + o.w + GAP])
  const over = ys.filter((y) => free(part.x, y)), away = (y: number) => Math.abs(y - part.y)
  const y = least(over.filter((v) => (first === 'up' ? v < part.y : v > part.y)), away) ?? least(over, away)
  if (y !== undefined) return { x: 0, y: y - part.y }
  const beside = least(xs.flatMap((x) => [part.y, ...ys].map((v) => ({ x: x - part.x, y: v - part.y }))).filter((p) => free(part.x + p.x, part.y + p.y)), (p) => Math.abs(p.x) + Math.abs(p.y))
  return beside ?? { x: 0, y: 0 }
}

/** The strip and the controls: beside what covers them where the controls have room there, and under it otherwise. */
function topRow({ h, need }: NonNullable<Parts['top']>, covers: readonly Box[], room: Size): NonNullable<Places['top']> {
  const wide = room.w - PAD * 2, wants = Math.min(need, wide)
  for (const y of [PAD, ...covers.map((c) => c.y + c.h + GAP).sort((a, b) => a - b)]) {
    if (y + h > room.h - GAP) break
    const taken = covers.filter((c) => meets({ x: PAD, y, w: wide, h }, c)).map((c): Span => [c.x - GAP, c.x + c.w + GAP])
    const at = between(PAD, room.w - PAD, taken).find(([a, b]) => b - a >= wants)
    if (at) return { left: at[0], right: room.w - at[1], top: y }
  }
  return { left: PAD, right: PAD, top: PAD }
}
/** The zoom's bar: as much of the map's right side as is free, or of the side of what covers all of that. */
function railAt(others: readonly Box[], covers: readonly Box[], room: Size): NonNullable<Places['rail']> {
  for (const x of [room.w - PAD - RAIL, ...covers.map((c) => c.x - GAP - RAIL).filter((v) => v >= PAD).sort((a, b) => b - a)]) {
    const taken = others.filter((o) => o.x < x + RAIL + GAP && o.x + o.w + GAP > x).map((o): Span => [o.y - GAP, o.y + o.h + GAP])
    const at = least(between(PAD, room.h - PAD, taken), ([a, b]) => a - b)
    if (at && at[1] - at[0] >= LEAST_RAIL) return { right: room.w - x - RAIL, top: at[0], bottom: room.h - at[1] }
  }
  return { right: PAD, top: PAD, bottom: PAD }
}

/** Undefined while nothing is over the map: each part is then where its style has it. */
export function placeCorners(parts: Parts, covers: readonly Box[], room: Size): Places | undefined {
  const over = covers.filter((c) => c.x < room.w && c.y < room.h && c.x + c.w > 0 && c.y + c.h > 0)
  if (!over.length) return undefined
  const out: Places = {}
  /** what each of the rest has to be clear of, and what it goes round once it has to go */
  const must = [...over], round = [...over]
  if (parts.top) {
    const { strip, line } = parts.top, t = (out.top = topRow(parts.top, over, room)), moved = t.left !== PAD || t.right !== PAD || t.top !== PAD
    const boxes = [...(strip ? [{ x: t.left, y: t.top, w: room.w - t.left - t.right, h: strip }] : []), { x: t.left, y: t.top + (strip && strip + GAP), ...line }]
    round.push(...boxes)
    if (moved) must.push(...boxes)
  }
  if (parts.rail) {
    const r = (out.rail = railAt(round, over, room)), box = { x: room.w - r.right - RAIL, y: r.top, w: RAIL, h: room.h - r.top - r.bottom }
    round.push(box)
    if (r.right !== PAD) must.push(box)
  }
  for (const [name, first] of [['where', 'up'], ['credit', 'up'], ['radar', parts.radarTop ? 'down' : 'up']] as const) {
    const part = parts[name]
    if (!part) continue
    const by = must.some((o) => meets(part, o)) ? clearOf(part, round, room, first) : { x: 0, y: 0 }, box = { ...part, x: part.x + by.x, y: part.y + by.y }
    out[name] = by
    round.push(box)
    if (by.x || by.y) must.push(box)
  }
  return out
}

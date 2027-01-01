/**
 * What the tilted map draws at a height (scene3d.ts), as the arrays its card is given: lines as quads of four corners, each
 * piece of a line one, and walls the same, each side of a wall one. Arrays are kept and written over in place; they grow only
 * when a line or a wall has more pieces than they hold. And whether shapes have changed enough to be drawn again.
 */
import { parseColor } from '@tgcs/core/theme/color.ts'
import { latOfY, lngOfX, mercatorX, mercatorY } from '@tgcs/core/util/mercator.ts'

export interface Point3 { lat: number; lng: number; alt: number }
/** `fade`: it goes out towards its end, as a line that points on. `taper`: it comes to a point there, as an arrowhead. `dotted`: by its width, on the screen. Width in pixels. */
export interface Line3 { path: readonly Point3[]; color: string; width?: number; opacity?: number; fade?: boolean; taper?: boolean; dotted?: boolean }
/** Upright, from `low` to `high` above sea level along its path */
/** `fade`: as the 3D map has a fence's exclusions: `opacity` at the foot, this at `at` of the way up, and nothing at the top */
export interface Wall3 { path: readonly { lat: number; lng: number; low: number; high: number }[]; color: string; opacity?: number; fade?: { at: number; opacity: number } }
/** `over`: its lines are seen through the ground, as a vehicle is */
export interface Shapes3 { lines?: readonly Line3[]; walls?: readonly Wall3[]; over?: boolean }
/** Where a place at a height is, in the map's own units from the shapes' anchor. */
export type At = (p: { lat: number; lng: number }, alt: number) => [number, number, number]

/** How far a point may have gone and still be drawn where it was without a new picture: in degrees, about a centimeter, and in meters. */
export const STILL_DEG = 1e-7, STILL_M = 0.05
const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by
/**
 * Whether two sets of shapes look the same: every point within `deg` and `m` of the other's, and all else alike. With none,
 * exactly the same.
 */
export function sameShapes(a: Shapes3 | undefined, b: Shapes3 | undefined, deg = 0, m = 0): boolean {
  if (a === b) return true
  if (!a || !b) return false
  const la = a.lines ?? [], lb = b.lines ?? [], wa = a.walls ?? [], wb = b.walls ?? []
  if (la.length !== lb.length || wa.length !== wb.length || !a.over !== !b.over) return false
  for (let i = 0; i < la.length; i++) {
    const x = la[i]!, y = lb[i]!
    if (x.color !== y.color || x.width !== y.width || x.opacity !== y.opacity || x.fade !== y.fade || x.taper !== y.taper || x.dotted !== y.dotted || x.path.length !== y.path.length) return false
    for (let k = 0; k < x.path.length; k++) {
      const p = x.path[k]!, q = y.path[k]!
      if (!near(p.lat, q.lat, deg) || !near(p.lng, q.lng, deg) || !near(p.alt, q.alt, m)) return false
    }
  }
  for (let i = 0; i < wa.length; i++) {
    const x = wa[i]!, y = wb[i]!
    if (x.color !== y.color || x.opacity !== y.opacity || x.fade?.at !== y.fade?.at || x.fade?.opacity !== y.fade?.opacity || x.path.length !== y.path.length) return false
    for (let k = 0; k < x.path.length; k++) {
      const p = x.path[k]!, q = y.path[k]!
      if (!near(p.lat, q.lat, deg) || !near(p.lng, q.lng, deg) || !near(p.low, q.low, m) || !near(p.high, q.high, m)) return false
    }
  }
  return true
}

/** The first place of the shapes, which their arrays are measured from: none where there is no line nor wall to draw. */
export const anchorOf = (s: Shapes3): { lat: number; lng: number } | undefined =>
  s.lines?.find((l) => l.path.length > 1)?.path[0] ?? s.walls?.find((w) => w.path.length > 1)?.path[0]

/** the longest a piece goes straight on a globe, in the world's width: some 20 km, of which the middle is 8 m under the ends */
const STEP = 1 / 2000
/** A way in pieces no longer than STEP, straight on the flat map as it was; no more than 200 of them from one of its places to the next. */
export function inSteps<P extends { lat: number; lng: number }>(path: readonly P[]): P[] {
  return path.flatMap((p, i) => {
    const q = path[i + 1]
    if (!q) return [p]
    const [ax, ay, bx, by] = [mercatorX(p.lng), mercatorY(p.lat), mercatorX(q.lng), mercatorY(q.lat)], n = Math.min(200, Math.ceil(Math.hypot(bx - ax, by - ay) / STEP))
    return [p, ...Array.from({ length: Math.max(0, n - 1) }, (_, k) => {
      const t = (k + 1) / n, rest = Object.fromEntries(Object.entries(p).map(([key, v]) => [key, typeof v === 'number' ? v + ((q as Record<string, unknown>)[key] as number - v) * t : v]))
      return { ...rest, lat: latOfY(ay + (by - ay) * t), lng: lngOfX(ax + (bx - ax) * t) } as P
    })]
  })
}

/** How many pieces the arrays hold for `count`, having `room`: as they are while that is enough, else half as many more again. */
export const roomFor = (count: number, room: number): number => (count <= room ? room : Math.max(count, Math.ceil(room * 1.5), 8))

const rgb = (color: string): [number, number, number] => (parseColor(color)?.rgb ?? [128, 128, 128]).map((v) => v / 255) as [number, number, number]
/** Each piece's two triangles, by its four corners. */
function quads(index: Uint32Array, room: number): void {
  for (let s = 0; s < room; s++) index.set([s * 4, s * 4 + 1, s * 4 + 2, s * 4 + 2, s * 4 + 1, s * 4 + 3], s * 6)
}

/** A line's arrays, for `room` pieces: each piece's ends `a` and `b`, its corner, color, width in device pixels, whether it is capped, and how long a dot of it is, 0 for a whole line. */
export interface LineArrays { room: number; a: Float32Array; b: Float32Array; corner: Float32Array; tint: Float32Array; wide: Float32Array; cap: Float32Array; dots: Float32Array; index: Uint32Array }
/** what each piece has of each array */
export const LINE_SIZES = { a: 12, b: 12, tint: 16, wide: 4, cap: 4, dots: 4 } as const
/** a dot's length, by the line's width; what is between two is as long */
const DOT = 2
export function lineArrays(room: number): LineArrays {
  const corner = new Float32Array(room * 8), index = new Uint32Array(room * 6)
  // the same for every piece: they are written once
  for (let s = 0; s < room; s++) for (let v = 0; v < 4; v++) corner.set([v >> 1, v & 1 ? 1 : -1], s * 8 + v * 2)
  quads(index, room)
  return { room, a: new Float32Array(room * 12), b: new Float32Array(room * 12), corner, tint: new Float32Array(room * 16), wide: new Float32Array(room * 4), cap: new Float32Array(room * 4), dots: new Float32Array(room * 4), index }
}
export const lineCount = (list: readonly Line3[]): number => list.reduce((n, l) => n + Math.max(0, l.path.length - 1), 0)
/** Writes the lines into arrays that hold them all (lineCount), each `width` times `dpr` wide; returns how many pieces they are. */
export function fillLines(into: LineArrays, list: readonly Line3[], at: At, dpr: number): number {
  const { a, b, tint, wide, cap, dots } = into
  let s = 0
  for (const l of list) {
    const color = rgb(l.color), opacity = l.opacity ?? 1, width = (l.width ?? 2) * dpr, last = l.path.length - 1
    // not one that is seen through, whose pieces would show twice where they overlap
    const capped = opacity >= 1 && !l.fade && !l.taper && !l.dotted ? 1 : 0
    const points = l.path.map((p) => at(p, p.alt))
    for (let i = 0; i < last; i++, s++) {
      for (let v = 0; v < 4; v++) {
        a.set(points[i]!, s * 12 + v * 3)
        b.set(points[i + 1]!, s * 12 + v * 3)
        const along = (i + (v >> 1)) / last
        tint.set(color, s * 16 + v * 4)
        tint[s * 16 + v * 4 + 3] = opacity * (l.fade ? 1 - Math.max(0, along - 0.5) * 2 : 1)
        wide[s * 4 + v] = l.taper ? width * (1 - along) : width
        cap[s * 4 + v] = capped
        dots[s * 4 + v] = l.dotted ? width * DOT : 0
      }
    }
  }
  return s
}

/** A wall's arrays, for `room` pieces: each piece's corners and their colors. */
export interface WallArrays { room: number; position: Float32Array; tint: Float32Array; index: Uint32Array }
export const WALL_SIZES = { position: 12, tint: 16 } as const
export function wallArrays(room: number): WallArrays {
  const index = new Uint32Array(room * 6)
  quads(index, room)
  return { room, position: new Float32Array(room * 12), tint: new Float32Array(room * 16), index }
}
/** A side is one piece from its foot to its top, or two where it fades out. */
export const wallCount = (list: readonly Wall3[]): number => list.reduce((n, w) => n + Math.max(0, w.path.length - 1) * (w.fade ? 2 : 1), 0)
/** Writes the walls into arrays that hold them all (wallCount); returns how many pieces they are. */
export function fillWalls(into: WallArrays, list: readonly Wall3[], at: At): number {
  const { position, tint } = into
  let s = 0
  for (const w of list) {
    const color = rgb(w.color), opacity = w.opacity ?? 0.25
    const middle = (p: { low: number; high: number }) => p.low + (p.high - p.low) * (w.fade?.at ?? 1)
    // stronger at its foot, as glass seen from the side
    const bands = w.fade ? [{ from: 0, to: 1, low: opacity, high: w.fade.opacity }, { from: 1, to: 2, low: w.fade.opacity, high: 0 }] : [{ from: 0, to: 2, low: opacity, high: opacity * 0.55 }]
    for (let i = 0; i < w.path.length - 1; i++) {
      const p = w.path[i]!, q = w.path[i + 1]!
      const levels = (r: { low: number; high: number }) => [r.low, middle(r), r.high]
      for (const band of bands) {
        position.set([...at(p, levels(p)[band.from]!), ...at(p, levels(p)[band.to]!), ...at(q, levels(q)[band.from]!), ...at(q, levels(q)[band.to]!)], s * 12)
        for (let v = 0; v < 4; v++) tint.set([...color, v & 1 ? band.high : band.low], s * 16 + v * 4)
        s++
      }
    }
  }
  return s
}

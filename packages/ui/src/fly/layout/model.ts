/**
 * Where the panels of the FLY screen are: some docked, side by side and over each other with bars between them, and some
 * floating over those. Ours: TP's has its two columns, and a bar for each.
 *
 * Nothing here draws. `solve` gives each panel its box, and the page puts them there (Canvas.tsx): a panel that goes elsewhere
 * is the same element all the while, so that the map and the video go on as they are.
 */
import { readTiles, writeTiles, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { clamp } from '@tgcs/core/util/math.ts'

export interface Size { w: number; h: number }
export interface Box extends Size { x: number; y: number }
export interface Point { x: number; y: number }
/** as a style has it */
export const placed = (b: Box): { left: number; top: number; width: number; height: number } => ({ left: b.x, top: b.y, width: b.w, height: b.h })
export type Side = 'left' | 'right' | 'top' | 'bottom'
export interface Leaf { panel: string }
export interface Split {
  /** `across`: side by side. `down`: one over the other */
  dir: 'across' | 'down'
  a: Dock
  b: Dock
  /** the first's part of the room, 0 to 1; without it it is by what the two are (autoSize) */
  share?: number
  /** a side's size in px, as the bars were kept before there were layouts */
  px?: { of: 'a' | 'b'; size: number }
}
export type Dock = Leaf | Split
/** A floating panel. It keeps its distance from the edge or the middle it is nearest to: -1 the left or the top, 0 the middle, 1 the right or the bottom. */
export interface Float extends Size {
  panel: string; ax: -1 | 0 | 1; ay: -1 | 0 | 1; x: number; y: number
  /** as wide as the map's controls are, whatever those are, until a person makes it another size */
  fit?: true
}
export interface Layout {
  dock: Dock | null
  /** the last one is on top */
  floats: readonly Float[]
  /** what each panel `tile:…` shows */
  tiles: Readonly<Record<string, DashboardTile>>
  /** the dashboard's columns and rows; without them they are by its room */
  grid?: Grid
  /** the person's own columns and rows, null by its room, while the layout has others of its own: they come back with one that has none */
  own?: Grid | null
}
export interface Grid { columns: number; rows: number }
export const MOST_GRID: Grid = { columns: 12, rows: 8 }

export const MAP = 'map', HUD = 'hud', TABS = 'tabs:hud', UNDER = 'tabs:map', DASHBOARD = 'tab:tabQuick'
export const isTile = (panel: string): boolean => panel.startsWith('tile:')
export const tabIn = (panel: string): string | undefined => (panel.startsWith('tab:') ? panel.slice(4) : undefined)
const isLeaf = (n: Dock): n is Leaf => 'panel' in n
export const leaf = (panel: string): Leaf => ({ panel })
export const split = (dir: Split['dir'], a: Dock | string, b: Dock | string, share?: number): Split => ({
  dir, a: typeof a === 'string' ? leaf(a) : a, b: typeof b === 'string' ? leaf(b) : b, ...(share !== undefined && { share }),
})

/** the room between two docked panels, and a tab strip's height */
export const BAR = 6, STRIP = 32
/** What stands under the HUD keeps this much of the height. TP FlightData.cs LeastHudTabsShare. */
const LEAST_TABS = 0.15
/** a pane of tabs that opens under the map, without its strip */
const PANE = 250
/** the least that is left round a floating panel in a window too small for it */
const EDGE = 8

// ---- what is in it

export function docked(n: Dock | null): string[] {
  return n === null ? [] : isLeaf(n) ? [n.panel] : [...docked(n.a), ...docked(n.b)]
}
export const panelsOf = (l: Layout): string[] => [...docked(l.dock), ...l.floats.map((f) => f.panel)]
export const has = (l: Layout, panel: string): boolean => panelsOf(l).includes(panel)
export const floating = (l: Layout, panel: string): boolean => l.floats.some((f) => f.panel === panel)
/** The part of the docked panels at a path of `a` and `b` from the whole. */
export function nodeAt(n: Dock | null, path: string): Dock | null {
  for (const step of path) {
    if (n === null || isLeaf(n)) return null
    n = step === 'a' ? n.a : n.b
  }
  return n
}
function pathOf(n: Dock | null, panel: string, path = ''): string | undefined {
  if (n === null) return undefined
  if (isLeaf(n)) return n.panel === panel ? path : undefined
  return pathOf(n.a, panel, `${path}a`) ?? pathOf(n.b, panel, `${path}b`)
}
/** The tabs under the map close to their strip where that makes room for something: floating, or over or under another panel. */
export function closes(l: Layout): boolean {
  if (floating(l, UNDER)) return true
  const path = pathOf(l.dock, UNDER), over = path ? nodeAt(l.dock, path.slice(0, -1)) : null
  return over !== null && !isLeaf(over) && over.dir === 'down'
}
/** Whether that strip is at the foot of its pane, which then opens upward. */
export function atFoot(l: Layout): boolean {
  const f = l.floats.find((x) => x.panel === UNDER)
  return f ? f.ay === 1 : closes(l) && pathOf(l.dock, UNDER)?.endsWith('b') === true
}

// ---- where it is

export interface View {
  /** the HUD's width by its height; undefined: freeform */
  aspect: number | undefined
  /** the tabs under the map are closed to their strip */
  shut: boolean
  /** how wide the map's controls are, once they are there (fly/map/edges.ts) */
  controls?: number | undefined
}
export interface Bar {
  path: string
  dir: Split['dir']
  box: Box
  /** the first side's size, and what it can be */
  size: number; least: number; most: number
  /** what the two sides have together */
  room: number
  /** its place is by what is on its sides, and it is not dragged */
  fixed: boolean
  a: Dock; b: Dock
}
export interface Solved {
  boxes: ReadonlyMap<string, Box>
  bars: readonly Bar[]
}

const leastDocked = (panel: string): Size =>
  panel === DASHBOARD ? { w: 240, h: 48 } : panel === MAP ? { w: 320, h: 160 } : panel === HUD ? { w: 240, h: 160 } : panel === TABS ? { w: 320, h: 120 } : panel === UNDER ? { w: 320, h: STRIP + 80 } : isTile(panel) ? { w: 90, h: 48 } : { w: 240, h: 120 }
/** The map's is what it starts as. */
export const leastFloating = (panel: string): Size =>
  panel === DASHBOARD ? { w: 220, h: 48 } : panel === MAP ? { w: 460, h: 320 } : panel === HUD ? { w: 180, h: 100 } : panel === TABS || panel === UNDER ? { w: 300, h: 160 } : isTile(panel) ? { w: 84, h: 44 } : { w: 220, h: 120 }
/** The room for a dashboard of so many columns and rows: a value with its label and its unit in each. */
export const gridSize = ({ columns, rows }: Grid): Size => ({ w: Math.max(leastFloating(DASHBOARD).w, columns * 118 + 8), h: rows * 66 + 10 })
/** How large a panel is as it starts to float. */
export const firstSize = (panel: string, view: View, grid?: Grid): Size =>
  panel === DASHBOARD && grid ? gridSize(grid) : panel === HUD ? { w: 380, h: Math.round(380 / (view.aspect ?? 16 / 9)) } : panel === MAP ? leastFloating(MAP) : panel === DASHBOARD ? { w: 460, h: 240 } : isTile(panel) ? { w: 140, h: 76 } : { w: 440, h: 340 }

const isShut = (n: Dock, view: View) => view.shut && isLeaf(n) && n.panel === UNDER
function least(n: Dock, view: View): Size {
  if (isLeaf(n)) return isShut(n, view) ? { w: leastDocked(UNDER).w, h: STRIP } : leastDocked(n.panel)
  const a = least(n.a, view), b = least(n.b, view)
  return n.dir === 'across' ? { w: a.w + BAR + b.w, h: Math.max(a.h, b.h) } : { w: Math.max(a.w, b.w), h: a.h + BAR + b.h }
}
/** Which side is a HUD with something under or over it that is as high as the HUD leaves it: not the map, nor a pane that closes. */
function hudSide(n: Dock): 'a' | 'b' | undefined {
  if (isLeaf(n) || n.dir !== 'down') return undefined
  const at = isLeaf(n.a) && n.a.panel === HUD ? 'a' : isLeaf(n.b) && n.b.panel === HUD ? 'b' : undefined
  if (!at) return undefined
  const others = docked(at === 'a' ? n.b : n.a)
  return others.includes(MAP) || others.includes(UNDER) ? undefined : at
}
const mostHud = (height: number) => height * (1 - LEAST_TABS) - BAR
/** How wide a column gets before its HUD, as tall as its shape makes it, takes the height of what is under it; freeform it is twice as wide as tall at most. */
const widest = (n: Dock, height: number, view: View) => (hudSide(n) ? mostHud(height) * (view.aspect ?? 2) : Infinity)

function sizes(n: Split, box: Box, view: View): Pick<Bar, 'size' | 'least' | 'most' | 'room' | 'fixed'> {
  const across = n.dir === 'across', room = Math.max(0, (across ? box.w : box.h) - BAR)
  const set = (size: number) => { const s = Math.round(clamp(size, 0, room)); return { size: s, least: s, most: s, room, fixed: true } }
  if (!across) {
    if (isShut(n.b, view)) return set(room - STRIP)
    if (isShut(n.a, view)) return set(STRIP)
  }
  const hud = hudSide(n)
  if (hud && view.aspect !== undefined) {
    const high = Math.ceil(box.w / view.aspect)
    if (high <= mostHud(box.h) + 1) return set(hud === 'a' ? high : room - high)
  }
  const mins = [least(n.a, view), least(n.b, view)].map((m) => (across ? m.w : m.h)) as [number, number]
  let [from, to] = [mins[0], room - mins[1]]
  if (across) {
    to = Math.min(to, Math.max(mins[0], widest(n.a, box.h, view)))
    from = Math.max(from, room - Math.max(mins[1], widest(n.b, box.h, view)))
  } else if (hud) {
    if (hud === 'a') to = Math.min(to, Math.max(mins[0], mostHud(box.h)))
    else from = Math.max(from, room - Math.max(mins[1], mostHud(box.h)))
  }
  // room for neither: each gives up as much of what it needs
  if (from > to) from = to = room * (mins[0] / (mins[0] + mins[1]))
  const wanted = n.share !== undefined ? n.share * room : n.px ? (n.px.of === 'a' ? n.px.size : room - n.px.size) : autoSize(n, box, room, hud)
  return { size: Math.round(clamp(wanted, from, to)), least: Math.round(from), most: Math.round(to), room, fixed: false }
}
function autoSize(n: Split, box: Box, room: number, hud: 'a' | 'b' | undefined): number {
  if (n.dir === 'down') {
    const free = (box.w * 9) / 16
    if (hud) return hud === 'a' ? free : room - free
    if (isLeaf(n.b) && n.b.panel === UNDER) return room - PANE - STRIP
    if (isLeaf(n.a) && n.a.panel === UNDER) return PANE + STRIP
    return room / 2
  }
  // the maintainer's: a little under half the width for the HUD's side
  const [a, b] = [docked(n.a).includes(MAP), docked(n.b).includes(MAP)]
  return room * (a === b ? 0.5 : b ? 0.475 : 0.525)
}
/** A floating panel's box, all of it in sight however small the window is. */
export function floatBox(f: Float, room: Size, view: View): Box {
  // the map's own controls are no measure for the map itself
  const min = leastFloating(f.panel), wide = (f.fit && f.panel !== MAP && view.controls) || f.w
  const w = Math.min(Math.max(min.w, wide), Math.max(60, room.w - EDGE * 2)), full = f.panel === HUD && view.aspect !== undefined ? Math.ceil(w / view.aspect) : Math.max(min.h, f.h)
  const open = Math.min(full, Math.max(STRIP, room.h - EDGE * 2)), h = view.shut && f.panel === UNDER ? STRIP : open
  const x = f.ax < 0 ? f.x : f.ax > 0 ? room.w - w - f.x : (room.w - w) / 2 + f.x
  const y = f.ay < 0 ? f.y : f.ay > 0 ? room.h - h - f.y : (room.h - open) / 2 + f.y
  return { x: Math.round(clamp(x, 0, Math.max(0, room.w - w))), y: Math.round(clamp(y, 0, Math.max(0, room.h - h))), w: Math.round(w), h: Math.round(h) }
}
export function solve(l: Layout, room: Size, view: View): Solved {
  const boxes = new Map<string, Box>(), bars: Bar[] = []
  const put = (n: Dock, box: Box, path: string): void => {
    if (isLeaf(n)) return void boxes.set(n.panel, box)
    const s = sizes(n, box, view), rest = s.room - s.size, across = n.dir === 'across', { x, y, w, h } = box
    bars.push({ path, dir: n.dir, box: across ? { x: x + s.size, y, w: BAR, h } : { x, y: y + s.size, w, h: BAR }, ...s, a: n.a, b: n.b })
    put(n.a, across ? { x, y, w: s.size, h } : { x, y, w, h: s.size }, `${path}a`)
    put(n.b, across ? { x: x + s.size + BAR, y, w: rest, h } : { x, y: y + s.size + BAR, w, h: rest }, `${path}b`)
  }
  if (l.dock) put(l.dock, { x: 0, y: 0, ...room }, '')
  // what floats at the foot of the screen goes up with the tabs there as they open
  const tabs = boxes.get(UNDER), up = tabs && !view.shut && !floating(l, UNDER) && atFoot(l) && tabs.y + tabs.h >= room.h ? tabs.h - STRIP : 0
  for (const f of l.floats) {
    const b = floatBox(f, room, view)
    boxes.set(f.panel, f.ay === 1 && up ? { ...b, y: Math.max(0, b.y - up) } : b)
  }
  return { boxes, bars }
}

// ---- changing it

function change(n: Dock, path: string, to: (n: Dock) => Dock | null): Dock | null {
  if (!path) return to(n)
  if (isLeaf(n)) return n
  const side = path[0] as 'a' | 'b', next = change(n[side], path.slice(1), to)
  // what is left has all the room
  return next === null ? n[side === 'a' ? 'b' : 'a'] : { ...n, [side]: next }
}
const changed = (l: Layout, path: string, to: (n: Dock) => Dock | null): Layout => (l.dock ? { ...l, dock: change(l.dock, path, to) } : l)
const bare = ({ dir, a, b }: Split): Split => ({ dir, a, b })
/** Moves the bar at a path; undefined puts it back where it is by itself. */
export const setShare = (l: Layout, path: string, share: number | undefined): Layout =>
  changed(l, path, (n) => (isLeaf(n) ? n : { ...bare(n), ...(share !== undefined && { share }) }))
/** What is on one side of a bar and what is on the other change places, each as large as it was. */
export const swapSides = (l: Layout, path: string): Layout => changed(l, path, (n) => (isLeaf(n) ? n : {
  dir: n.dir, a: n.b, b: n.a, ...(n.share !== undefined && { share: 1 - n.share }), ...(n.px && { px: { ...n.px, of: n.px.of === 'a' ? 'b' as const : 'a' as const } }),
}))
/**
 * The dashboard in so many columns and rows, or by its room again. With a grid it is as large as that needs: a floating one, and
 * the height of one that is docked over or under something.
 */
export function withGrid(l: Layout, grid: Grid | undefined): Layout {
  const { grid: _, ...rest } = l
  if (!grid) return rest
  const { w, h } = gridSize(grid), path = pathOf(l.dock, DASHBOARD)
  const sized = path ? changed(rest, path.slice(0, -1), (n) => (isLeaf(n) || n.dir !== 'down' ? n : { ...bare(n), px: { of: path.endsWith('a') ? 'a' : 'b', size: h } })) : rest
  return { ...sized, floats: l.floats.map((f) => (f.panel === DASHBOARD ? { ...f, w, h } : f)), grid }
}
/**
 * The dashboard as it was at first: its columns and rows, its size and its place are again those of the layout among `presets` that
 * has the same panels docked and floating; in one that is none of them it has no columns and rows, and the size it starts with.
 */
export function resetDashboard(l: Layout, presets: readonly Layout[]): Layout {
  const { grid: _, ...rest } = l, parts = (x: Layout) => JSON.stringify([dockShape(x.dock), x.floats.map((f) => f.panel).sort()])
  const first = presets.find((p) => parts(p) === parts(l)), path = pathOf(l.dock, DASHBOARD), over = path ? path.slice(0, -1) : undefined
  const was = over === undefined || !first ? undefined : nodeAt(first.dock, over)
  const sized = over === undefined ? rest : changed(rest, over, (n) => (isLeaf(n) || (!was && !n.px) ? n : { ...bare(n), ...(was && !isLeaf(was) && { ...(was.share !== undefined && { share: was.share }), ...(was.px && { px: was.px }) }) }))
  const size = firstSize(DASHBOARD, { aspect: undefined, shut: false })
  const floats = l.floats.map((f) => (f.panel === DASHBOARD ? first?.floats.find((p) => p.panel === DASHBOARD) ?? { ...f, ...size } : f))
  return { ...sized, floats, ...(first?.grid && { grid: first.grid }) }
}
/** Changes to a layout from another. `plain`: one that says nothing of the dashboard's columns and rows, which are the person's own there. */
export function changeTo(to: Layout, from: Layout, plain: boolean): Layout {
  const own = from.own !== undefined ? from.own : from.grid ?? null, rest = asNamed(to)
  return !plain ? { ...rest, own } : own ? { ...rest, grid: own } : rest
}
/** As it is kept under a name: with its own columns and rows, and none to come back. */
export function asNamed({ own: _, ...l }: Layout): Layout {
  return l
}
/** Without a panel; a tile's own choices go with it. */
export function remove(l: Layout, panel: string): Layout {
  const out = lift(l, panel), { [panel]: _, ...tiles } = out.tiles
  return { ...out, tiles }
}
/** Without a panel, for it to be put elsewhere. */
function lift(l: Layout, panel: string): Layout {
  const path = pathOf(l.dock, panel)
  return { ...(path === undefined ? l : changed(l, path, () => null)), floats: l.floats.filter((f) => f.panel !== panel) }
}
/** Two panels change places, wherever each is. */
export function swapPanels(l: Layout, p: string, q: string): Layout {
  const other = (panel: string) => (panel === p ? q : panel === q ? p : panel)
  const swap = (n: Dock): Dock => (isLeaf(n) ? leaf(other(n.panel)) : { ...n, a: swap(n.a), b: swap(n.b) })
  return { ...l, dock: l.dock && swap(l.dock), floats: l.floats.map((f) => ({ ...f, panel: other(f.panel) })) }
}
/** Puts a panel at a side of another panel, or of the whole; `share` is its part of the room there. */
export function dockAt(l: Layout, panel: string, side: Side, beside?: string, share = 0.5): Layout {
  if (beside === panel) return l
  const node = leaf(panel), rest = lift(l, panel)
  const first = side === 'left' || side === 'top', dir = side === 'left' || side === 'right' ? 'across' as const : 'down' as const
  const put = (n: Dock): Dock => ({ dir, a: first ? node : n, b: first ? n : node, share: first ? share : 1 - share })
  const at = beside === undefined ? '' : pathOf(rest.dock, beside)
  if (at === undefined) return l
  return { ...rest, dock: rest.dock ? change(rest.dock, at, put) : node }
}
/** Has a panel float in this box, over all the others. `moved`: it is as large as it was, and one that goes by the map's controls still does. */
export function floatAt(l: Layout, panel: string, { x, y, w, h }: Box, room: Size, shut = false, moved = false): Layout {
  const end = (at: number, size: number, whole: number) => (at + size / 2 < whole / 3 ? -1 : at + size / 2 > (whole * 2) / 3 ? 1 : 0)
  const from = (a: -1 | 0 | 1, at: number, size: number, whole: number) => Math.round(a < 0 ? at : a > 0 ? whole - at - size : at - (whole - size) / 2)
  const ax = end(x, w, room.w), ay = end(y, h, room.h), was = l.floats.find((f) => f.panel === panel)
  // closed to its strip it is still as high as it was once it opens
  const high = shut && was ? was.h : h
  const f: Float = { panel, ax, ay, x: from(ax, x, w, room.w), y: ay === 0 && high !== h ? Math.round(y - (room.h - high) / 2) : from(ay, y, h, room.h), w: Math.round(w), h: Math.round(high), ...(moved && was?.fit && { fit: true as const }) }
  const rest = lift(l, panel)
  return { ...rest, floats: [...rest.floats, f] }
}
/** The HUD's picture in its place: as large as its shape has room for, in the middle. Freeform it fills it, up to twice as wide as high. */
export function pictureIn(b: Box, aspect: number | undefined): Box {
  const w = Math.round(Math.min(b.w, b.h * (aspect ?? 2))), h = aspect === undefined ? b.h : Math.round(Math.min(b.h, b.w / aspect))
  return { x: b.x + Math.round((b.w - w) / 2), y: b.y + Math.round((b.h - h) / 2), w, h }
}
/** The side of the whole that a floating panel is nearest to. */
export function nearestSide(b: Box, room: Size): Side {
  const far: [Side, number][] = [['left', b.x], ['right', room.w - b.x - b.w], ['bottom', room.h - b.y - b.h], ['top', b.y]]
  return far.reduce((best, one) => (one[1] < best[1] ? one : best))[0]
}
export function newTile(l: Layout, tile: DashboardTile): { panel: string; layout: Layout } {
  let n = 1
  while (`tile:${n}` in l.tiles) n++
  return { panel: `tile:${n}`, layout: { ...l, tiles: { ...l.tiles, [`tile:${n}`]: tile } } }
}

// ---- dragging

export type Target =
  | { kind: 'dock'; side: Side; beside: string | undefined }
  | { kind: 'swap'; with: string }
  | { kind: 'float' }
  /** over its own place: nothing changes */
  | { kind: 'stay' }
/** how near the edge of the whole a panel is docked at that edge, and how much of a panel's side is a place beside it */
const RIM = 14, BAND = 0.25
/**
 * What letting go here does. At the edge of the whole, or past it: docked there. Over a docked panel: beside it near one of its
 * sides, in its place in the middle of it, and floating over it between the two. `free`: a panel that floats already, or a tile,
 * goes where it is taken, and is docked at the edges of the whole alone.
 */
export function targetAt(p: Point, l: Layout, { boxes }: Solved, room: Size, moved: string, free = false): Target {
  const rim: [Side, number][] = [['left', p.x], ['right', room.w - p.x], ['top', p.y], ['bottom', room.h - p.y]]
  const [side, far] = rim.reduce((best, one) => (one[1] < best[1] ? one : best))
  if (far < RIM) return { kind: 'dock', side, beside: undefined }
  if (free) return { kind: 'float' }
  for (const panel of docked(l.dock)) {
    const b = boxes.get(panel)
    if (!b || p.x < b.x || p.x > b.x + b.w || p.y < b.y || p.y > b.y + b.h) continue
    if (panel === moved) return { kind: 'stay' }
    const at: [Side, number][] = [['left', (p.x - b.x) / b.w], ['right', (b.x + b.w - p.x) / b.w], ['top', (p.y - b.y) / b.h], ['bottom', (b.y + b.h - p.y) / b.h]]
    const [near, share] = at.reduce((best, one) => (one[1] < best[1] ? one : best))
    if (share < BAND) return { kind: 'dock', side: near, beside: panel }
    if (Math.hypot(p.x - b.x - b.w / 2, p.y - b.y - b.h / 2) < swapRadius(b)) return { kind: 'swap', with: panel }
    break
  }
  return { kind: 'float' }
}
export const swapRadius = (b: Size): number => clamp(Math.min(b.w, b.h) * 0.16, 14, 60)

export type Edges = Partial<Record<Side, true>>
export interface Guides { x: readonly number[]; y: readonly number[] }
/** how near a line something floating is taken to it, and what is left between it and an edge or another panel */
const NEAR = 7, GAP = 8
/**
 * A floating box on the lines that are near it: the edges and the middle of the whole, and the other panels' edges. Moved as a
 * whole, or by the edges that are dragged alone. `guides`: the lines it is on, to be drawn.
 */
export function snap(b: Box, others: readonly Box[], room: Size, edges?: Edges): { box: Box; guides: Guides } {
  const axis = (at: number, size: number, whole: number, sides: readonly { from: number; to: number }[], low: boolean, high: boolean) => {
    // [the line, where the box's near edge, far edge or middle would be on it]
    const near = [0, GAP, ...sides.flatMap((s) => [s.from, s.to + GAP])], far = [whole, whole - GAP, ...sides.flatMap((s) => [s.to, s.from - GAP])]
    const ways = [
      ...(low ? near.map((line) => ({ line, by: line - at })) : []), ...(high ? far.map((line) => ({ line, by: line - at - size })) : []),
      ...(!edges ? [{ line: whole / 2, by: whole / 2 - at - size / 2 }] : []),
    ]
    const best = ways.reduce<{ line: number; by: number } | undefined>((b, w) => (Math.abs(w.by) <= NEAR && (!b || Math.abs(w.by) < Math.abs(b.by)) ? w : b), undefined)
    return best ?? { line: undefined, by: 0 }
  }
  const x = axis(b.x, b.w, room.w, others.map((o) => ({ from: o.x, to: o.x + o.w })), !edges || edges.left === true, !edges || edges.right === true)
  const y = axis(b.y, b.h, room.h, others.map((o) => ({ from: o.y, to: o.y + o.h })), !edges || edges.top === true, !edges || edges.bottom === true)
  const box = edges
    ? { x: b.x + (edges.left ? x.by : 0), y: b.y + (edges.top ? y.by : 0), w: b.w + (edges.left ? -x.by : edges.right ? x.by : 0), h: b.h + (edges.top ? -y.by : edges.bottom ? y.by : 0) }
    : { ...b, x: b.x + x.by, y: b.y + y.by }
  return { box, guides: { x: x.line === undefined ? [] : [x.line], y: y.line === undefined ? [] : [y.line] } }
}
/** A box with some of its edges dragged by so much: no smaller than its panel can be, in the whole, and of its shape where it has one. */
export function resized(b: Box, edges: Edges, dx: number, dy: number, min: Size, room: Size, aspect?: number): Box {
  let w = clamp(b.w + (edges.left ? -dx : edges.right ? dx : 0), min.w, edges.left ? b.x + b.w : room.w - b.x)
  let h = clamp(b.h + (edges.top ? -dy : edges.bottom ? dy : 0), min.h, edges.top ? b.y + b.h : room.h - b.y)
  if (aspect !== undefined) {
    if (!edges.left && !edges.right) w = h * aspect
    w = Math.min(w, (edges.top ? b.y + b.h : room.h - b.y) * aspect, edges.left ? b.x + b.w : room.w - b.x)
    h = w / aspect
  }
  return { x: edges.left ? b.x + b.w - w : b.x, y: edges.top ? b.y + b.h - h : b.y, w, h }
}

// ---- as it is kept

/** What is docked where, however large each is. */
const dockShape = (n: Dock | null): unknown => (n === null ? null : isLeaf(n) ? n.panel : [n.dir, dockShape(n.a), dockShape(n.b)])
/** Whether two have the same panels in the same places, however large each is, and the dashboard in the same columns and rows. */
export function sameShape(l: Layout, m: Layout): boolean {
  const all = (x: Layout) => JSON.stringify([dockShape(x.dock), x.floats.map((f) => [f.panel, f.ax, f.ay]).sort(), Object.keys(x.tiles).sort(), x.grid && [x.grid.columns, x.grid.rows]])
  return all(l) === all(m)
}
export const writeLayout = (l: Layout): string =>
  JSON.stringify({ dock: l.dock, floats: l.floats, ...(l.grid && { grid: l.grid }), ...(l.own !== undefined && { own: l.own }), tiles: Object.fromEntries(Object.entries(l.tiles).map(([id, t]) => [id, (JSON.parse(writeTiles([t])) as unknown[])[0]])) })

type Raw = Record<string, unknown>
const isRaw = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x)
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
/** no panel is there twice, and none that says nothing: undefined for what is not a layout */
export function readLayout(value: unknown): Layout | undefined {
  let raw = value
  if (typeof value === 'string') {
    try { raw = JSON.parse(value) } catch { return undefined }
  }
  if (!isRaw(raw)) return undefined
  const seen = new Set<string>(), tiles: Record<string, DashboardTile> = {}
  for (const [id, t] of Object.entries(isRaw(raw['tiles']) ? raw['tiles'] : {})) {
    const tile = readTiles(JSON.stringify([t]))?.[0]
    if (isTile(id) && tile) tiles[id] = tile
  }
  const known = (panel: unknown): panel is string => {
    if (typeof panel !== 'string' || !/^(map|hud|tabs:(hud|map)|tab:.+|tile:.+)$/.test(panel) || seen.has(panel) || (isTile(panel) && !tiles[panel])) return false
    seen.add(panel)
    return true
  }
  const dock = (n: unknown, deep = 0): Dock | null => {
    if (!isRaw(n) || deep > 24) return null
    if ('panel' in n) return known(n['panel']) ? leaf(n['panel']) : null
    const a = dock(n['a'], deep + 1), b = dock(n['b'], deep + 1), share = n['share'], px = n['px']
    if (!a || !b) return a ?? b
    return { dir: n['dir'] === 'down' ? 'down' : 'across', a, b, ...(isNumber(share) ? { share: clamp(share, 0, 1) } : isRaw(px) && isNumber(px['size']) && { px: { of: px['of'] === 'b' ? 'b' as const : 'a' as const, size: px['size'] } }) }
  }
  const third = (x: unknown) => (x === -1 || x === 1 ? x : 0)
  const whole = dock(raw['dock']), floats = (Array.isArray(raw['floats']) ? raw['floats'] : []).flatMap((f: unknown): Float[] => {
    if (!isRaw(f) || ![f['x'], f['y'], f['w'], f['h']].every(isNumber) || !known(f['panel'])) return []
    // the map may have the place of a smaller video, which has its size again as they change back
    const { x, y, w, h } = f as unknown as Box, min = leastFloating(f['panel'] === MAP ? HUD : f['panel'])
    return [{ panel: f['panel'], ax: third(f['ax']), ay: third(f['ay']), x, y, w: Math.max(min.w, w), h: Math.max(min.h, h), ...(f['fit'] === true && { fit: true as const }) }]
  })
  if (!whole && floats.length === 0 && raw['dock'] !== null) return undefined
  const many = (n: number, most: number) => clamp(Math.round(n), 1, most)
  const gridIn = (g: unknown) => (isRaw(g) && isNumber(g['columns']) && isNumber(g['rows']) ? { columns: many(g['columns'], MOST_GRID.columns), rows: many(g['rows'], MOST_GRID.rows) } : undefined)
  const grid = gridIn(raw['grid']), own = raw['own'] === null ? null : gridIn(raw['own'])
  // a tile that is nowhere is not kept
  return { dock: whole, floats, ...(grid && { grid }), ...(own !== undefined && { own }), tiles: Object.fromEntries(Object.entries(tiles).filter(([id]) => seen.has(id))) }
}

/**
 * Editing the FLY screen's layout, as a phone's home screen is: its panels are taken hold of and put elsewhere, taken away with
 * the X in their corner and brought back from the tray. Each change is kept as it is made, and Undo takes it back.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode, type RefObject, type WheelEvent } from 'react'
import { createPortal } from 'react-dom'
import { plannerUnits } from '@tgcs/core/dashboard/units.ts'
import { colorFor, defaults, tileOf, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { clamp } from '@tgcs/core/util/math.ts'
import { Button, cx, Icon, Menu, prompt, type IconName, type MenuEntry } from '../../components/index.ts'
import { useShortcut } from '../../shell/shortcuts.ts'
import { useUnits } from '../../stores/index.ts'
import { useLook } from '../../theme/theme.ts'
import { EditTile } from '../dashboard/EditTile.tsx'
import { GridPicker } from '../dashboard/GridPicker.tsx'
import { useKeptTiles } from '../dashboard/kept.ts'
import { useCustomNames } from '../dashboard/live.ts'
import type { Groups } from './groups.ts'
import {
  DASHBOARD, dockAt, docked, firstSize, floatAt, floating, gridSize, has, HUD, isTile, leastFloating, MAP, nearestSide, newTile, nodeAt, placed, remove, resized, sameShape, snap, solve, swapPanels, swapRadius, swapSides, TABS, targetAt, UNDER, withGrid,
  type Box, type Edges, type Guides, type Layout, type Side, type Size, type Solved, type Target, type View,
} from './model.ts'
import { panelIcon, panelName } from './names.ts'
import { presets } from './presets.ts'
import { edit, keepLayout, redo, undo, useEditing, useNamed } from './store.ts'

/** What is dragged: a panel, or a part with several in it. `layout`: what it is taken from, which has a new tile in it. */
type Source = { panel: string; layout: Layout; fresh: boolean } | { path: string; layout: Layout }
type Aim = Target | { kind: 'away' }
interface Drag { source: Source; x: number; y: number; aim: Aim; /** where it would be */ at: Box | undefined; guides: Guides }
const NONE: Guides = { x: [], y: [] }
/** how far something is taken before it is dragged */
const SLOP = 4
/** by an arrow key */
const STEP = 8

interface Context { canvas: RefObject<HTMLDivElement | null>; layout: Layout; room: Size; solved: Solved; viewOf(l: Layout): View; setLive(l: Layout | undefined): void }
export interface Arrange {
  drag: Drag | undefined
  /** the docked panels that are dragged, which stay where they are until they are let go */
  lifted: readonly string[]
  start(e: PointerEvent, source: Source, /** instead of a drag: a press */ press?: () => void): void
  resize(e: PointerEvent, panel: string, edges: Edges): void
  /** moves one that floats, also while nothing is edited: it is not docked, nor taken to any line */
  carry(e: PointerEvent, panel: string): void
  /** the tile whose window is open; one that was only just put there goes again with Cancel */
  tile: { panel: string; fresh: boolean } | undefined
  editTile(tile: { panel: string; fresh: boolean } | undefined): void
}

/** a box round several */
function around(boxes: readonly Box[]): Box | undefined {
  if (!boxes.length) return undefined
  const x = Math.min(...boxes.map((b) => b.x)), y = Math.min(...boxes.map((b) => b.y))
  return { x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y }
}
/** the part of a box at one of its sides */
const sideOf = ({ x, y, w, h }: Box, side: Side, share: number): Box => ({
  left: { x, y, w: w * share, h }, right: { x: x + w * (1 - share), y, w: w * share, h }, top: { x, y, w, h: h * share }, bottom: { x, y: y + h * (1 - share), w, h: h * share },
}[side])
const within = (b: Box, room: Size): Box => ({ ...b, x: clamp(b.x, 0, Math.max(0, room.w - b.w)), y: clamp(b.y, 0, Math.max(0, room.h - b.h)) })
const fitted = (s: Size, room: Size): Size => ({ w: Math.min(s.w, room.w * 0.8), h: Math.min(s.h, room.h * 0.8) })
/** How much of the whole a panel takes at its edge: as much as it had, within reason. */
const shareAt = (side: Side, b: Size | undefined, room: Size, most = 0.6): number => (b ? clamp(side === 'left' || side === 'right' ? b.w / room.w : b.h / room.h, 0.12, most) : 0.35)

/** A panel at an edge of the whole, with its share of it: a dashboard whose rows are known is as high as they need along the top or the bottom. */
function atEdge(l: Layout, what: string | { path: string }, side: Side, was: Size | undefined, room: Size, most?: number): { layout: Layout; share: number } {
  const grid = what === DASHBOARD && (side === 'top' || side === 'bottom') ? l.grid : undefined
  const share = grid ? Math.min(0.6, gridSize(grid).h / room.h) : shareAt(side, was, room, most), next = dockAt(l, what, side, undefined, share)
  return { layout: grid ? withGrid(next, grid) : next, share }
}

export function useArrange({ canvas, layout, room, solved, viewOf, setLive }: Context): Arrange {
  const [drag, setDrag] = useState<Drag>(), [tile, editTile] = useState<Arrange['tile']>()
  const stop = useRef<() => void>(undefined)
  useEffect(() => () => stop.current?.(), [])
  /** Follows the pointer until it is let go; Escape, and the window left, put all as it was. */
  const follow = (e: PointerEvent, move: (m: { clientX: number; clientY: number }) => void, end: (done: boolean, moved: boolean) => void) => {
    if (e.button !== 0) return
    e.preventDefault()
    const from = { x: e.clientX, y: e.clientY }, id = e.pointerId
    let moved = false
    const moves = (m: globalThis.PointerEvent) => {
      if (m.pointerId !== id || (!moved && Math.hypot(m.clientX - from.x, m.clientY - from.y) < SLOP)) return
      moved = true
      move(m)
    }
    const over = (done: boolean) => {
      window.removeEventListener('pointermove', moves)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', key, true)
      stop.current = undefined
      end(done, moved)
    }
    const up = (m: globalThis.PointerEvent) => { if (m.pointerId === id) over(true) }, cancel = () => over(false)
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== 'Escape') return
      k.preventDefault()
      k.stopPropagation()
      over(false)
    }
    window.addEventListener('pointermove', moves)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', key, true)
    stop.current = () => over(false)
  }
  /** The click that a drag ends with is none on what it began on. */
  const noClick = () => {
    const stopIt = (c: Event) => { c.stopPropagation(); c.preventDefault() }
    window.addEventListener('click', stopIt, { capture: true, once: true })
    setTimeout(() => window.removeEventListener('click', stopIt, true))
  }
  /** a point of the window on the screen that is edited, which is drawn smaller */
  const pointOn = (m: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect(), s = r.width / room.w || 1
    return { x: (m.clientX - r.left) / s, y: (m.clientY - r.top) / s }
  }
  const floats = (but: string) => layout.floats.filter((f) => f.panel !== but).flatMap((f) => solved.boxes.get(f.panel) ?? [])

  const start: Arrange['start'] = (e, source, press) => {
    const panel = 'panel' in source ? source.panel : undefined, group = 'path' in source ? source.path : undefined
    const mine = panel !== undefined ? [panel] : docked(nodeAt(layout.dock, group!))
    const was = around(mine.flatMap((p) => solved.boxes.get(p) ?? [])), first = pointOn(e), fresh = 'fresh' in source && source.fresh
    const flies = panel !== undefined && !fresh && floating(layout, panel), free = flies || (panel !== undefined && isTile(panel))
    const view = viewOf(source.layout), size = panel === undefined ? undefined : flies ? was! : fitted(firstSize(panel, view, source.layout.grid), room)
    const shut = view.shut && panel === UNDER && flies
    let next = layout, aim: Aim = { kind: 'stay' }
    follow(e, (m) => {
      const p = pointOn(m)
      let at: Box | undefined, guides = NONE
      aim = document.elementFromPoint(m.clientX, m.clientY)?.closest('.fe-tray') ? { kind: 'away' } : targetAt(p, layout, solved, room, mine, { free, group: group !== undefined })
      // one that floats goes with the pointer by where it was taken hold of, and any other has it in its middle
      const loose = size && within({ ...size, x: flies ? was!.x + p.x - first.x : p.x - size.w / 2, y: flies ? was!.y + p.y - first.y : p.y - size.h / 2 }, room)
      const snapped = loose && snap(loose, floats(panel!), room)
      const what = panel ?? { path: group! }, edge = aim.kind === 'dock' && aim.beside === undefined ? atEdge(source.layout, what, aim.side, was ?? size, room) : undefined, share = edge?.share ?? 0.5
      if (aim.kind === 'dock') next = edge?.layout ?? dockAt(source.layout, what, aim.side, aim.beside)
      else if (aim.kind === 'swap') next = swapPanels(source.layout, panel!, aim.with)
      else if (aim.kind === 'float' && snapped) {
        next = floatAt(source.layout, panel!, snapped.box, room, shut, flies)
        guides = snapped.guides
      } else next = aim.kind === 'away' && panel !== undefined && !fresh ? remove(source.layout, panel) : layout
      // on the screen as it is now: what is dragged leaves its room to the others only once it is let go
      if (aim.kind === 'float') at = snapped?.box
      else if (aim.kind === 'swap') at = solved.boxes.get(aim.with)
      else if (aim.kind === 'dock') at = sideOf(aim.beside === undefined ? { x: 0, y: 0, ...room } : solved.boxes.get(aim.beside)!, aim.side, share)
      if (flies && snapped) setLive(floatAt(layout, panel!, snapped.box, room, shut, true))
      setDrag({ source, x: m.clientX, y: m.clientY, aim, at, guides })
    }, (done, moved) => {
      setDrag(undefined)
      setLive(undefined)
      if (!moved) return done ? press?.() : undefined
      if (!done || (aim.kind === 'away' && fresh) || aim.kind === 'stay') return
      keepLayout(next)
      if (fresh && panel !== undefined && isTile(panel)) editTile({ panel, fresh: true })
    })
  }
  const resize: Arrange['resize'] = (e, panel, edges) => {
    e.stopPropagation()
    const was = solved.boxes.get(panel)!, first = pointOn(e), view = viewOf(layout), aspect = panel === HUD ? view.aspect : undefined, shut = view.shut && panel === UNDER
    let next: Layout | undefined
    follow(e, (m) => {
      const p = pointOn(m), min = leastFloating(panel), box = resized(was, edges, p.x - first.x, p.y - first.y, shut ? { w: min.w, h: was.h } : min, room, aspect)
      // a shape that is fixed would be off it on a line
      const at = aspect === undefined ? snap(box, floats(panel), room, edges) : { box, guides: NONE }
      next = floatAt(layout, panel, at.box, room, shut)
      setLive(next)
      setDrag({ source: { panel, layout, fresh: false }, x: m.clientX, y: m.clientY, aim: { kind: 'float' }, at: undefined, guides: at.guides })
    }, (done, moved) => {
      setDrag(undefined)
      setLive(undefined)
      if (moved) noClick()
      if (done && next) keepLayout(next)
    })
  }
  const carry: Arrange['carry'] = (e, panel) => {
    const was = solved.boxes.get(panel)!, first = pointOn(e), shut = viewOf(layout).shut && panel === UNDER
    let next: Layout | undefined
    follow(e, (m) => {
      const p = pointOn(m)
      next = floatAt(layout, panel, within({ ...was, x: was.x + p.x - first.x, y: was.y + p.y - first.y }, room), room, shut, true)
      setLive(next)
    }, (done, moved) => {
      setLive(undefined)
      if (moved) noClick()
      if (done && next) keepLayout(next)
    })
  }
  const lifted = drag && drag.aim.kind !== 'stay' ? ('panel' in drag.source ? (floating(layout, drag.source.panel) && drag.aim.kind !== 'dock' && drag.aim.kind !== 'away' ? [] : [drag.source.panel]) : docked(nodeAt(layout.dock, drag.source.path))) : []
  return { drag, lifted, start, resize, carry, tile, editTile }
}

export const edgesOf: readonly [string, Edges][] = [
  ['n', { top: true }], ['s', { bottom: true }], ['w', { left: true }], ['e', { right: true }], ['nw', { top: true, left: true }], ['ne', { top: true, right: true }], ['sw', { bottom: true, left: true }], ['se', { bottom: true, right: true }],
]
/** a button on a panel: a press of it is not one on the panel */
function Knob({ icon, label, className, onClick }: { icon: IconName; label: string; className?: string; onClick(e: MouseEvent<HTMLButtonElement>): void }) {
  return <button type="button" className={cx('fe-knob', className)} aria-label={label} data-tip={label} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onClick={onClick}><Icon name={icon} size={14} stroke={2.4} /></button>
}
/** So small a panel has its buttons over it, and no name. */
const isSmall = (b: Size) => b.w < 210 || b.h < 96

/** What is over the panels while they are edited: a cover for each that is taken hold of, and what a drag does. */
export function EditLayer({ layout, kept, solved, room, arrange, viewOf, setLive, dash }: { layout: Layout; kept: Layout; solved: Solved; room: Size; arrange: Arrange; viewOf(l: Layout): View; setLive(l: Layout | undefined): void; /** the panel the dashboard is in */ dash: string | undefined }) {
  const [grid, setGrid] = useState<Element>(), tiles = useKeptTiles().tiles.length
  const { drag } = arrange, floats = layout.floats.map((f) => f.panel)
  useShortcut('Escape', 'Done with the layout', () => edit(false))
  useShortcut('Ctrl+Z', 'Undo a change of the layout', undo)
  useShortcut('Ctrl+Y', 'Redo a change of the layout', redo)
  useShortcut('Ctrl+Shift+Z', 'Redo a change of the layout', redo)
  const float = (panel: string, b: Box) => {
    const s = fitted(firstSize(panel, viewOf(kept), kept.grid), room)
    keepLayout(floatAt(kept, panel, within({ ...s, x: b.x + (b.w - s.w) / 2, y: b.y + (b.h - s.h) / 2 }, room), room))
  }
  const dock = (panel: string, b: Box) => { const side = nearestSide(b, room); keepLayout(atEdge(kept, panel, side, b, room, 0.5).layout) }
  const keys = (e: KeyboardEvent, panel: string, b: Box) => {
    if (e.target !== e.currentTarget) return
    const by = { ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP] }[e.key]
    if (e.key === 'Delete' || e.key === 'Backspace') keepLayout(remove(kept, panel))
    else if (e.key === 'Enter' && isTile(panel)) arrange.editTile({ panel, fresh: false })
    else if (by && floats.includes(panel)) {
      const [x = 0, y = 0] = by, view = viewOf(kept), shut = view.shut && panel === UNDER
      keepLayout(floatAt(kept, panel, e.shiftKey ? resized(b, { right: true, bottom: true }, x, y, leastFloating(panel), room, panel === HUD ? view.aspect : undefined) : within({ ...b, x: b.x + x, y: b.y + y }, room), room, shut, !e.shiftKey))
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  const target = drag && drag.aim.kind === 'swap' ? solved.boxes.get(drag.aim.with) : undefined
  return (
    <div className={cx('fe', drag && 'dragging')}>
      {[...solved.boxes].map(([panel, b]) => {
        const over = floats.indexOf(panel), small = isSmall(b), name = panelName(layout, panel), tile = isTile(panel)
        return (
          <div key={panel} className={cx('fe-box', over >= 0 && 'over', small && 'small', small && b.w >= 210 && 'wide', small && b.y < 44 && 'low', arrange.lifted.includes(panel) && 'lifted')} style={{ ...placed(b), zIndex: over + 1 }}
            role="group" tabIndex={0} aria-label={name} data-edit={panel}
            onPointerDown={(e) => arrange.start(e, { panel, layout: kept, fresh: false })}
            onDoubleClick={() => { if (tile) arrange.editTile({ panel, fresh: false }) }} onKeyDown={(e) => keys(e, panel, b)}>
            <Knob className="away" icon="x" label={`Remove ${name}`} onClick={() => keepLayout(remove(kept, panel))} />
            <div className="fe-tools">
              {tile && <Knob icon="gear" label={`Change ${name}`} onClick={() => arrange.editTile({ panel, fresh: false })} />}
              {panel === dash && <Knob icon="tools" label="Columns and Rows" onClick={({ currentTarget }) => setGrid((g) => (g ? undefined : currentTarget))} />}
              {over >= 0 ? <Knob icon="dockside" label={`Dock ${name}`} onClick={() => dock(panel, b)} /> : <Knob icon="pop" label={`Float ${name}`} onClick={() => float(panel, b)} />}
            </div>
            {!small && <span className="fe-name"><Icon name={panelIcon(panel)} size={16} /><span className="el">{name}</span></span>}
            {over >= 0 && edgesOf.map(([at, edges]) => <i key={at} className={`fe-edge at-${at}`} onPointerDown={(e) => arrange.resize(e, panel, edges)} />)}
          </div>
        )
      })}
      {/* what is on a bar's two sides changes places as a whole: the HUD's column with the map's, by one press */}
      {!drag && solved.bars.map((bar) => (
        <div key={bar.path} className={cx('fe-swap', bar.dir)} style={{ left: bar.box.x + bar.box.w / 2, top: bar.box.y + bar.box.h / 2 }}>
          <Knob icon="swap" label={bar.dir === 'across' ? 'Swap left and right' : 'Swap top and bottom'} onClick={() => keepLayout(swapSides(kept, bar.path))} />
        </div>
      ))}
      {!drag && solved.groups.map(({ path, box }) => (
        <button key={path} type="button" className="fe-grip" aria-label="Move these panels together" data-tip="Move these panels together" data-group={path} style={{ left: box.x + box.w / 2 + (path.length - 1) * 64, top: box.y }}
          onPointerDown={(e) => arrange.start(e, { path, layout: kept })}><Icon name="grip" size={14} /></button>
      ))}
      {drag?.at && <div className={cx('fe-drop', drag.aim.kind)} style={placed(drag.at)}><span>{said(layout, drag.aim)}</span></div>}
      {target && <i className="fe-ring" style={{ left: target.x + target.w / 2, top: target.y + target.h / 2, width: swapRadius(target) * 2, height: swapRadius(target) * 2 }} />}
      {drag?.guides.x.map((x) => <i key={`x${x}`} className="fe-guide" style={{ left: x, top: 0, bottom: 0, width: 1 }} />)}
      {drag?.guides.y.map((y) => <i key={`y${y}`} className="fe-guide" style={{ top: y, left: 0, right: 0, height: 1 }} />)}
      {drag && !floating(kept, 'panel' in drag.source ? drag.source.panel : '') && createPortal(<div className="fe-hand" style={{ left: drag.x, top: drag.y }}>{'panel' in drag.source ? <><Icon name={panelIcon(drag.source.panel)} size={16} />{panelName(drag.source.layout, drag.source.panel)}</> : <><Icon name="grip" size={16} />Panels</>}</div>, document.body)}
      {grid && <GridPicker anchor={grid} grid={kept.grid} count={tiles} onPick={(g) => keepLayout(withGrid(kept, g))} onClose={() => setGrid(undefined)} />}
      {arrange.tile && layout.tiles[arrange.tile.panel] && <TileWindow panel={arrange.tile.panel} fresh={arrange.tile.fresh} layout={kept} setLive={setLive} onClose={() => arrange.editTile(undefined)} />}
    </div>
  )
}
/** What letting go here does, in words. */
function said(l: Layout, aim: Aim): string {
  if (aim.kind === 'float') return 'Float here'
  if (aim.kind === 'swap') return `Swap with ${panelName(l, aim.with)}`
  if (aim.kind !== 'dock') return ''
  if (aim.beside === undefined) return { left: 'Dock at the left', right: 'Dock at the right', top: 'Dock at the top', bottom: 'Dock at the bottom' }[aim.side]
  const name = panelName(l, aim.beside)
  return { left: `Left of ${name}`, right: `Right of ${name}`, top: `Above ${name}`, bottom: `Below ${name}` }[aim.side]
}

/** A tile's own window, the dashboard's: each change is on the screen as it is made. */
function TileWindow({ panel, fresh, layout, setLive, onClose }: { panel: string; fresh: boolean; layout: Layout; setLive(l: Layout | undefined): void; onClose(): void }) {
  const units = useUnits(), planner = useMemo(() => plannerUnits(units), [units]), customNames = useCustomNames(), bars = useLook((s) => s.tile.range === 'bar')
  const [tile, setTile] = useState(layout.tiles[panel]!), latest = useRef(tile)
  const show = (t: DashboardTile) => {
    latest.current = t
    setTile(t)
    setLive({ ...layout, tiles: { ...layout.tiles, [panel]: t } })
  }
  const close = (next?: Layout) => {
    setLive(undefined)
    if (next) keepLayout(next)
    onClose()
  }
  return (
    <EditTile tile={tile} bars={bars} planner={planner} customNames={customNames} onChange={show} onCancel={() => close(fresh ? remove(layout, panel) : undefined)} onRemove={() => close(remove(layout, panel))}
      onDone={() => close({ ...layout, tiles: { ...layout.tiles, [panel]: { ...latest.current, label: latest.current.label.trim() } } })} />
  )
}

/** A layout in small: its panels where they would be. */
function Thumb({ layout, room }: { layout: Layout; room: Size }) {
  const boxes = useMemo(() => solve(layout, room, { aspect: 4 / 3, shut: true }).boxes, [layout, room]), order = layout.floats.map((f) => f.panel)
  const part = (at: number, whole: number) => `${((at / whole) * 100).toFixed(2)}%`
  return (
    <span className="fe-thumb" aria-hidden style={{ aspectRatio: `${room.w} / ${room.h}` }}>
      {[...boxes].map(([panel, b]) => (
        <i key={panel} className={cx(panel === MAP && 'map', panel === HUD && 'hud', order.includes(panel) && 'over')} style={{ left: part(b.x, room.w), top: part(b.y, room.h), width: part(b.w, room.w), height: part(b.h, room.h), zIndex: order.indexOf(panel) + 1 } as CSSProperties} />
      ))}
    </span>
  )
}

/** A mouse's wheel goes along a row that scrolls sideways, notch after notch; a trackpad does so by itself. */
function useSideways() {
  const to = useRef({ left: 0, at: -Infinity })
  return (e: WheelEvent<HTMLElement>) => {
    if (e.deltaX !== 0 || e.shiftKey || e.ctrlKey) return
    const row = e.currentTarget, from = e.timeStamp - to.current.at < 250 ? to.current.left : row.scrollLeft
    to.current = { left: clamp(from + e.deltaY, 0, row.scrollWidth - row.clientWidth), at: e.timeStamp }
    row.scrollTo({ left: to.current.left, behavior: 'smooth' })
  }
}
/** Under the screen: the layouts to start from and the person's own, the panels that are not on the screen, and Undo and Done. */
export function Tray({ layout, room, groups, arrange }: { layout: Layout; room: Size; groups: Groups; arrange: Arrange }) {
  const sideways = useSideways()
  const past = useEditing((s) => s.past.length > 0), future = useEditing((s) => s.future.length > 0), named = useNamed()
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; name: string }>()
  const saveAs = async () => {
    const name = await prompt({ title: 'Save Layout', label: 'Name', value: `Layout ${named.list.length + 1}`, action: 'Save', check: (t) => (t.trim() ? undefined : 'A layout needs a name') })
    if (name?.trim()) named.save(name.trim(), layout)
  }
  const entries = (name: string): MenuEntry[] => [
    { label: 'Replace with this layout', onSelect: () => named.save(name, layout) },
    { label: 'Rename', onSelect: () => void prompt({ title: 'Rename Layout', label: 'Name', value: name, action: 'Rename', check: (t) => (t.trim() ? undefined : 'A layout needs a name') }).then((to) => { if (to?.trim()) named.rename(name, to.trim()) }) },
    'divider',
    { label: 'Delete', onSelect: () => named.remove(name) },
  ]
  const thumb = (key: string, label: string, tip: string | undefined, to: Layout, own?: string): ReactNode => (
    <div key={key} className="fe-layout">
      <button type="button" aria-pressed={sameShape(layout, to)} aria-label={label} data-tip={tip} onClick={() => keepLayout(to)}
        onContextMenu={(e) => { if (!own) return; e.preventDefault(); setMenu({ at: { x: e.clientX, y: e.clientY }, name: own }) }}>
        <Thumb layout={to} room={room} /><span className="el" {...(own && { translate: 'no' })}>{label}</span>
      </button>
      {own && <button type="button" className="fe-more" aria-label={`More for ${own}`} onClick={(e) => setMenu({ at: { x: e.clientX, y: e.clientY }, name: own })}><Icon name="more" size={14} /></button>}
    </div>
  )
  const gone = [MAP, HUD, TABS, UNDER].filter((p) => !has(layout, p)), tabs = groups.all.map((t) => `tab:${t}`).filter((p) => !has(layout, p))
  /** one that is pressed and not dragged: in the middle, or as the whole where nothing is docked */
  const add = (panel: string, from: Layout) => {
    if (!from.dock && !isTile(panel)) return keepLayout(dockAt(from, panel, 'left'))
    const s = fitted(firstSize(panel, { aspect: 4 / 3, shut: false }, from.grid), room), at = { ...s, x: Math.round((room.w - s.w) / 2), y: Math.round((room.h - s.h) / 2) }
    // not right over another that was put there the same way
    const taken = (b: Box) => from.floats.some((f) => { const o = solve({ ...from, floats: [f] }, room, { aspect: 4 / 3, shut: false }).boxes.get(f.panel); return o && Math.abs(o.x - b.x) < 12 && Math.abs(o.y - b.y) < 12 })
    while (taken(at) && at.y + at.h + 28 < room.h) { at.x += 28; at.y += 28 }
    keepLayout(floatAt(from, panel, within(at, room), room))
    if (isTile(panel)) arrange.editTile({ panel, fresh: true })
  }
  const chip = (panel: string, name: string, icon: IconName) => (
    <button key={panel} type="button" className="fe-chip" data-add={panel} onPointerDown={(e) => arrange.start(e, { panel, layout, fresh: true }, () => add(panel, layout))}
      // by the keyboard: the pointer's press is heard above, where one that became a drag is none
      onClick={(e) => { if (e.detail === 0) add(panel, layout) }}><Icon name={icon} size={16} />{name}</button>
  )
  // a value that is not on the screen yet, for a start
  const value = defaults.find((t) => !Object.values(layout.tiles).some((x) => x.value === t.value))?.value ?? 'alt'
  const withTile = () => newTile(layout, tileOf(value, { color: colorFor(value, Object.values(layout.tiles)) }))
  const removing = arrange.drag?.aim.kind === 'away' && !('fresh' in arrange.drag.source && arrange.drag.source.fresh)
  return (
    <section className={cx('fe-tray', removing && 'removing')} aria-label="Layout editor">
      <header>
        <b>Edit layout</b>
        <span className="t2 el">Drag a panel to move, dock or float it. Drag it down here to remove it.</span>
        <span className="grow" />
        <Button size="small" icon="undo" disabled={!past} onClick={undo}>Undo</Button>
        <Button size="small" icon="redo" disabled={!future} onClick={redo}>Redo</Button>
        <Button size="small" variant="primary" icon="check" onClick={() => edit(false)}>Done</Button>
      </header>
      <div className="fe-shelf">
        <div className="fe-layouts" role="group" aria-label="Layouts" onWheel={sideways}>
          {presets.map((p) => thumb(p.id, p.label, p.tip, p.layout))}
          {named.list.map((n) => thumb(`own:${n.name}`, n.name, undefined, n.layout, n.name))}
          <div className="fe-layout"><button type="button" onClick={() => void saveAs()}><span className="fe-thumb" style={{ aspectRatio: `${room.w} / ${room.h}` }}><Icon name="plus" size={20} /></span><span className="el">Save layout</span></button></div>
        </div>
        <div className="fe-panels" role="group" aria-label="Panels to add">
          {gone.map((p) => chip(p, panelName(layout, p), panelIcon(p)))}
          <button type="button" className="fe-chip" data-add="tile" onPointerDown={(e) => { const t = withTile(); arrange.start(e, { ...t, fresh: true }, () => add(t.panel, t.layout)) }} onClick={(e) => { if (e.detail === 0) { const t = withTile(); add(t.panel, t.layout) } }}><Icon name="chart" size={16} />Single value</button>
          {tabs.map((p) => chip(p, panelName(layout, p), panelIcon(p)))}
        </div>
      </div>
      {removing && <div className="fe-bin"><Icon name="trash" size={22} />Remove</div>}
      {menu && <Menu entries={entries(menu.name)} anchor={menu.at} label={menu.name} onClose={() => setMenu(undefined)} />}
    </section>
  )
}

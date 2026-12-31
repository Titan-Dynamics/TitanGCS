/**
 * The panels of the FLY screen, each in its box (model.ts), with the bars between those that are docked. A panel that goes
 * elsewhere, by a bar, a layout or a drag, is the same element all the while: the map and the video go on as they are.
 */
import './layout.css'
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { clamp } from '@tgcs/core/util/math.ts'
import { Button, cx, EmptyState } from '../../components/index.ts'
import { PartBoundary } from '../../shell/ErrorBoundary.tsx'
import { useShown } from '../../shell/shortcuts.ts'
import { setPanelsMoving } from '../../shell/shown.ts'
import { still, useLinger } from '../../theme/motion.ts'
import { Tiles } from '../dashboard/Tiles.tsx'
import { useAspect } from '../hud/aspect.ts'
import { HudPane } from '../hud/HudPane.tsx'
import { coverMap, useMapEdges } from '../map/edges.ts'
import { FlyMap } from '../map/FlyMap.tsx'
import { byId, Pages } from '../pages.tsx'
import { Strip } from '../Strip.tsx'
import { edgesOf, EditLayer, Tray, useArrange } from './Editor.tsx'
import type { Groups } from './groups.ts'
import { panelName } from './names.ts'
import { atFoot, closes, DASHBOARD, docked, floating, has, HUD, isTile, MAP, pictureIn, placed, remove, setShare, solve, swapPanels, tabIn, TABS, UNDER, type Bar, type Box, type Layout, type Size, type Solved, type View } from './model.ts'
import { edit, keepLayout, layoutNow, useEditing } from './store.ts'

const shapes = { '4:3': 4 / 3, '16:9': 16 / 9, free: undefined } as const
/** how long the panels take to their new places: motion.long, and a little more */
const MOVES = 420
/** while it is edited the screen is drawn smaller, for the tray under it: the tray's height, and what is left round the screen */
const TRAY = 176, ROUND = 18
/** The panels go from the boxes they had; `going`: they are on their way, and not still being made ready where they were. */
interface Move { from: ReadonlyMap<string, Box>; going: boolean }
/** they go on as they are while a panel is dragged */
const TheMap = memo(FlyMap), Hud = memo(HudPane)

export function FlyCanvas({ layout, groups }: { layout: Layout; groups: Groups }) {
  const el = useRef<HTMLDivElement>(null), [room, setRoom] = useState<Size>()
  useLayoutEffect(() => {
    const box = el.current
    if (!box) return
    const take = () => setRoom((r) => (r?.w === box.clientWidth && r.h === box.clientHeight ? r : { w: box.clientWidth, h: box.clientHeight }))
    take()
    const watch = new ResizeObserver(take)
    watch.observe(box)
    return () => watch.disconnect()
  }, [])
  const editing = useEditing((s) => s.on), shown = useShown()
  useEffect(() => { if (!shown && useEditing.getState().on) edit(false) }, [shown])
  useEffect(() => () => edit(false), [])

  // the layout while something of it is dragged, in place of the kept one
  const [live, setLive] = useState<Layout>(), now = live ?? layout
  // docked it is closed while the layout is edited, and what is over it where it is without it
  const aspect = useAspect(), closed = groups.open.map === undefined || (editing && !floating(layout, UNDER)), controls = useMapEdges((s) => s.controls)
  const viewOf = useCallback((l: Layout): View => ({ aspect: shapes[aspect], shut: closed && closes(l), controls }), [aspect, closed, controls])
  const solved = useMemo<Solved>(() => (room ? solve(now, room, viewOf(now)) : { boxes: new Map(), bars: [] }), [now, room, viewOf])
  // as they are drawn: the HUD is as large as its picture, whose frame is the panel's, with nothing round it
  const drawn = useMemo<Solved['boxes']>(() => new Map([...solved.boxes].map(([p, b]) => [p, p === HUD ? pictureIn(b, shapes[aspect]) : b])), [solved, aspect])
  const arrange = useArrange({ canvas: el, layout, room: room ?? { w: 0, h: 0 }, solved, viewOf, setLive })

  // what floats over the map, on the map: its own parts go out of the way (map/Corners.tsx)
  useLayoutEffect(() => {
    const map = solved.boxes.get(MAP), order = now.floats.map((f) => f.panel)
    coverMap('panels', map ? order.slice(order.indexOf(MAP) + 1).flatMap((p) => { const b = solved.boxes.get(p); return b ? [{ ...b, x: b.x - map.x, y: b.y - map.y }] : [] }) : [])
  }, [solved, now.floats])
  useEffect(() => () => coverMap('panels', []), [])

  // The panels go to their new places where the layout, the HUD's shape or a pane that opens says so; with a bar, a finger or
  // the window they are where that has them at once.
  // To go smoothly nothing is made or drawn on the way: what is in each panel is first as large as it will be, or as it was where
  // that is larger, still in its old place; then only the frames move, over pictures that rest (shell/shown.ts, layout.css)
  const why = `${JSON.stringify([now.dock, now.floats])}|${aspect}|${closed}`, [at, setAt] = useState({ why, boxes: drawn }), [move, setMove] = useState<Move>()
  if (at.why !== why || at.boxes !== drawn) {
    setAt({ why, boxes: drawn })
    if (at.why !== why) setMove(live || at.boxes.size === 0 || still() ? undefined : { from: at.boxes, going: false })
  }
  useEffect(() => {
    if (!move) return
    if (move.going) {
      const timer = setTimeout(() => setMove(undefined), MOVES)
      return () => clearTimeout(timer)
    }
    // after the frame that has all of it drawn
    let frame = requestAnimationFrame(() => { frame = requestAnimationFrame(() => setMove({ ...move, going: true })) })
    return () => cancelAnimationFrame(frame)
  }, [move])
  const moving = move?.going === true
  useLayoutEffect(() => {
    if (!moving) return
    setPanelsMoving(true)
    return () => setPanelsMoving(false)
  }, [moving])
  const boxes = useMemo<Solved['boxes']>(() => (move && !move.going ? new Map([...drawn].map(([p, b]) => [p, move.from.get(p) ?? b])) : drawn), [move, drawn])
  const edited = useMemo<Solved>(() => ({ ...solved, boxes }), [solved, boxes])

  const small = room && editing ? clamp((room.h - TRAY - ROUND * 2) / room.h, 0.4, 1) : 1
  const both = has(layout, HUD) && has(layout, MAP), swaps = useMemo(() => (both ? { onSwap: () => keepLayout(swapPanels(layoutNow(), HUD, MAP)) } : {}), [both])
  const content = (panel: string): ReactNode => {
    if (panel === MAP) return <TheMap />
    if (panel === HUD) return <div className="fly-hud"><Hud {...swaps} /></div>
    if (panel === TABS) return <Group side="hud" groups={groups} label="Vehicle" />
    if (panel === UNDER) return <Group side="map" groups={groups} label="Under the map" foot={atFoot(now)} />
    const tile = now.tiles[panel]
    if (tile) return <Tiles one tiles={[tile]} save={([t]) => keepLayout(t ? { ...layout, tiles: { ...layout.tiles, [panel]: t } } : remove(layout, panel))} />
    const id = tabIn(panel)
    // a plugin's, and the plugin is off or not there yet
    if (!id || !byId.get(id)) return <EmptyState icon="plug" title="Nothing to show">This panel is of a plugin that is not turned on.</EmptyState>
    return <Pages ids={[id]} open={id} />
  }
  // the panel the dashboard is seen in, which has the button for its columns and rows
  const dash = has(layout, DASHBOARD) ? DASHBOARD : has(layout, TABS) && groups.open.hud === tabIn(DASHBOARD) ? TABS : has(layout, UNDER) && groups.open.map === tabIn(DASHBOARD) ? UNDER : undefined
  // always in the same order in the page, whichever is over which: an element that is moved in it would start over
  const panels = [...boxes].sort(([a], [b]) => (a < b ? -1 : 1)), order = now.floats.map((f) => f.panel)
  // the video and the map are made larger where they float, also while nothing is edited; the video is moved as well, where a drag on the map moves what it shows
  const sized = editing ? [] : [HUD, MAP].flatMap((panel) => { const box = order.includes(panel) && boxes.get(panel); return box ? [{ panel, box }] : [] })
  const video = sized.some((s) => s.panel === HUD)
  return (
    <div className={cx('fly-stage', editing && 'editing')}>
      <div ref={el} className={cx('fly-canvas', moving && 'moving')} style={editing ? { transform: `translateY(${ROUND}px) scale(${small})`, '--s': small } as CSSProperties : undefined}>
        {panels.map(([panel, box]) => {
          const over = order.indexOf(panel), will = drawn.get(panel)!, was = move?.from.get(panel), own = panel === MAP || panel === HUD
          return (
            <div key={panel} data-panel={panel} inert={editing} style={{ ...placed(box), ...(over >= 0 && { zIndex: 10 + over }), ...(was && panel === MAP && holdOf(was, will)), ...(was && panel === HUD && stretchOf(was, will)), ...(move && !moving && !was && { visibility: 'hidden' }) }}
              // not one in a menu or a window of it, which are its own in React and not in the page
              {...(video && panel === HUD && { onPointerDown: (e: PointerEvent) => { if (e.currentTarget.contains(e.target as Node)) arrange.carry(e, HUD) } })}
              className={cx('fly-panel', !isTile(panel) && 'pn', over >= 0 && 'floating', isTile(panel) && 'value', panel === DASHBOARD && 'tiles', was && 'held', arrange.lifted.includes(panel) && 'lifted')}>
              <PartBoundary name={panelName(now, panel)}>{own ? content(panel) : <div className="fly-in" style={was && insideOf(panel, was, will, atFoot(now))}>{content(panel)}</div>}</PartBoundary>
            </div>
          )
        })}
        {sized.map(({ panel, box }) => (
          <div key={panel} className="fly-edges" data-of={panel} style={{ ...placed(box), zIndex: 10 + order.indexOf(panel) }} aria-hidden>
            {edgesOf.map(([at, edges]) => <i key={at} className={`fe-edge at-${at}`} onPointerDown={(e) => arrange.resize(e, panel, edges)} />)}
          </div>
        ))}
        {solved.bars.filter((b) => !b.fixed).map((b) => (
          <BarBetween key={b.path} bar={b} label={barName(b)} onMove={(size) => setLive(setShare(layout, b.path, size / b.room))}
            onDone={(size) => { setLive(undefined); if (size !== undefined) keepLayout(setShare(layout, b.path, size / b.room)) }} onReset={() => keepLayout(setShare(layout, b.path, undefined))} />
        ))}
        {room && panels.length === 0 && !editing && <EmptyState icon="layout" title="Nothing on this screen"><Button onClick={() => edit(true)}>Edit layout</Button></EmptyState>}
        {editing && room && <EditLayer layout={now} kept={layout} solved={edited} room={room} arrange={arrange} viewOf={viewOf} setLive={setLive} dash={dash} />}
      </div>
      {editing && room && <Tray layout={layout} room={room} groups={groups} arrange={arrange} />}
    </div>
  )
}

/** The map's picture while its panel moves: large enough for both ends of the way, and how much of its size it has at each to fill the panel. */
function holdOf(was: Box, will: Box): CSSProperties {
  const w = Math.max(was.w, will.w), h = Math.max(was.h, will.h)
  return { '--hold-w': `${w}px`, '--hold-h': `${h}px`, '--hold-from': Math.max(was.w / w, was.h / h), '--hold-to': Math.max(will.w / w, will.h / h) } as CSSProperties
}
/** The HUD's picture while its panel moves: it has its new size and shape at once, and is stretched from those it had, as the panel's frame goes. */
function stretchOf(was: Box, will: Box): CSSProperties {
  return { '--hold-w': `${will.w}px`, '--hold-h': `${will.h}px`, '--hold-from': `${was.w / will.w} ${was.h / will.h}`, '--hold-to': 1 } as CSSProperties
}
/** What is in any other panel has its new size at once; the tabs under the map keep the page they close over until they are closed. */
function insideOf(panel: string, was: Box, will: Box, foot: boolean): CSSProperties {
  return panel === UNDER ? { width: will.w, height: Math.max(was.h, will.h), ...(foot && { top: 'auto' }) } : { width: will.w, height: will.h }
}

/** The names the bars had before there were layouts, where they are the same ones. */
function barName({ dir, a, b }: Bar): string {
  const [first, second] = [docked(a), docked(b)], only = (list: string[], panel: string) => list.length === 1 && list[0] === panel
  if (dir === 'across') return second.includes(MAP) || !first.includes(MAP) ? 'Size of the left side' : 'Size of the right side'
  if (only(first, HUD) || only(second, HUD)) return 'Size of the HUD'
  if (only(first, UNDER) || only(second, UNDER)) return 'Size of the pane under the map'
  return 'Size of the upper part'
}
/** The bar between two docked parts. A double click puts it back. */
function BarBetween({ bar: { dir, box, size, least, most }, label, onMove, onDone, onReset }: { bar: Bar; label: string; onMove(size: number): void; onDone(size?: number): void; onReset(): void }) {
  const drag = useRef<{ from: number; size: number; to?: number }>(undefined), [held, setHeld] = useState(false), down = dir === 'down'
  const at = (e: PointerEvent) => (down ? e.clientY : e.clientX)
  const end = () => {
    const d = drag.current
    if (!d) return
    drag.current = undefined
    setHeld(false)
    onDone(d.to)
  }
  const keys = (e: KeyboardEvent) => {
    const by = { [down ? 'ArrowDown' : 'ArrowRight']: 1, [down ? 'ArrowUp' : 'ArrowLeft']: -1 }[e.key]
    if (by === undefined) return
    e.preventDefault()
    onDone(clamp(size + by * (e.shiftKey ? 50 : 10), least, most))
  }
  return (
    <div className={cx('fly-bar', down && 'down', held && 'drag')} style={placed(box)} role="separator" tabIndex={0} aria-label={label} aria-orientation={down ? 'horizontal' : 'vertical'} aria-valuenow={size} aria-valuemin={least} aria-valuemax={most}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.currentTarget.setPointerCapture(e.pointerId)
        // as large as it is drawn: smaller while the layout is edited
        drag.current = { from: at(e), size }
        setHeld(true)
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d) return
        const box = e.currentTarget, drawn = box.getBoundingClientRect()[down ? 'width' : 'height'] / (down ? box.offsetWidth : box.offsetHeight) || 1
        d.to = clamp(d.size + (at(e) - d.from) / drawn, least, most)
        onMove(d.to)
      }}
      onPointerUp={end} onLostPointerCapture={end} onDoubleClick={onReset} onKeyDown={keys} />
  )
}

/** A strip of tabs and the open one's page. Those under the map open upward from their strip at the foot of it, or down from it. */
function Group({ side, groups, label, foot = false }: { side: 'hud' | 'map'; groups: Groups; label: string; foot?: boolean }) {
  const open = groups.open[side], mine = groups.tabs[side], [last, setLast] = useState(open)
  // what the pane shows on its way out, and nothing once it is closed
  const there = useLinger(open !== undefined, MOVES)
  if (open !== undefined && open !== last) setLast(open)
  return (
    <div className={cx('fly-group', foot && 'foot')}>
      <Strip side={side} mine={mine} others={groups.one ? undefined : groups.tabs[side === 'hud' ? 'map' : 'hud']} removed={groups.removed} value={open} label={label}
        onKeep={(m, o) => groups.keep(side, m, o)} onChange={(id) => groups.press(side, id)} onOpen={groups.setOpen} />
      <div className="fly-pages" inert={open === undefined}><Pages ids={mine} open={open ?? (there ? last : undefined)} /></div>
    </div>
  )
}

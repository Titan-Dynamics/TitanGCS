import './dashboard.css'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { colorFor, insertTile, moveTile, removeTile, replaceTile, tileOf, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { plannerUnits } from '@tgcs/core/dashboard/units.ts'
import { cx, Icon, Menu, type Anchor, type MenuEntry } from '../../components/index.ts'
import { useMobile } from '../../stores/form.ts'
import { useUnits } from '../../stores/index.ts'
import { arrange, BESIDE, roomFor, measure, nearest, widthOf } from './arrange.ts'
import { EditTile } from './EditTile.tsx'
import { GridPicker } from './GridPicker.tsx'
import type { Grid } from '../layout/model.ts'
import { useLook } from '../../theme/theme.ts'
import { useAmount } from '../../theme/tokens.ts'
import { useTheme } from './look.ts'
import { useCustomNames, useFont, useLive } from './live.ts'
import { isMenuKey, openMenu } from './menu-key.ts'
import { Tile } from './Tile.tsx'
import { ValueList } from './ValueList.tsx'

/** how far a tile is taken before it is dragged */
const DRAG = 5
/** one alone fills its panel */
const ONE = { columns: 1, rows: 1 }

/** Its place in the page is its value's, so that a tile that is moved stays the same one. */
function keysOf(tiles: readonly DashboardTile[]): string[] {
  const seen = new Map<string, number>()
  return tiles.map(({ value }) => {
    const n = seen.get(value) ?? 0
    seen.set(value, n + 1)
    return `${value}#${n}`
  })
}

/** TP Controls/Dashboard.cs: the dashboard's tiles, or `one` alone on the FLY screen, which is changed as they are. Tiles that fill the room, each as near twice as wide as high as their count allows, or in the theme's columns; or in the columns and rows that were picked, and then as many as those have places for. */
export function Tiles({ tiles: saved, save, grid: picked, one = false, onGrid, onReset }: {
  tiles: readonly DashboardTile[]; save(tiles: readonly DashboardTile[]): void; grid?: Grid | undefined; one?: boolean; onGrid?: ((grid: Grid | undefined) => void) | undefined; onReset?(): void
}) {
  const touch = useMobile(), grid = one ? ONE : picked
  const customNames = useCustomNames()
  const units = useUnits(), planner = useMemo(() => plannerUnits(units), [units]), theme = useTheme(), live = useLive()

  // the tile as it is being edited, in place of the kept one
  const [editing, setEditing] = useState<{ at: number; tile: DashboardTile }>()
  const edited = editing && saved[editing.at] ? editing : undefined
  const tiles = useMemo(() => (edited ? replaceTile(saved, edited.at, edited.tile) : saved), [saved, edited])
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; tile: number }>()
  const [adding, setAdding] = useState<{ at: number; anchor: Anchor }>(), [gridding, setGridding] = useState<Anchor>()
  const places = grid ? grid.columns * grid.rows : Infinity
  // a new one is seen: where every place is taken it is in the last one at most
  const addAt = (at: number) => Math.min(at, places - 1)

  const box = useRef<HTMLDivElement>(null)
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const read = () => setSize({ width: el.clientWidth, height: el.clientHeight })
    read()
    const size = new ResizeObserver(read)
    size.observe(el)
    return () => size.disconnect()
  }, [])
  const font = useFont(), layout = useLook((s) => s.tile)
  const pad = useAmount('dashboard.padding'), gap = useAmount('dashboard.gap'), largest = useAmount('dashboard.numberMax'), { columns } = layout, room = useMemo(() => ({ pad: one ? 0 : pad, gap: one ? 0 : gap, columns, grid }), [one, pad, gap, columns, grid])
  const its = useMemo(() => (touch ? roomFor(tiles.length, width, height, room) : { height, room }), [touch, tiles.length, width, height, room]), over = its.height > height
  const cells = useMemo(() => arrange(tiles.length, width, its.height, its.room), [tiles.length, width, its])
  const sizes = useMemo(() => (void font, measure(cells, widthOf, { most: largest, low: touch, ...(layout.trend === 'beside' && { trend: BESIDE.width }) })), [cells, font, theme, largest, layout.trend, touch])

  // the tile dragged, and the place it would go to: those between move up
  const [drag, setDrag] = useState<{ from: number; to: number }>()
  const [settling, setSettling] = useState(false)
  const order = useMemo(() => { const all = tiles.map((_, i) => i); return drag ? moveTile(all, drag.from, drag.to) : all }, [tiles, drag])
  const lifted = useRef({ x: 0, y: 0 })
  const lift = () => { const el = box.current?.querySelector<HTMLElement>('.lifted'); if (el) el.style.translate = `${lifted.current.x}px ${lifted.current.y}px` }
  useLayoutEffect(lift)
  useEffect(() => {
    if (!settling) return
    const t = setTimeout(() => setSettling(false), 250)
    return () => clearTimeout(t)
  }, [settling])
  const tileAt = (e: { target: EventTarget }) => { const el = (e.target as Element).closest<HTMLElement>('[data-at]'); return el && box.current?.contains(el) ? Number(el.dataset['at']) : -1 }
  const press = (e: PointerEvent) => {
    const from = tileAt(e), el = box.current
    if (e.button !== 0 || from < 0 || !el || one) return
    const { left, top: edge } = el.getBoundingClientRect(), top = edge - el.scrollTop, cell = cells[from]!, start = { x: e.clientX, y: e.clientY }, grab = { x: e.clientX - left - cell.left, y: e.clientY - top - cell.top }
    let to = -1
    const move = (m: globalThis.PointerEvent) => {
      if (to < 0 && Math.abs(m.clientX - start.x) <= DRAG && Math.abs(m.clientY - start.y) <= DRAG) return
      // up or down is scrolling
      if (to < 0 && over && e.pointerType === 'touch' && Math.abs(m.clientY - start.y) > Math.abs(m.clientX - start.x)) return end(false)
      lifted.current = { x: m.clientX - left - grab.x, y: m.clientY - top - grab.y }
      const place = nearest(cells.slice(0, tiles.length), m.clientX - left, m.clientY - top)
      if (place === to) return lift()
      to = place
      setDrag({ from, to })
    }
    const end = (drop: boolean) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', cancel)
      if (to < 0) return
      setDrag(undefined)
      setSettling(true)
      if (drop && to !== from) save(moveTile(saved, from, to))
    }
    const up = () => end(true), cancel = () => end(false)
    const key = (k: globalThis.KeyboardEvent) => {
      if (k.key !== 'Escape' || to < 0) return
      k.preventDefault()
      k.stopPropagation()
      end(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', cancel)
    window.addEventListener('keydown', key, true)
    window.addEventListener('blur', cancel)
  }

  const pickUnit = useRef<(at: number, unit: string) => void>(() => undefined)
  useEffect(() => { pickUnit.current = (at, unit) => { const tile = saved[at]; if (tile) save(replaceTile(saved, at, { ...tile, unit })) } })
  // the same one each time: a tile renders for its own value alone
  const setUnit = useCallback((at: number, unit: string) => { pickUnit.current(at, unit) }, [])
  const edit = (at: number) => { const tile = tiles[at]; if (tile) setEditing({ at, tile }) }
  const cellOn = (at: number): Anchor => box.current?.querySelector(`[data-at="${at}"]`) ?? box.current!
  const keys = (e: KeyboardEvent) => {
    const at = (e.target as HTMLElement).matches('.tile') ? tileAt(e) : -1
    if (at < 0) return
    const by = e.altKey ? { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[e.key] : undefined
    if (isMenuKey(e)) openMenu(e.target as HTMLElement)
    else if (e.key === 'Enter') edit(at)
    else if (by !== undefined) { if (tiles[at + by] && at + by < places) save(moveTile(saved, at, at + by)) } else return
    e.preventDefault()
  }
  // Add, Edit, Remove, Reset and its columns and rows, and no more: its tab's own menu has the dashboard in a window of its own (Pop Out)
  const entries = (at: number, point: Anchor): MenuEntry[] => [
    ...(one ? [] : [{ label: 'Add', onSelect: () => setAdding(at >= 0 ? { at: addAt(at + 1), anchor: cellOn(at) } : { at: addAt(tiles.length), anchor: point }) }]),
    ...(at >= 0 ? [{ label: 'Edit', onSelect: () => edit(at) }, { label: 'Remove', onSelect: () => save(removeTile(saved, at)) }] : []),
    ...(onReset ? [{ label: 'Reset', onSelect: onReset }] : []),
    ...(!onGrid ? [] : [{ label: 'Columns and Rows', onSelect: () => setGridding(point) }]),
  ]
  const names = keysOf(tiles), place = drag && cells[order.indexOf(drag.from)]
  return (
    <div
      {...(!one && { 'data-part': 'dashboard' })} className={cx('dash', (drag || settling) && 'sorting', over && 'over')} ref={box} onPointerDown={press} onKeyDown={keys}
      onContextMenu={(e: MouseEvent) => {
        e.preventDefault()
        const tile = tileAt(e), point = { x: e.clientX, y: e.clientY }
        if (entries(tile, point).length > 0) setMenu({ at: point, tile })
      }}
      onDoubleClick={(e) => {
        // the events of a window opened from it come up through here as well
        if (!box.current?.contains(e.target as Node) || (e.target as Element).closest('button:is(.unit,.empty)')) return
        const at = tileAt(e)
        if (at >= 0) edit(at)
        else if (tiles.length > 0) setAdding({ at: addAt(tiles.length), anchor: { x: e.clientX, y: e.clientY } })
      }}
    >
      {width > 0 && tiles.slice(0, cells.length).map((tile, at) => {
        const c = cells[order.indexOf(at)]!
        return <Tile key={names[at]} at={at} tile={tile} left={c.left} top={c.top} width={c.right - c.left} height={c.bottom - c.top} {...{ sizes, theme, layout, planner, customNames, live }} lifted={drag?.from === at} onUnit={setUnit} />
      })}
      {place && <i className="space" style={{ translate: `${place.left}px ${place.top}px`, width: place.right - place.left, height: place.bottom - place.top }} />}
      {grid && width > 0 && cells.slice(tiles.length).map((c) => (
        <button key={`${c.left},${c.top}`} type="button" className="empty" aria-label="Add Tile" data-tip="Add Tile" style={{ left: c.left, top: c.top, width: c.right - c.left, height: c.bottom - c.top }} onClick={(e) => setAdding({ at: tiles.length, anchor: e.currentTarget })}><Icon name="plus" size={16} /></button>
      ))}
      {tiles.length === 0 && !grid && <button type="button" className="add" onClick={(e) => setAdding({ at: 0, anchor: e.currentTarget })}>+ Add Tile</button>}
      {menu && <Menu entries={entries(menu.tile, menu.at)} anchor={menu.at} label="Dashboard" onClose={() => setMenu(undefined)} />}
      {gridding && onGrid && <GridPicker anchor={gridding} grid={grid} count={tiles.length} onPick={onGrid} onClose={() => setGridding(undefined)} />}
      {adding && (
        <ValueList
          anchor={adding.anchor} customNames={customNames} planner={planner} onClose={() => setAdding(undefined)}
          onPick={(value) => {
            setAdding(undefined)
            save(insertTile(saved, adding.at, tileOf(value, { color: colorFor(value, saved) })))
          }}
        />
      )}
      {edited && (
        <EditTile
          tile={edited.tile} onChange={(tile) => setEditing({ at: edited.at, tile })} onCancel={() => setEditing(undefined)}
          onRemove={() => {
            setEditing(undefined)
            save(removeTile(saved, edited.at))
          }}
          onDone={(tile) => {
            save(replaceTile(saved, edited.at, tile))
            setEditing(undefined)
          }}
        />
      )}
    </div>
  )
}

/** Where the plugins' additions show: tabs, pages, menus, the map and the HUD. */
import './plugins.css'
import { useEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type ReactNode } from 'react'
import type { Control, HudPart, HudPlace, MapMenuItem, MapName, MapObject, MenuItem, Tone } from '@tgcs/plugins'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { Button, Card, Checkbox, EmptyState, Field, Labeled, ProgressBar, Select, type MenuEntry } from '../components/index.ts'
import type { HudOptions } from '../hud/data.ts'
import { MapObjects } from '../map/objects.tsx'
import { SHOW_COT } from '../map/tak.tsx'
import { useShortcut } from '../shell/shortcuts.ts'
import { showWindow } from '../windows/WindowHost.tsx'
import { PageView } from './PageView.tsx'
import { added, askToPaint, paintPlugins, press, useAdded, type Contribution, type Held } from './store.ts'
import { faded, token } from '../theme/tokens.ts'
import { can } from '../stores/browser.ts'
import { useSetting, writeSetting } from '../stores/settings.ts'
import { readList, writeList } from '../fly/hud/items.ts'

// ---- menus and the Actions tab

type HeldMenu = Held<MenuItem> | Held<MapMenuItem>
export const pluginMenu = (kind: 'mapMenu' | 'hudMenu', ...args: unknown[]): MenuEntry[] => {
  const list = added(kind)
  const entry = (c: Contribution, m: HeldMenu): MenuEntry => ({
    label: m.label, ...(m.checked !== undefined && { checked: m.checked }), ...(m.items ? { items: m.items.map((i) => entry(c, i)) } : { onSelect: () => press(c, m.onSelect, ...args) }),
  })
  return list.length ? ['divider', ...list.map((c) => entry(c, c.value as HeldMenu))] : []
}

/** Ctrl+P: the plugins, in SETTINGS. */
export function PluginShortcuts(): ReactNode {
  useShortcut('Ctrl+P', 'Open the plugin manager', () => { if (can.folders) showWindow('plugins') })
  return null
}

// ---- tabs and pages

const look = { good: 'gn', caution: 'yl', bad: 'rd' }
function Controls({ c, list }: { c: Contribution; list: Held<Control>[] }): ReactNode {
  return list.map((x, i) => <One1 key={i} c={c} x={x} />)
}
/** Text as it is typed; the plugin hears of it as it changes, and its answer does not move the caret. */
function TextControl({ c, x }: { c: Contribution; x: Extract<Held<Control>, { type: 'field' }> }) {
  const [text, setText] = useState(x.value)
  const last = useRef(x.value)
  useEffect(() => {
    if (x.value !== last.current) setText(x.value)
    last.current = x.value
  }, [x.value])
  return <Labeled label={x.label}><Field value={text} onChange={(v) => {
    setText(v)
    last.current = v
    press(c, x.onChange, v)
  }} /></Labeled>
}
function One1({ c, x }: { c: Contribution; x: Held<Control> }): ReactNode {
  switch (x.type) {
    case 'text': return <p className={`msg-text ${x.tone ? look[x.tone] : ''}`}>{x.text}</p>
    case 'value': return <div className="fx g8 pl-value"><span className="t2 s12">{x.label}</span><span className={`n s15 ${x.tone ? look[x.tone] : ''}`}>{x.value}</span></div>
    case 'gauge': return (
      <div className="col g4"><div className="fx g8 pl-value"><span className="t2 s12">{x.label}</span><span className="n s18">{x.value.toFixed(1)}{x.unit && <span className="t2 s12"> {x.unit}</span>}</span></div>
        <ProgressBar reading label={x.label} value={Math.max(0, Math.min(100, ((x.value - x.min) / (x.max - x.min)) * 100))} /></div>
    )
    case 'button': return <Button size="small" variant={x.look ?? 'default'} disabled={x.disabled} onClick={() => press(c, x.onPress)}>{x.label}</Button>
    case 'check': return <Checkbox checked={x.value} {...(x.disabled !== undefined && { disabled: x.disabled })} onChange={(v) => press(c, x.onChange, v)}>{x.label}</Checkbox>
    case 'field': return <TextControl c={c} x={x} />
    case 'select': return <Labeled label={x.label}><Select value={x.value} options={x.options} onChange={(v) => press(c, x.onChange, v)} /></Labeled>
    case 'table': return <table className="pl-table"><thead><tr>{x.columns.map((h, i) => <th key={i}>{h}</th>)}</tr></thead><tbody>{x.rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td key={j}>{v}</td>)}</tr>)}</tbody></table>
    case 'row': return <div className="fx g8 wrap"><Controls c={c} list={x.items} /></div>
    case 'card': return <Card title={x.title}><Controls c={c} list={x.items} /></Card>
  }
}
export function PanelView({ plugin, id }: { plugin: string; id: string }) {
  const c = useAdded('panel').find((p) => p.plugin === plugin && p.key === id)
  // its own page, where it gave one: `id` is the kind of what it is in, and that one's key
  const kind = id.slice(0, id.indexOf(':')) as 'tab' | 'screen' | 'mapBar', owner = useAdded(kind).find((o) => o.plugin === plugin && `${kind}:${o.key}` === id)
  const html = useAdded('html').find((h) => h.plugin === plugin && h.key === id)
  if (html && owner) return <PageView key={`${plugin}:${id}`} c={owner} page={html.value as { html: string; css: string }} />
  return <div className="pl-panel col g8">{c ? <Controls c={c} list={c.value as Held<Control>[]} /> : <EmptyState icon="clock" title="Nothing to show yet" />}</div>
}
// a component of its own for each, the same one every time, or React would begin it anew
const views = new Map<string, ComponentType>()
const viewOf = (c: Contribution): ComponentType => {
  const id = `${c.plugin}:${c.kind}:${c.key}`
  let v = views.get(id)
  if (!v) views.set(id, (v = function PluginPanel() { return <PanelView plugin={c.plugin} id={`${c.kind}:${c.key}`} /> }))
  return v
}
/** Kept in FlightData_HudTabs, whose lists TP divides with ";" */
export const tabId = (c: Contribution): string => `plugin_${c.plugin}_${c.key}`.replace(/[;,]/g, '_')
export function pluginTab(id: string): { id: string; label: string; View: ComponentType } | undefined {
  const c = added('tab').find((t) => tabId(t) === id)
  return c && { id, label: (c.value as { title: string }).title, View: viewOf(c) }
}
// ---- the FLY map's bar

interface HeldBar { title: string; width?: unknown; openWidth?: unknown; openHeight?: unknown }
const within = (v: unknown, low: number, high: number, otherwise: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : otherwise)
/**
 * The plugins' bars (ui.addMapBar), after the map's settings: each a page in a strip as high as the map's buttons, which opens
 * down over the map while the pointer is over it, something in it has the focus, or its plugin holds it open (plugins.css).
 */
export function PluginMapBars(): ReactNode {
  const bars = useAdded('mapBar'), holds = useAdded('hold'), pages = useAdded('html')
  return bars.map((c) => {
    const id = `mapBar:${c.key}`, page = pages.find((h) => h.plugin === c.plugin && h.key === id)
    if (!page) return null
    const v = c.value as HeldBar
    const size = { '--bar-w': `${within(v.width, 80, 480, 240)}px`, '--bar-ow': `${within(v.openWidth, 160, 720, 380)}px`, '--bar-oh': `${within(v.openHeight, 60, 900, 440)}px` } as CSSProperties
    const held = holds.some((h) => h.plugin === c.plugin && h.key === id)
    return <MapBar key={`${c.plugin}:${c.key}`} c={c} held={held} size={size} page={page.value as { html: string; css: string }} />
  })
}
/** The room the map leaves the right of a bar, less its zoom's rail, which the open bar stays clear of */
const RAIL = 60
function MapBar({ c, held, size, page }: { c: Contribution; held: boolean; size: CSSProperties; page: { html: string; css: string } }) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<number>()
  // measured as it opens (pointed at, the focus in it, held) and as the window changes
  const measure = () => {
    const el = box.current, map = el?.closest('.map')
    if (el && map) setRoom(Math.max(160, Math.floor(map.getBoundingClientRect().right - RAIL - el.getBoundingClientRect().left)))
  }
  useEffect(() => {
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [held])
  return (
    <div ref={box} className={held ? 'pl-mapbar held' : 'pl-mapbar'} style={{ ...size, ...(room !== undefined && { '--bar-room': `${room}px` }) } as CSSProperties}
      onPointerEnter={measure} onFocus={measure}>
      <div className="pl-mapbar-in"><PageView c={c} page={page} /></div>
    </div>
  )
}

// ---- the map

const isOn = (on: readonly MapName[] | undefined, map: MapName): boolean => !on || on.includes(map)
interface HeldObjects { objects: MapObject[]; on?: MapName[]; onSelect?: Callback }
/** What the plugins put on a map: inside its MapView. */
export function PluginLayers({ map = 'fly' }: { map?: MapName }) {
  // one layer with what TAK sends: the map's settings turn both off (Overlays, Cursor on Target)
  const [show] = useSetting(SHOW_COT, true)
  const all = useAdded('objects')
  return show && all.map((c) => {
    const { objects, on, onSelect } = c.value as HeldObjects
    return isOn(on, map) && <MapObjects key={`${c.plugin}:${c.key}`} id={`plugin-${map}-${c.plugin}-${c.key}`} objects={objects} onSelect={onSelect && ((id) => press(c, onSelect, id))} />
  })
}

// ---- the HUD

/** The HUD's options with what the plugins hide and replace, and their drawing over it. */
export function usePluginHud(options: HudOptions) {
  const hide = useAdded('hide')
  const icons = useAdded('icon')
  const paints = useAdded('paint').length > 0
  const items = useAdded('hudItem'), [hiddenItems] = useSetting(HIDDEN_ITEMS, '')
  const shown = useMemo(() => {
    const hidden = new Set(readList(hiddenItems))
    return items.filter((c) => !hidden.has(itemName(c)))
  }, [items, hiddenItems])
  const itemsMenu = useMemo<MenuEntry[]>(() => (items.length ? [{
    label: 'Plugin Items', items: items.map((c) => ({
      label: (c.value as HeldItem).label, checked: shown.includes(c),
      // the list as it is now: two can be flipped in one opening
      onSelect: () => writeSetting(HIDDEN_ITEMS, writeList(shown.includes(c) ? [...readList(hiddenItems), itemName(c)] : readList(hiddenItems).filter((n) => n !== itemName(c)))),
    })),
  }] : []), [items, shown, hiddenItems])
  const size = useRef({ width: 0, height: 0 })
  const [pictures, setPictures] = useState(0)
  useEffect(() => {
    if (!paints) return
    const t = setInterval(() => {
      if (size.current.width) askToPaint(size.current.width, size.current.height)
      setPictures((n) => n + 1)
    }, 100)
    return () => clearInterval(t)
  }, [paints])
  // another function for each picture: the HUD draws again when it changes
  const onPaint = useMemo(() => paints || shown.length ? (ctx: CanvasRenderingContext2D, width: number, height: number) => {
    size.current = { width, height }
    if (paints) paintPlugins(ctx, width, height)
    drawItems(ctx, width, height, shown.map((c) => c.value as HeldItem))
    void pictures
  } : undefined, [paints, pictures, shown])
  const merged = useMemo<HudOptions>(() => (!hide.length && !icons.length ? options : {
    ...options,
    hide: new Set([...options.hide, ...hide.flatMap((c) => c.value as HudPart[])]),
    icons: Object.fromEntries(icons.map((c) => [c.key, c.value])),
  }), [options, hide, icons])
  return {
    options: merged, onPaint, itemsMenu,
    /** whether a plugin took the press */
    onZone: (zone: string): boolean => {
      const c = icons.find((i) => i.key === zone)
      if (!c) return false
      press(c, (c.value as { onPress?: Callback }).onPress)
      return true
    },
  }
}

/** The plugins' items that are ticked off in the HUD's menu, as HudItems keeps the HUD's own. */
const HIDDEN_ITEMS = 'HUD_PluginItemsHidden'
const itemName = (c: Contribution): string => `${c.plugin}:${c.key}`
interface HeldItem { label: string; place: HudPlace; text: string; tone?: Tone }
/** `text` as it fits in `room` pixels in the context's font, cut at the end with an ellipsis where it does not */
export function fitted(ctx: Pick<CanvasRenderingContext2D, 'measureText'>, text: string, room: number): string {
  if (ctx.measureText(text).width <= room) return text
  let n = text.length
  while (n > 1 && ctx.measureText(`${text.slice(0, n).trimEnd()}…`).width > room) n--
  return `${text.slice(0, n).trimEnd()}…`
}
const tones = { good: 'status.good', caution: 'status.caution', bad: 'status.warning' } as const
/**
 * Each as a line "label text" at its edge, clear of the tapes at the sides and, at the top, under the heading tape and its
 * bugs; those of one place under each other. A line is at most 30% of the HUD's width, cut short with an ellipsis, so
 * that a long one does not run over what is in the middle.
 */
export function drawItems(ctx: CanvasRenderingContext2D, width: number, height: number, items: readonly HeldItem[]): void {
  if (!items.length) return
  const px = Math.max(11, Math.min(16, height * 0.04)), line = px * 1.35
  ctx.save()
  ctx.font = `${px}px ${token('font.mono')}`
  ctx.textBaseline = 'middle'
  ctx.lineWidth = 3
  ctx.lineJoin = 'round'
  ctx.strokeStyle = faded(token('surface.window'), 0.55)
  const places = new Map<HudPlace, HeldItem[]>()
  for (const i of items) places.set(i.place, [...(places.get(i.place) ?? []), i])
  for (const [place, list] of places) {
    const right = place.endsWith('right'), x = width * (right ? 0.82 : 0.18)
    const top = place.startsWith('top') ? height * 0.24 : place.startsWith('bottom') ? height * 0.86 - line * (list.length - 1) : height / 2 - (line * (list.length - 1)) / 2
    ctx.textAlign = right ? 'right' : 'left'
    list.forEach((i, n) => {
      const text = fitted(ctx, `${i.label} ${i.text}`, width * 0.3)
      ctx.fillStyle = token(i.tone ? tones[i.tone] : 'hud.text')
      ctx.strokeText(text, x, top + n * line)
      ctx.fillText(text, x, top + n * line)
    })
  }
  ctx.restore()
}

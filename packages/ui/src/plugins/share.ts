/** What the plugins draw for TAK too (`share`), and the POIs that are shared as CoT, given to the link host, which sends them with the Cursor on Target output. */
import { typeOf, type CotObject } from '@tgcs/core/outputs/cot-objects.ts'
import { mergePois, type Poi } from '@tgcs/core/poi/poi.ts'
import { parseColor } from '@tgcs/core/theme/color.ts'
import type { MapObject } from '@tgcs/plugins'
import type { Contribution } from '@tgcs/plugins/host.ts'
import { placeOf } from '../map/objects.tsx'
import { link } from '../stores/clients.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'
import { useTokens } from '../theme/tokens.ts'

type Color = { color: string; alpha: number } | undefined
/** "#rrggbb" and how much of it shows, of a color as CSS has it or of a token in braces; nothing for what is neither. */
export function plainColor(color: string | undefined, tokens: Readonly<Record<string, unknown>>): Color {
  const name = /^\{([\w.]+)\}$/.exec(color ?? '')?.[1]
  const c = parseColor(name === undefined ? color ?? '' : String(tokens[name] ?? ''))
  return c && { color: `#${c.rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`, alpha: c.alpha }
}
/** A plugin's object as TAK takes it: an id that is its own among all of TAK's, a type, and colors without the theme. */
export function sharedObject(plugin: string, group: string, o: MapObject, tokens: Readonly<Record<string, unknown>>): CotObject | undefined {
  const at = placeOf(o)
  if (!at || !Number.isFinite(at.lat) || !Number.isFinite(at.lng)) return undefined
  const stroke = plainColor(o.color, tokens), fill = plainColor(o.fill ?? o.color, tokens)
  const shape = { ...(o.line && o.line.length > 1 && { line: [...o.line] }), ...(o.polygon && o.polygon.length > 2 && { polygon: [...o.polygon] }), ...(o.radius !== undefined && o.radius > 0 && { radius: o.radius }) }
  const filled = shape.polygon !== undefined || shape.radius !== undefined
  return {
    uid: `tgcs.${plugin}.${group}.${o.id}`, type: o.type ?? typeOf(shape), lat: at.lat, lng: at.lng,
    ...(o.name && { name: o.name }), ...(o.remarks && { remarks: o.remarks }), ...(o.course !== undefined && { course: o.course }), ...(o.speed !== undefined && { speed: o.speed }), ...shape,
    ...(stroke && { color: stroke.color }), ...(filled && fill && { fill: fill.color, opacity: Math.round((o.opacity ?? 0.2) * fill.alpha * 100) / 100 }), ...(o.width !== undefined && { width: o.width }), stale: 0,
  }
}
/** A POI as TAK takes it: a spot of the map with its name. One that is moved or renamed is another to TAK, and the former is taken back. */
export const sharedPoi = (p: Poi): CotObject => ({ uid: `tgcs.poi.${p.lat.toFixed(7)},${p.lng.toFixed(7)}.${p.name}`, type: typeOf({}), lat: p.lat, lng: p.lng, name: p.name, ...(p.color && { color: p.color.toLowerCase() }), stale: 0 })
const POIS = 'poi.txt'
interface Held { objects: MapObject[]; share?: boolean }
/** The plugins whose objects stay in the app though they share them: the Cursor on Target window's switches. Ids, with `;` between. */
export const NOT_SHARED = 'CoT_pluginsOff'
const notShared = (): string[] => readSetting(NOT_SHARED, '').split(';').filter(Boolean)
export const sharesWithTak = (plugin: string): boolean => !notShared().includes(plugin)
export function setSharesWithTak(plugin: string, on: boolean): void {
  writeSetting(NOT_SHARED, [...notShared().filter((p) => p !== plugin), ...(on ? [] : [plugin])].join(';'))
}
let timer: ReturnType<typeof setTimeout> | undefined, had = false, latest: Contribution[] = [], attached = false
const send = (): void => {
  timer = undefined
  const tokens = useTokens.getState().all
  const off = notShared()
  const objects = mergePois([], readSetting(POIS, '')).pois.filter((p) => p.cot).map(sharedPoi).concat(latest.flatMap((c) => ((c.value as Held).share && !off.includes(c.plugin) ? (c.value as Held).objects.flatMap((o) => sharedObject(c.plugin, c.key, o, tokens) ?? []) : [])))
  if (!objects.length && !had) return
  had = objects.length > 0
  void link.call('cot.share', { objects }).catch(() => undefined)
}
/** The plugins' objects changed. Told to the link host once a second at most: one that moves is drawn many times in that. */
export function shareObjects(objects: Contribution[]): void {
  latest = objects
  if (!attached) {
    attached = true
    // a link host that started again knows nothing of them
    link.onAttach(() => { timer ??= setTimeout(send, 0) })
    const told = () => `${readSetting(NOT_SHARED, '')}\n${readSetting(POIS, '')}`
    let off = told()
    onSettings(() => {
      const now = told()
      if (now !== off) timer ??= setTimeout(send, 0)
      off = now
    })
  }
  timer ??= setTimeout(send, 1000)
}
/** The POIs that are shared are told too, with no plugin drawing anything. */
export const followShared = (): void => shareObjects(latest)

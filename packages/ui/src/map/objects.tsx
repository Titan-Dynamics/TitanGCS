/**
 * What is on a map in the terms of Cursor on Target (plugins/src/api.ts MapObject): a mark with its name, a line, an area or a
 * circle. The plugins' objects and those TAK sent are drawn by this, inside a MapView.
 */
import '../plugins/plugins.css'
import { useMemo } from 'react'
import type { LatLng, MapObject } from '@tgcs/plugins'
import { tokenVar } from '@tgcs/core/theme/index.ts'
import { slot, useTokens } from '../theme/tokens.ts'
import { GeoLayer, MapMarker } from './layers.tsx'

const TOKEN = /^\{([\w.]+)\}$/
const isToken = (name: string): boolean => Object.hasOwn(useTokens.getState().all, name)
/** A color for the page: the theme's token it names, or what was written; the accent for none, and for a token there is not. */
const cssColor = (color: string | undefined): string => {
  const name = TOKEN.exec(color ?? '')?.[1]
  return name === undefined ? color ?? 'var(--cy)' : isToken(name) ? `var(${tokenVar(name)})` : 'var(--cy)'
}
/** A color for the map's style, which draws nothing at all for a token there is not: that one is left out. */
const known = (color: string | undefined): string | undefined => (color !== undefined && color.startsWith('{') && !isToken(TOKEN.exec(color)?.[1] ?? '') ? undefined : color)

/**
 * The frame of a unit, as TAK draws it: MIL-STD-2525's, by whose it is (CoT's second part: f friend, h hostile, n neutral, u unknown,
 * and those that stand with them) and by where it is (the third: A air, G ground, S sea, U under the sea, P space).
 * Nothing for what is no unit ("a-…"): a spot has its dot.
 */
export type Side = 'friend' | 'hostile' | 'neutral' | 'unknown'
const SIDES: Record<string, Side> = { f: 'friend', a: 'friend', d: 'friend', m: 'friend', h: 'hostile', s: 'hostile', j: 'hostile', k: 'hostile', n: 'neutral', u: 'unknown', p: 'unknown', o: 'unknown', g: 'unknown', w: 'unknown' }
export function symbolOf(type: string | undefined): { side: Side; where: 'air' | 'ground' | 'sea' | 'under' } | undefined {
  const [atom, side, where] = (type ?? '').split('-')
  const whose = atom === 'a' ? SIDES[side?.toLowerCase() ?? ''] : undefined
  return whose && { side: whose, where: where === 'A' || where === 'P' ? 'air' : where === 'S' ? 'sea' : where === 'U' ? 'under' : 'ground' }
}
/** On a 24 by 24 grid. In the air a frame is open below, under the sea open above (the same, turned over). */
const FRAMES: Record<Side, { ground: string; air: string; sea?: string }> = {
  friend: { ground: 'M3 6H21V18H3Z', air: 'M4 20V12a8 8 0 0 1 16 0V20', sea: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18Z' },
  hostile: { ground: 'M12 2L22 12L12 22L2 12Z', air: 'M4 20V11L12 3L20 11V20' },
  neutral: { ground: 'M4 4H20V20H4Z', air: 'M4 20V4H20V20' },
  unknown: { ground: 'M8 8a4 4 0 0 1 8 0a4 4 0 0 1 0 8a4 4 0 0 1-8 0a4 4 0 0 1 0-8Z', air: 'M5 20V13a4 4 0 0 1 3-5a4 4 0 0 1 8 0a4 4 0 0 1 3 5V20' },
}
function Frame({ o, side, where }: { o: MapObject; side: Side; where: 'air' | 'ground' | 'sea' | 'under' }) {
  const f = FRAMES[side], d = where === 'ground' ? f.ground : where === 'sea' ? f.sea ?? f.ground : f.air
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      {/* where it is going */}
      {o.course !== undefined && <line x1="12" y1="12" x2="12" y2="-8" transform={`rotate(${o.course} 12 12)`} stroke="var(--tk-map-casing)" strokeWidth="1.5" />}
      <path d={d} transform={where === 'under' ? 'matrix(1 0 0 -1 0 24)' : undefined} fill={o.color === undefined ? `var(${tokenVar(`map.cot.${side}`)})` : cssColor(o.color)} stroke="var(--tk-map-casing)" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  )
}

const METERS = 111_320, STEPS = 64
/** The middle of a line's or an area's points. */
export const middle = (points: readonly LatLng[]): LatLng | undefined =>
  (points.length ? { lat: points.reduce((s, p) => s + p.lat, 0) / points.length, lng: points.reduce((s, p) => s + p.lng, 0) / points.length } : undefined)
/** Where an object is: its place, or the middle of what it draws. */
export const placeOf = (o: MapObject): LatLng | undefined => o.at ?? middle(o.polygon ?? o.line ?? [])
const drawn = (o: MapObject): boolean => (o.polygon?.length ?? 0) > 2 || (o.line?.length ?? 0) > 1 || (o.radius !== undefined && o.at !== undefined)
const ring = (points: readonly LatLng[]): [number, number][] => [...points, points[0]!].map((p) => [p.lng, p.lat])
const circle = (at: LatLng, radius: number): [number, number][] => Array.from({ length: STEPS + 1 }, (_, i) => {
  const a = i / STEPS * 2 * Math.PI
  return [at.lng + radius * Math.sin(a) / (METERS * Math.cos(at.lat * Math.PI / 180)), at.lat + radius * Math.cos(a) / METERS]
})
/** The lines and areas of the objects, as the map's style reads them: `color`, `fill`, `opacity` and `width` where they are given. */
export function shapesOf(objects: readonly MapObject[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = []
  for (const o of objects) {
    const color = known(o.color), fill = known(o.fill ?? o.color)
    const line = { ...(color !== undefined && { color }), ...(o.width !== undefined && { width: o.width }) }
    const area = { ...line, ...(fill !== undefined && { fill }), ...(o.opacity !== undefined && { opacity: o.opacity }) }
    if ((o.polygon?.length ?? 0) > 2) features.push({ type: 'Feature', properties: area, geometry: { type: 'Polygon', coordinates: [ring(o.polygon!)] } })
    if ((o.line?.length ?? 0) > 1) features.push({ type: 'Feature', properties: line, geometry: { type: 'LineString', coordinates: o.line!.map((p) => [p.lng, p.lat]) } })
    if (o.radius !== undefined && o.radius > 0 && o.at) features.push({ type: 'Feature', properties: area, geometry: { type: 'Polygon', coordinates: [circle(o.at, o.radius)] } })
  }
  return { type: 'FeatureCollection', features }
}
const prop = (name: string, otherwise: string | number) => ['coalesce', ['get', name], otherwise]
/** `id`: of this map alone. `onSelect`: one was pressed. */
export function MapObjects({ id, objects, onSelect }: { id: string; objects: readonly MapObject[]; onSelect?: ((id: string) => void) | undefined }) {
  const layers = useMemo(() => [
    { id: `${id}-fill`, type: 'fill' as const, filter: ['==', ['geometry-type'], 'Polygon'] as never, paint: { 'fill-color': prop('fill', slot('map.plugin')) as never, 'fill-opacity': prop('opacity', 0.2) as never } },
    { id: `${id}-line`, type: 'line' as const, paint: { 'line-color': prop('color', slot('map.plugin')) as never, 'line-width': prop('width', 2) as never } },
  ], [id])
  const shapes = useMemo(() => shapesOf(objects), [objects])
  return (
    <>
      <GeoLayer id={id} data={shapes} layers={layers} />
      {objects.flatMap((o) => {
        const at = placeOf(o), shape = drawn(o)
        // a drawing has its name at its place; what is only a place has a mark there too
        if (!at || (shape && !o.name)) return []
        const tip = [o.name, o.remarks].filter(Boolean).join('\n') || undefined
        const unit = shape ? undefined : symbolOf(o.type)
        return (
          <MapMarker key={`${id}:${o.id}`} at={at} z={3}>
            <button type="button" className="pl-marker" aria-label={o.name ?? o.id} data-tip={tip} style={{ pointerEvents: onSelect || tip ? 'auto' : 'none' }} onClick={() => onSelect?.(o.id)}>
              {unit ? <Frame o={o} {...unit} /> : !shape && <i style={{ background: cssColor(o.color) }} />}{o.name && <span>{o.name}</span>}
            </button>
          </MapMarker>
        )
      })}
    </>
  )
}

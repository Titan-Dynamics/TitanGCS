import { fromMgrs, fromUtm, toMgrs, toUtm } from '@tgcs/core/mission/geodesy.ts'
import type { LngLat } from './MapView.tsx'

/** TP Coords.CoordsSystems */
export const COORD_SYSTEMS = ['GEO', 'UTM', 'MGRS'] as const
export type CoordSystem = (typeof COORD_SYSTEMS)[number]
export const coordSystem = (text: string): CoordSystem => COORD_SYSTEMS.find((s) => s === text) ?? 'GEO'
export const nextSystem = (s: CoordSystem): CoordSystem => COORD_SYSTEMS[(COORD_SYSTEMS.indexOf(s) + 1) % COORD_SYSTEMS.length]!

/** TP Coords.Text: a position in a system; undefined where the system doesn't reach. */
export function coordText(p: LngLat, system: CoordSystem): string | undefined {
  if (system === 'GEO') return `${p.lat.toFixed(7)}  ${p.lng.toFixed(7)}`
  if (p.lat > 84 || p.lat < -80 || p.lng >= 180 || p.lng <= -180) return undefined
  const mgrs = toMgrs(p)
  if (system === 'MGRS' || !mgrs) return mgrs || undefined
  const [, zone = '', band = ''] = /^(\d+)([A-Z])/.exec(mgrs) ?? []
  const { x, y } = toUtm(p, Number(zone))
  return `${zone}${band} ${Number(x.toFixed(3))} ${Number(y.toFixed(3))}`
}
/** What Copy Location copies: TP's LocationText. */
export const copyText = (p: LngLat, system: CoordSystem): string =>
  (system === 'GEO' ? `${p.lat.toFixed(7)}, ${p.lng.toFixed(7)}` : coordText(p, system) ?? '')

/** What there is to type of a position, in all of the systems. A zone is with its band's letter, as coordText has it. */
export interface CoordParts {
  lat?: number | undefined
  lng?: number | undefined
  zone: string
  x?: number | undefined
  y?: number | undefined
  mgrs: string
}
/** Without a position they are empty, but for the zone of what is `near`. */
export function coordParts(p: LngLat | undefined, near: LngLat): CoordParts {
  const [zone = '', x, y] = coordText(p ?? near, 'UTM')?.split(' ') ?? []
  if (!p) return { zone, mgrs: '' }
  return { lat: p.lat, lng: p.lng, zone, ...(x && y && { x: Number(x), y: Number(y) }), mgrs: coordText(p, 'MGRS') ?? '' }
}
const ZONE = /^\s*(\d{1,2})\s*([C-HJ-NP-X])\s*$/i
export const isZone = (text: string): boolean => {
  const n = Number(ZONE.exec(text)?.[1])
  return n >= 1 && n <= 60
}
/** The position they are in a system; undefined where they are none. */
export function placeOf(c: CoordParts, system: CoordSystem): LngLat | undefined {
  const onGlobe = (p: LngLat) => (Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 ? p : undefined)
  const rounded = (p: LngLat) => onGlobe({ lat: Number(p.lat.toFixed(7)), lng: Number(p.lng.toFixed(7)) })
  if (system === 'GEO') return c.lat === undefined || c.lng === undefined ? undefined : onGlobe({ lat: c.lat, lng: c.lng })
  if (system === 'MGRS') {
    try {
      return rounded(fromMgrs(c.mgrs))
    } catch {
      return undefined
    }
  }
  const [, zone, letter = ''] = ZONE.exec(c.zone) ?? [], { x, y } = c
  if (!isZone(c.zone) || x === undefined || y === undefined) return undefined
  const band = letter.toUpperCase(), north = fromUtm({ x, y, zone: Number(zone) })
  // The bands from N on are north. Many write N and S for the halves of the world: an S whose northing is nowhere near the band S, 32° to 40°, is that
  const south = band < 'N' || (band === 'S' && !(north.lat > 31 && north.lat < 41))
  return rounded(south ? fromUtm({ x, y, zone: -Number(zone) }) : north)
}
// an angle in degrees, or with minutes and seconds
const ANGLE = String.raw`(\d+(?:\.\d+)?)\s*[°º]?\s*(?:(\d+(?:\.\d+)?)\s*['′’]?\s*(?:(\d+(?:\.\d+)?)\s*(?:["″”]|'')?\s*)?)?`
const HALF_FIRST = new RegExp(`^([NSEW])\\s*${ANGLE}[\\s,;]*([NSEW])\\s*${ANGLE}$`, 'i'), HALF_LAST = new RegExp(`^${ANGLE}([NSEW])[\\s,;]*${ANGLE}([NSEW])$`, 'i')
/** "34.17° N, 118.48° W", "34°10'27.9\"N 118°28'51.6\"W", as other maps write them. */
function readAngles(text: string): LngLat | undefined {
  const first = HALF_FIRST.exec(text), last = HALF_LAST.exec(text)
  const parts = first ? [first.slice(1, 5), first.slice(5, 9)] : last ? [[last[4], ...last.slice(1, 4)], [last[8], ...last.slice(5, 8)]] : []
  const angles = parts.flatMap(([half = '', d, min = '0', sec = '0']) => {
    const h = half.toUpperCase()
    return Number(min) < 60 && Number(sec) < 60 ? [{ h, value: (Number(d) + Number(min) / 60 + Number(sec) / 3600) * (h === 'S' || h === 'W' ? -1 : 1) }] : []
  })
  const lat = angles.find((a) => 'NS'.includes(a.h)), lng = angles.find((a) => 'EW'.includes(a.h))
  return lat && lng && { lat: Number(lat.value.toFixed(7)), lng: Number(lng.value.toFixed(7)) }
}
/** A whole position as it is copied, in any of the systems: "37.42, -122.08", "10S 581060 4142040", "10SEG8106042040". */
export function readPlace(text: string): LngLat | undefined {
  const t = text.trim().replace(/^\((.*)\)$/, '$1').trim(), utm = /^(\d{1,2}\s?[A-Z])[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)$/i.exec(t)
  if (utm) return placeOf({ zone: utm[1]!, x: Number(utm[2]), y: Number(utm[3]), mgrs: '' }, 'UTM')
  // "37,42" is one number, with a comma for its point
  const geo = /^\d+,\d+$/.test(t) ? undefined : /^([+-]?\d+(?:\.\d+)?)[\s,;]+([+-]?\d+(?:\.\d+)?)$/.exec(t)
  if (geo) return placeOf({ lat: Number(geo[1]), lng: Number(geo[2]), zone: '', mgrs: '' }, 'GEO')
  const angles = readAngles(t)
  if (angles) return placeOf({ ...angles, zone: '', mgrs: '' }, 'GEO')
  return placeOf({ zone: '', mgrs: t }, 'MGRS')
}

/** "lat;long" or "lat;long;alt", as TP's two coordinate boxes take it; undefined for anything else. */
export function parseCoords(text: string): { lat: number; lng: number; alt?: number } | undefined {
  const parts = text.split(';').map((s) => s.trim())
  if ((parts.length !== 2 && parts.length !== 3) || parts.some((s) => s === '' || !Number.isFinite(Number(s)))) return undefined
  const [lat, lng, alt] = parts.map(Number) as [number, number, number | undefined]
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return undefined
  return alt === undefined ? { lat, lng } : { lat, lng, alt }
}

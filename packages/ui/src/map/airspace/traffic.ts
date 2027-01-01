import { create } from 'zustand'
import type { TrafficState } from '@tgcs/core/api/traffic.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { categoryName, DEFAULT_SERVER, migrateServer, predict, type Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { fastRef, link, readSetting, useVehicles } from '../../stores/index.ts'
import { unitText, type DisplayUnits } from '@tgcs/core/util/units.ts'
import { pure, trafficColor, type TrafficColors } from '@tgcs/core/map3d/traffic.ts'
import { amount, rgbOf, token, type TokenName } from '../../theme/tokens.ts'

/** The aircraft around, as the link host last told: once a second while there are any. */
export const useTraffic = create<TrafficState>(() => ({ on: false, planes: [], status: '', failed: false }))
/** how long the aircraft take out of sight when they are turned off, in ms */
export const TRAFFIC_FADE = 400
/** Those that were there when they were turned off, for as long as they take out of sight: forgotten after that. */
let leaving: { planes: Plane[]; since: number } | undefined
link.on('traffic', (s) => {
  const was = useTraffic.getState()
  if (was.on && !s.on) {
    const stay = new Set(s.planes.map((p) => p.id)), gone = was.planes.filter((p) => !stay.has(p.id))
    if (gone.length) {
      const these = (leaving = { planes: gone, since: performance.now() })
      setTimeout(() => { if (leaving === these) leaving = undefined }, TRAFFIC_FADE)
    }
  } else if (s.on) leaving = undefined
  useTraffic.setState(s)
})
/**
 * How long an aircraft takes to turn most of the way to a heading it reports, and to lean most of the way into a turn, in ms;
 * the most it turns by in a second, in degrees, that is believed; after how long with the same heading it flies straight; and
 * the most it banks, in degrees. ADSB has a heading every second or two
 */
const TURN_MS = 700, LEAN_MS = 900, MOST_RATE = 25, STRAIGHT_MS = 3000, MOST_BANK = 30
interface Turning { shown: number; at: number; told: number; toldAt: number; rate: number; turn: number }
const headings = new Map<string, Turning>()
const around = (deg: number) => ((((deg % 360) + 540) % 360) - 180)
/**
 * An aircraft's heading as it is drawn: it turns to each one it reports over about a second, the short way round, rather than
 * at once. How fast it turns is taken from one report to the next, for its bank (bankOf). By the maintainer
 */
export function shownHeading(id: string, heading: number, now = performance.now()): number {
  const h = headings.get(id)
  if (!h) {
    headings.set(id, { shown: heading, at: now, told: heading, toldAt: now, rate: 0, turn: 0 })
    return heading
  }
  if (heading !== h.told) {
    const secs = (now - h.toldAt) / 1000
    if (secs > 0.2) h.rate = Math.max(-MOST_RATE, Math.min(MOST_RATE, around(heading - h.told) / secs))
    h.told = heading
    h.toldAt = now
  } else if (now - h.toldAt > STRAIGHT_MS) h.rate = 0
  const dt = Math.max(0, now - h.at)
  h.shown = (((h.shown + around(heading - h.shown) * (1 - Math.exp(-dt / TURN_MS))) % 360) + 360) % 360
  h.turn += (h.rate - h.turn) * (1 - Math.exp(-dt / LEAN_MS))
  h.at = now
  return h.shown
}
/** How far an aircraft banks, in degrees, right down for more: as a turn as fast at its speed (m/s) takes, to 30. After shownHeading. */
export function bankOf(id: string, speed: number): number {
  const turn = headings.get(id)?.turn ?? 0, bank = Math.atan((speed * turn * (Math.PI / 180)) / 9.81) * (180 / Math.PI)
  return Math.max(-MOST_BANK, Math.min(MOST_BANK, bank))
}
/** the headings of those that are gone are forgotten */
useTraffic.subscribe(({ planes }) => {
  if (headings.size <= planes.length) return
  const here = new Set(planes.map((p) => p.id))
  for (const id of headings.keys()) if (!here.has(id)) headings.delete(id)
})
/** The most aircraft the map shows, the nearest (by the maintainer): Max beside its ADSB tick */
export const ADSB_MOST = 'adsb_max_shown', ADSB_MOST_DEFAULT = 100
/** The aircraft are models in Chase and FPV too, where they are else marks (swap.ts): off until turned on */
export const ADSB_MODELS = 'adsb_always_models'
/** Where the nearest are counted from: the active vehicle, or with none the middle of the map's view. */
export function trafficFrom(middle: { lat: number; lng: number }): { lat: number; lng: number } {
  const mine = fastRef(useVehicles.getState().selected ?? '').current
  return mine && (mine.lat !== 0 || mine.lng !== 0) ? { lat: mine.lat, lng: mine.lng } : middle
}
/** Those that were shown last, where there are more than Max: one that isn't among them takes the place of one that is once it is this much nearer, or the two came and went in turn */
let among: ReadonlySet<string> = new Set()
const NEARER = 0.9
/** The nearest of them to a place, as far as Max allows: all of them, where they are fewer. */
export function nearestTraffic<P extends Plane>(planes: readonly P[], from: { lat: number; lng: number }, now = Date.now()): readonly P[] {
  const most = Math.max(1, Number(readSetting(ADSB_MOST, ADSB_MOST_DEFAULT)) || ADSB_MOST_DEFAULT)
  if (planes.length <= most) return planes
  const nearest = planes.map((p) => ({ p, away: distanceOf(from, predict(p, now)) * (among.has(p.id) ? NEARER : 1) })).sort((a, b) => a.away - b.away).slice(0, most).map((x) => x.p)
  among = new Set(nearest.map((p) => p.id))
  return nearest
}
/** The aircraft that are on their way out of sight, and how much of them is still to be seen, 1 to 0; none once they are gone. */
export function leavingTraffic(now = performance.now()): { planes: readonly Plane[]; seen: number } | undefined {
  if (!leaving) return undefined
  const seen = 1 - (now - leaving.since) / TRAFFIC_FADE
  return seen > 0 ? { planes: leaving.planes, seen } : undefined
}
link.onAttach(() => { link.call('traffic.state', {}).then((s) => { useTraffic.setState(s) }, () => {}) })

/** TP's settings of it, as the link host takes them. */
export function trafficConfig(read: (key: string, fallback: string) => string): { on: boolean; server: string; port: number } {
  const port = Number(read('adsbport', '30003'))
  return {
    on: /^true$/i.test(read('enableadsb', 'False')), server: migrateServer(read('adsbserverv2', '') || read('adsbserver', '')) || DEFAULT_SERVER,
    port: Number.isInteger(port) && port > 0 && port < 65536 ? port : 30003,
  }
}

export { sprite } from './trafficModels.ts'
/** An aircraft's color while no vehicle is connected, which it could be near to. */
export const planeColor = (p: Pick<Plane, 'onGround' | 'threat'>): string => (p.onGround ? token('map.traffic.grounded') : p.threat === 2 ? token('map.traffic.danger') : token('map.traffic.plane'))
const colorsOf = (part: 'traffic.away' | 'radar'): TrafficColors => {
  const of = (which: keyof TrafficColors) => rgbOf(`map.${part}.${which}` satisfies TokenName).map((c) => c / 255) as unknown as TrafficColors['near']
  return { near: of('near'), middle: of('middle'), far: of('far'), ground: of('ground') }
}
/** What the map colors an aircraft and its mark by, how far it is: the theme's (core/src/map3d/traffic.ts trafficColor). */
export const awayColors = (): TrafficColors => colorsOf('traffic.away')
/** The same for the radar, which has its own, brighter. */
export const radarColors = (): TrafficColors => colorsOf('radar')
/**
 * The color of an aircraft so far from the vehicle, in meters, on the map and on the radar: by how far it is, and that of a near
 * one wherever the vehicle or its feed says it is about to collide.
 */
export const nearnessColor = (p: Pick<Plane, 'onGround' | 'threat'>, away: number, colors: TrafficColors) => (!p.onGround && p.threat === 2 ? colors.near : trafficColor(away, p.onGround, colors))
/** The same on the radar, whatever view the map is in. */
export function threatColor(p: Pick<Plane, 'onGround' | 'threat'>, away: number, colors = radarColors()): string {
  const rgb = nearnessColor(p, away, colors)
  // neon: pure, and of the wider range of colors that most screens of today have, beyond what rgb() can say
  if (amount('map.radar.neon') > 0 && !p.onGround) return `color(display-p3 ${pure(rgb).map((c) => c.toFixed(3)).join(' ')})`
  return `rgb(${rgb.map((c) => Math.round(c * 255)).join()})`
}

export interface PlaneFacts { away?: string; above?: string; name: string; kind: string; lines: string[]; risk?: 'Warning' | 'Danger' }
/**
 * What TP's tooltip says of a plane (FlightData.cs, Map3D AdsbOverlay.cs), how far it is and how much higher than the vehicle
 * first, by the maintainer. `own`: from the vehicle; left out where that isn't known.
 */
export function planeFacts(p: Plane, units: DisplayUnits, own?: { away: number; altasl: number }): PlaneFacts {
  const { alt } = units, signed = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(0)}`
  return {
    ...(own && {
      away: own.away >= 1000 ? `${Number((own.away / 1000).toFixed(1))} km` : unitText(units, 'dist', own.away),
      ...(!p.onGround && { above: `${signed(Math.round((p.alt - own.altasl) * alt.multiplier))} ${alt.name}` }),
    }),
    name: p.callsign || p.id, kind: [p.type, categoryName(p.category)].filter(Boolean).join(' / '),
    lines: [
      `${p.onGround ? 'On ground' : `Alt ${unitText(units, 'alt', p.alt)}`}, ${unitText(units, 'speed', p.speed)}, ${p.trackKnown ? `${p.heading.toFixed(0)}°` : 'heading unknown'}`,
      ...(p.onGround ? [] : [`Climb ${unitText(units, 'speed', p.verticalSpeed, 1, { signed: true })}`]),
      `Squawk ${String(p.squawk).padStart(4, '0')}, ICAO ${p.id}`,
    ],
    ...(p.threat && { risk: p.threat === 1 ? 'Warning' as const : 'Danger' as const }),
  }
}
/** As a vehicle there sees it now; not from one without a position. */
export function factsFrom(p: Plane, units: DisplayUnits, now: number, own?: { lat: number; lng: number; altasl: number }): PlaneFacts {
  const at = predict(p, now)
  return planeFacts({ ...p, alt: at.alt }, units, own && (own.lat !== 0 || own.lng !== 0) ? { away: distanceOf(own, at), altasl: own.altasl } : undefined)
}

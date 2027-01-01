/**
 * What is on a map as Cursor on Target has it: a place with a type and a time after which it is gone, and for a drawing its
 * line, area or circle. Read from TAK, and what a plugin draws (plugins/src/api.ts MapObject).
 *
 * The event is CoT's (MITRE, "Cursor-on-Target Message Router User's Guide", the Event schema 2.0). The drawings are not in it:
 * they are as ATAK writes them in `detail` (ATAK-CIV, github.com/deptofdefense/AndroidTacticalAssaultKit-CIV: u-d-f a line or an
 * area by `link point`, u-d-r a rectangle, u-d-c-c a circle by `shape/ellipse`, b-m-r a route, `strokeColor`, `fillColor` and
 * `strokeWeight`, `color argb` of a marker, t-x-d-d to take one away), and the mesh's packets are its protobuf ("TAK Protocol
 * Version 1", protocol.txt and the .proto files of the same source).
 */
import { onEarth } from '../mission/geodesy.ts'
import { cotTime, write, XML_HEAD, type Element } from './cot.ts'

export interface Place { lat: number; lng: number }
export interface CotObject {
  uid: string
  /** CoT's: a-f-A a friendly aircraft, b-m-p-s-m a spot on the map, u-d-f a drawing */
  type: string
  lat: number
  lng: number
  /** meters above the ellipsoid, where it is known */
  hae?: number | undefined
  /** its callsign */
  name?: string | undefined
  remarks?: string | undefined
  /** degrees, and m/s */
  course?: number | undefined
  speed?: number | undefined
  line?: Place[] | undefined
  polygon?: Place[] | undefined
  /** meters, of a circle around its place */
  radius?: number | undefined
  /** #rrggbb */
  color?: string | undefined
  fill?: string | undefined
  /** of the fill, 0 to 1 */
  opacity?: number | undefined
  width?: number | undefined
  /** ms since 1970, after which it is gone */
  stale: number
}
/** What an event says: an object as it is now, or that one is gone. */
export type CotChange = { object: CotObject } | { remove: string }

// ---- XML, as much of it as an event has

interface Node { name: string; attributes: Record<string, string>; children: Node[]; text: string }
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
/** a number that is of no character stays as it was written: anyone on the network can send one, and `fromCodePoint` throws */
const character = (n: number): string | undefined => (n <= 0x10ffff ? String.fromCodePoint(n) : undefined)
const plain = (s: string): string => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) =>
  (e[0] === '#' ? character(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : ENTITIES[e]) ?? all)
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
/** The first element of the text, with all in it; undefined where it is not closed as it was opened. */
export function readXml(xml: string): Node | undefined {
  const root: Node = { name: '', attributes: {}, children: [], text: '' }, open = [root]
  for (const [, cdata, closing, name, attributes, empty, text] of xml.matchAll(TOKEN)) {
    const top = open.at(-1)!
    if (cdata !== undefined) top.text += cdata
    else if (text !== undefined) top.text += plain(text)
    else if (name === undefined) continue
    else if (closing) {
      if (open.length < 2 || top.name !== name) return undefined
      open.pop()
    } else {
      const node: Node = { name, attributes: Object.fromEntries([...(attributes ?? '').matchAll(ATTRIBUTE)].map(([, k, a, b]) => [k!, plain(a ?? b ?? '')])), children: [], text: '' }
      top.children.push(node)
      if (!empty) open.push(node)
    }
  }
  return open.length === 1 ? root.children[0] : undefined
}
const child = (n: Node | undefined, name: string): Node | undefined => n?.children.find((c) => c.name === name)
const number = (v: string | undefined): number | undefined => (v !== undefined && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined)

// ---- colors: ATAK's are one signed number, alpha first

/** "#rrggbb" and how much of it shows, of ATAK's number. */
export function colorOf(argb: number | undefined): { color: string; opacity: number } | undefined {
  if (argb === undefined) return undefined
  const v = argb >>> 0
  return { color: `#${(v & 0xffffff).toString(16).padStart(6, '0')}`, opacity: Math.round((v >>> 24) / 255 * 100) / 100 }
}
/** ATAK's number of "#rgb", "#rrggbb" or "#rrggbbaa"; undefined for what is none of them. */
export function argbOf(color: string | undefined, opacity = 1): number | undefined {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color?.trim() ?? '')?.[1]
  if (hex === undefined) return undefined
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  const alpha = full.length === 8 ? parseInt(full.slice(6), 16) / 255 * opacity : opacity
  return ((Math.round(Math.min(1, Math.max(0, alpha)) * 255) << 24) | parseInt(full.slice(0, 6), 16)) | 0
}

// ---- reading

const SHAPES = /^(u-d-f|u-d-r|b-m-r|u-r-b)/
const same = (a: Place, b: Place): boolean => a.lat === b.lat && a.lng === b.lng
/** What `detail` adds to an object: its name, its drawing and its colors. */
function detailOf(detail: Node | undefined, type: string): Partial<CotObject> {
  const o: Partial<CotObject> = {}
  const name = child(detail, 'contact')?.attributes['callsign']
  if (name) o.name = name
  const remarks = child(detail, 'remarks')?.text.trim()
  if (remarks) o.remarks = remarks
  const track = child(detail, 'track')
  o.course = number(track?.attributes['course'])
  o.speed = number(track?.attributes['speed'])
  const points = (detail?.children ?? []).flatMap((c): Place[] => {
    const [lat, lng] = (c.name === 'link' ? c.attributes['point'] ?? '' : '').split(',').map(Number)
    return lat !== undefined && lng !== undefined && onEarth({ lat, lng }) ? [{ lat, lng }] : []
  })
  const stroke = colorOf(number(child(detail, 'strokeColor')?.attributes['value'])), fill = colorOf(number(child(detail, 'fillColor')?.attributes['value']))
  const marker = child(detail, 'color'), own = colorOf(number(marker?.attributes['argb'] ?? marker?.attributes['value']))
  if (stroke ?? own) o.color = (stroke ?? own)!.color
  o.width = number(child(detail, 'strokeWeight')?.attributes['value'])
  if (points.length > 1 && SHAPES.test(type)) {
    const closed = points.length > 2 && same(points[0]!, points.at(-1)!)
    // a route and a line are open; an area is closed, or filled, or a rectangle
    if (!type.startsWith('b-m-r') && (closed || type.startsWith('u-d-r') || (fill !== undefined && fill.opacity > 0))) o.polygon = closed ? points.slice(0, -1) : points
    else o.line = points
  }
  const ellipse = child(child(detail, 'shape'), 'ellipse')
  const radius = number(ellipse?.attributes['major'])
  if (radius !== undefined && radius > 0) o.radius = radius
  if (fill && (o.polygon ?? o.radius) !== undefined) { o.fill = fill.color; o.opacity = fill.opacity }
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
}
function changeOf(e: { uid: string; type: string; stale: number; lat: number | undefined; lng: number | undefined; hae: number | undefined }, detail: Node | undefined, now: number): CotChange | undefined {
  if (!e.uid) return undefined
  // ATAK's "take it away": the one meant is in the link
  if (e.type.startsWith('t-x-d-d')) return { remove: child(detail, 'link')?.attributes['uid'] ?? e.uid }
  // one that has ended is sent already stale (CotRound, and TAK's own)
  if (!(e.stale > now)) return { remove: e.uid }
  if (e.lat === undefined || e.lng === undefined || Math.abs(e.lat) > 90 || Math.abs(e.lng) > 180) return undefined
  // 9999999: CoT's value for a height nobody knows
  return { object: { uid: e.uid, type: e.type, lat: e.lat, lng: e.lng, ...(e.hae !== undefined && e.hae < 9_000_000 && { hae: e.hae }), ...detailOf(detail, e.type), stale: e.stale } }
}
/** One `<event>`. undefined: not an event, or one without a place. */
export function readEvent(xml: string, now: number): CotChange | undefined {
  const event = readXml(xml)
  if (event?.name !== 'event') return undefined
  const { uid = '', type = '', stale = '' } = event.attributes, point = child(event, 'point')
  return changeOf({ uid, type, stale: Date.parse(stale), lat: number(point?.attributes['lat']), lng: number(point?.attributes['lon']), hae: number(point?.attributes['hae']) }, child(event, 'detail'), now)
}

// ---- TAK Protocol Version 1, as the mesh sends it: 0xbf 0x01 0xbf, then a TakMessage

type Fields = Map<number, (number | Uint8Array)[]>
/** The fields of a protobuf message: numbers for varints and doubles, bytes for what has a length. */
function fieldsOf(b: Uint8Array): Fields {
  const fields: Fields = new Map(), view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let at = 0
  const varint = (): number => {
    let value = 0, scale = 1
    for (;;) {
      if (at >= b.length) throw new Error('cut')
      const byte = b[at++]!
      value += (byte & 0x7f) * scale
      scale *= 128
      if (!(byte & 0x80)) return value
    }
  }
  while (at < b.length) {
    const key = varint(), wire = key & 7
    let value: number | Uint8Array
    if (wire === 0) value = varint()
    else if (wire === 1) { if (at + 8 > b.length) throw new Error('cut'); value = view.getFloat64(at, true); at += 8 }
    else if (wire === 2) { const size = varint(); if (at + size > b.length) throw new Error('cut'); value = b.subarray(at, at + size); at += size }
    else if (wire === 5) { at += 4; continue } else throw new Error('wire type')
    const field = Math.floor(key / 8)
    fields.set(field, [...(fields.get(field) ?? []), value])
  }
  return fields
}
const bytes = (f: Fields, n: number): Uint8Array | undefined => { const v = f.get(n)?.[0]; return v instanceof Uint8Array ? v : undefined }
const value = (f: Fields, n: number): number | undefined => { const v = f.get(n)?.[0]; return typeof v === 'number' ? v : undefined }
const text = (f: Fields, n: number): string => { const v = bytes(f, n); return v ? new TextDecoder().decode(v) : '' }
/** takmessage.proto: cotEvent 2. cotevent.proto: type 1, uid 5, staleTime 8 (ms), lat 10, lon 11, hae 12, detail 15. detail.proto: xmlDetail 1, contact 2 (callsign 2), track 7 (speed 1, course 2). */
export function readTakMessage(packet: Uint8Array, now: number): CotChange | undefined {
  try {
    const event = bytes(fieldsOf(packet), 2)
    if (!event) return undefined
    const e = fieldsOf(event), d = bytes(e, 15), detail = d && fieldsOf(d)
    const contact = detail && bytes(detail, 2), track = detail && bytes(detail, 7)
    const node = readXml(`<detail>${detail ? text(detail, 1) : ''}</detail>`) ?? { name: 'detail', attributes: {}, children: [], text: '' }
    const callsign = contact ? text(fieldsOf(contact), 2) : ''
    if (callsign) node.children.push({ name: 'contact', attributes: { callsign }, children: [], text: '' })
    if (track) { const t = fieldsOf(track); node.children.push({ name: 'track', attributes: { speed: String(value(t, 1) ?? ''), course: String(value(t, 2) ?? '') }, children: [], text: '' }) }
    return changeOf({ uid: text(e, 5), type: text(e, 1), stale: value(e, 8) ?? NaN, lat: value(e, 10), lng: value(e, 11), hae: value(e, 12) }, node, now)
  } catch {
    return undefined
  }
}

/** What comes in, as it comes: whole packets of the mesh, or a stream of events one after the other. */
export class CotReader {
  #held = new Uint8Array(0)
  push(data: Uint8Array, now: number): CotChange[] {
    if (data[0] === 0xbf && data[1] === 0x01 && data[2] === 0xbf) { const c = readTakMessage(data.subarray(3), now); return c ? [c] : [] }
    const all = new Uint8Array(this.#held.length + data.length)
    all.set(this.#held)
    all.set(data, this.#held.length)
    const changes: CotChange[] = []
    let from = 0
    // cut where an event ends, which is never inside a character
    for (let end = endOf(all, from); end >= 0; end = endOf(all, from)) {
      const text = new TextDecoder().decode(all.subarray(from, end)), start = text.indexOf('<event')
      const c = start < 0 ? undefined : readEvent(text.slice(start), now)
      if (c) changes.push(c)
      from = end
    }
    // what is no event, and one that never ends, must not be kept for ever
    this.#held = all.length - from > 1 << 20 ? new Uint8Array(0) : all.slice(from)
    return changes
  }
}
const END = [...'</event>'].map((c) => c.charCodeAt(0))
/** The place after the first `</event>` from `from` on, or -1. */
function endOf(b: Uint8Array, from: number): number {
  for (let i = from; i <= b.length - END.length; i++) if (b[i] === END[0] && END.every((c, k) => b[i + k] === c)) return i + END.length
  return -1
}
/** The objects that are there now, by their uids. */
export class CotBook {
  readonly #objects = new Map<string, CotObject>()
  /** true where something changed */
  apply(changes: readonly CotChange[]): boolean {
    let changed = false
    for (const c of changes) {
      if ('remove' in c) changed = this.#objects.delete(c.remove) || changed
      else { this.#objects.set(c.object.uid, c.object); changed = true }
    }
    return changed
  }
  /** Takes out what has gone stale; true where something has. */
  prune(now: number): boolean {
    let changed = false
    for (const [uid, o] of this.#objects) if (o.stale <= now) changed = this.#objects.delete(uid) || changed
    return changed
  }
  clear(): boolean { const had = this.#objects.size > 0; this.#objects.clear(); return had }
  list(): CotObject[] { return [...this.#objects.values()] }
}

// ---- writing

const degrees = (v: number): string => v.toFixed(7)
/** The type of one that names none: a spot, a drawing, or a circle. */
export const typeOf = (o: Pick<CotObject, 'line' | 'polygon' | 'radius'>): string => (o.radius !== undefined ? 'u-d-c-c' : o.line ?? o.polygon ? 'u-d-f' : 'b-m-p-s-m')
/** An object as an event, as ATAK reads it. h-g-i-g-o: a person put it there, from a map. */
export function objectXml(o: CotObject, now: number): string {
  const stroke = argbOf(o.color), fill = argbOf(o.fill ?? o.color, o.opacity ?? 0.2), drawn = o.line ?? o.polygon
  const points = o.polygon?.length ? [...o.polygon, o.polygon[0]!] : o.line ?? []
  const detail: Element[] = [
    ...(o.name ? [['contact', { callsign: o.name }] as Element] : []),
    ...(o.remarks ? [['remarks', {}, [], o.remarks] as Element] : []),
    ...(o.course !== undefined || o.speed !== undefined ? [['track', { course: (o.course ?? 0).toFixed(2), speed: (o.speed ?? 0).toFixed(2) }] as Element] : []),
    ...points.map((p): Element => ['link', { point: `${degrees(p.lat)},${degrees(p.lng)}` }]),
    ...(o.radius !== undefined ? [['shape', {}, [['ellipse', { major: o.radius.toFixed(1), minor: o.radius.toFixed(1), angle: '360' }]]] as Element] : []),
    ...(drawn ?? o.radius !== undefined
      ? [...(stroke !== undefined ? [['strokeColor', { value: String(stroke) }] as Element] : []), ['strokeWeight', { value: (o.width ?? 2).toFixed(1) }] as Element,
        ...((o.polygon ?? o.radius !== undefined) && fill !== undefined ? [['fillColor', { value: String(fill) }] as Element] : []), ['labels_on', { value: 'true' }] as Element]
      : stroke !== undefined ? [['color', { argb: String(stroke) }] as Element] : []),
  ]
  return `${XML_HEAD}${write(['event', { version: '2.0', uid: o.uid, type: o.type, time: cotTime(now), start: cotTime(now), stale: cotTime(o.stale), how: 'h-g-i-g-o' }, [
    ['point', { lat: degrees(o.lat), lon: degrees(o.lng), hae: o.hae === undefined ? '9999999.0' : o.hae.toFixed(2), ce: '9999999.0', le: '9999999.0' }], ['detail', {}, detail]]])}`
}
/** ATAK's "take it away", of the object `uid`. */
export function removeXml(uid: string, now: number): string {
  return `${XML_HEAD}${write(['event', { version: '2.0', uid: `${uid}.gone`, type: 't-x-d-d', time: cotTime(now), start: cotTime(now), stale: cotTime(now + 20_000), how: 'm-g' }, [
    ['point', { lat: '0.0', lon: '0.0', hae: '9999999.0', ce: '9999999.0', le: '9999999.0' }], ['detail', {}, [['link', { uid, relation: 'none', type: 'none' }], ['__forcedelete', {}]]]]])}`
}

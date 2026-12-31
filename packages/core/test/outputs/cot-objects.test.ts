import { describe, expect, it } from 'vitest'
import { argbOf, colorOf, CotBook, CotReader, objectXml, readEvent, readTakMessage, removeXml, typeOf, type CotObject } from '../../src/outputs/cot-objects.ts'

const NOW = Date.parse('2026-12-29T10:00:00Z'), LATER = '2026-12-29T10:02:00.00Z'
const event = (attributes: string, inside: string) => `<?xml version="1.0"?><event version="2.0" ${attributes} time="2026-12-29T10:00:00Z" start="2026-12-29T10:00:00Z" stale="${LATER}" how="m-g">${inside}</event>`
const bytes = (s: string) => new TextEncoder().encode(s)

describe('an event of TAK', () => {
  it('a track: its place, its callsign, its course and speed, and when it is gone', () => {
    const c = readEvent(event('uid="ANDROID-1" type="a-f-G-U-C"', '<point lat="47.5" lon="-121.7" hae="120.5" ce="5" le="9999999.0"/><detail><contact callsign="ALPHA &amp; 1" endpoint="*:-1:stcp"/><track course="90.5" speed="3.2"/><remarks>on <b>foot</b></remarks></detail>'), NOW)
    expect(c).toEqual({ object: { uid: 'ANDROID-1', type: 'a-f-G-U-C', lat: 47.5, lng: -121.7, hae: 120.5, name: 'ALPHA & 1', remarks: 'on', course: 90.5, speed: 3.2, stale: Date.parse(LATER) } })
  })
  it('a drawing: a line as it is, an area where it closes or is filled, a circle by its radius, each with its colors', () => {
    const line = readEvent(event('uid="L" type="u-d-f"', '<point lat="1" lon="2" hae="9999999.0" ce="9999999.0" le="9999999.0"/><detail><link point="1,2"/><link point="1.5,2.5,10"/><strokeColor value="-65536"/><strokeWeight value="4.0"/></detail>'), NOW)
    expect(line).toMatchObject({ object: { line: [{ lat: 1, lng: 2 }, { lat: 1.5, lng: 2.5 }], color: '#ff0000', width: 4 } })
    expect((line as { object: CotObject }).object.hae).toBeUndefined()
    const area = readEvent(event('uid="A" type="u-d-f"', '<point lat="1" lon="2"/><detail><link point="1,2"/><link point="1,3"/><link point="2,3"/><link point="1,2"/><strokeColor value="-1"/><fillColor value="1140916223"/></detail>'), NOW)
    expect(area).toMatchObject({ object: { polygon: [{ lat: 1, lng: 2 }, { lat: 1, lng: 3 }, { lat: 2, lng: 3 }], color: '#ffffff', fill: '#00ffff', opacity: 0.27 } })
    const circle = readEvent(event('uid="C" type="u-d-c-c"', '<point lat="1" lon="2"/><detail><shape><ellipse major="250.0" minor="250.0" angle="360"/></shape><fillColor value="-2130706433"/></detail>'), NOW)
    expect(circle).toMatchObject({ object: { radius: 250, fill: '#ffffff', opacity: 0.5 } })
    // a route's points are a line, whatever closes it; a spot has a color of its own
    expect(readEvent(event('uid="R" type="b-m-r"', '<point lat="1" lon="2"/><detail><link point="1,2" type="b-m-p-w"/><link point="1,3" type="b-m-p-w"/><link point="1,2" type="b-m-p-w"/></detail>'), NOW)).toMatchObject({ object: { line: [{ lat: 1, lng: 2 }, { lat: 1, lng: 3 }, { lat: 1, lng: 2 }] } })
    expect(readEvent(event('uid="S" type="b-m-p-s-m"', '<point lat="1" lon="2"/><detail><color argb="-16711936"/><link uid="x" relation="p-p" type="a-f-G"/></detail>'), NOW)).toMatchObject({ object: { color: '#00ff00' } })
  })
  it('one that is taken away, one that ended, and what is no event', () => {
    expect(readEvent(event('uid="x1" type="t-x-d-d"', '<point lat="0" lon="0"/><detail><link uid="ANDROID-1" relation="none" type="none"/><__forcedelete/></detail>'), NOW)).toEqual({ remove: 'ANDROID-1' })
    expect(readEvent(event('uid="ANDROID-1" type="a-f-G"', '<point lat="1" lon="2"/>'), Date.parse(LATER))).toEqual({ remove: 'ANDROID-1' })
    for (const bad of ['', '<other/>', '<event uid="a" type="a-f-G" stale="2026-12-29T10:02:00Z"><point lat="1"', event('uid="a" type="a-f-G"', '<detail/>'), event('uid="a" type="a-f-G"', '<point lat="91" lon="0"/>'), event('type="a-f-G"', '<point lat="1" lon="2"/>')]) expect(readEvent(bad, NOW), bad).toBeUndefined()
  })
})

describe('what is written for TAK', () => {
  const stale = NOW + 120_000
  it('is read back as it was: a spot, a line, an area and a circle', () => {
    const all: CotObject[] = [
      { uid: 'p', type: 'b-m-p-s-m', lat: 47.5, lng: -121.7, hae: 300, name: 'Landing Zone 1', remarks: 'grass, "flat" & dry', color: '#33aaff', stale },
      { uid: 'l', type: 'u-d-f', lat: 1, lng: 2, line: [{ lat: 1, lng: 2 }, { lat: 1.25, lng: 2.5 }], color: '#ff8800', width: 3, stale },
      { uid: 'a', type: 'u-d-f', lat: 1, lng: 2, polygon: [{ lat: 1, lng: 2 }, { lat: 1, lng: 3 }, { lat: 2, lng: 3 }], color: '#00ff00', fill: '#00ff00', opacity: 0.1, width: 2, stale },
      { uid: 'c', type: 'u-d-c-c', lat: 1, lng: 2, radius: 400, color: '#ff0000', fill: '#ff0000', opacity: 0.2, width: 2, stale },
      { uid: 't', type: 'a-f-A-M-F-Q', lat: 1, lng: 2, course: 45, speed: 12.5, stale },
    ]
    for (const o of all) expect(readEvent(objectXml(o, NOW), NOW), o.uid).toEqual({ object: o })
    expect(objectXml(all[0]!, NOW)).toContain('how="h-g-i-g-o"')
    expect(readEvent(removeXml('p', NOW), NOW)).toEqual({ remove: 'p' })
  })
  it('a type by what it is, and a color as ATAK’s number', () => {
    expect([typeOf({}), typeOf({ line: [] }), typeOf({ polygon: [] }), typeOf({ radius: 5 })]).toEqual(['b-m-p-s-m', 'u-d-f', 'u-d-f', 'u-d-c-c'])
    expect([argbOf('#f00'), argbOf('#FF0000'), argbOf('#00ffff', 0.27), argbOf('#00ffff80'), argbOf('red'), argbOf(undefined)]).toEqual([-65536, -65536, 1157693439, -2147418113, undefined, undefined])
    expect(colorOf(-65536)).toEqual({ color: '#ff0000', opacity: 1 })
    expect(colorOf(undefined)).toBeUndefined()
  })
})

describe('what comes in', () => {
  it('events of a stream, however it is cut, a character in two too', () => {
    const one = event('uid="a" type="a-f-G"', '<point lat="1" lon="2"/><detail><contact callsign="Zoë"/></detail>'), two = event('uid="b" type="a-h-G"', '<point lat="3" lon="4"/>')
    const all = bytes(`${one}\n${two}\n<event uid="c"`), reader = new CotReader(), got = []
    const cut = all.indexOf(0xc3) + 1
    for (const part of [all.subarray(0, 10), all.subarray(10, cut), all.subarray(cut, cut + 300), all.subarray(cut + 300)]) got.push(...reader.push(part, NOW))
    expect(got).toMatchObject([{ object: { uid: 'a', name: 'Zoë' } }, { object: { uid: 'b', lat: 3 } }])
    expect(reader.push(bytes(' type="a-f-G" stale="' + LATER + '"><point lat="5" lon="6"/></event>'), NOW)).toMatchObject([{ object: { uid: 'c', lat: 5 } }])
  })
  it('a character that there is none of stays as it was written, and the next event is read', () => {
    const named = (name: string) => event('uid="a" type="a-f-G"', `<point lat="1" lon="2"/><detail><contact callsign="${name}"/></detail>`), reader = new CotReader()
    for (const [sent, name] of [['&#x110000;', '&#x110000;'], ['&#99999999999999999999;', '&#99999999999999999999;'], ['&#x1F681; &#65;', '\u{1F681} A']] as const)
      expect(reader.push(bytes(named(sent)), NOW)).toMatchObject([{ object: { uid: 'a', name } }])
  })
  it('a packet of the mesh in TAK’s protobuf', () => {
    const varint = (n: number): number[] => { const out = []; while (n >= 128) { out.push(n % 128 | 128); n = Math.floor(n / 128) } return [...out, n] }
    const field = (n: number, body: number[]) => [n << 3 | 2, ...varint(body.length), ...body]
    const double = (n: number, v: number) => [n << 3 | 1, ...new Uint8Array(new Float64Array([v]).buffer)]
    const str = (n: number, s: string) => field(n, [...bytes(s)])
    const detail = [...str(1, '<remarks>hill</remarks><color argb="-65536"/>'), ...field(2, [...str(1, '*:-1:stcp'), ...str(2, 'BRAVO')]), ...field(7, [...double(1, 4.5), ...double(2, 270)])]
    const cot = [...str(1, 'a-f-G-U-C'), ...str(5, 'ANDROID-2'), 6 << 3, ...varint(NOW), 8 << 3, ...varint(NOW + 60_000), ...str(9, 'm-g'), ...double(10, 47.25), ...double(11, -121.5), ...double(12, 9999999), ...field(15, detail)]
    const packet = new Uint8Array([0xbf, 0x01, 0xbf, ...field(1, [8, 1]), ...field(2, cot)])
    expect(new CotReader().push(packet, NOW)).toEqual([{ object: { uid: 'ANDROID-2', type: 'a-f-G-U-C', lat: 47.25, lng: -121.5, name: 'BRAVO', remarks: 'hill', course: 270, speed: 4.5, color: '#ff0000', stale: NOW + 60_000 } }])
    expect(readTakMessage(packet.subarray(3, 20), NOW)).toBeUndefined()
  })
  it('the objects there are: the newest of each, without what was taken away or went stale', () => {
    const book = new CotBook(), o = (uid: string, stale: number): CotObject => ({ uid, type: 'a-f-G', lat: 1, lng: 2, stale })
    expect(book.apply([{ object: o('a', NOW + 10) }, { object: o('b', NOW + 1000) }, { object: { ...o('a', NOW + 20), lat: 9 } }])).toBe(true)
    expect(book.list().map((x) => [x.uid, x.lat])).toEqual([['a', 9], ['b', 1]])
    expect([book.apply([{ remove: 'nobody' }]), book.prune(NOW), book.prune(NOW + 20)]).toEqual([false, false, true])
    expect([book.apply([{ remove: 'b' }]), book.list()]).toEqual([true, []])
  })
})

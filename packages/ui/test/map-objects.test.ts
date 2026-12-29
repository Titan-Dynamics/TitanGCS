import { describe, expect, it } from 'vitest'
import { middle, placeOf, shapesOf, symbolOf } from '../src/map/objects.tsx'
import { shown } from '../src/map/tak.tsx'
import { plainColor, sharedObject } from '../src/plugins/share.ts'
import { feedLine } from '../src/windows/outputs/Cot.tsx'

const tokens = { 'status.good': '#33cc66', 'map.fill': 'rgba(255, 136, 0, 0.5)' }
describe('an object of the maps, in Cursor on Target’s terms', () => {
  it('is drawn as its line, its area or its circle, with the colors it names', () => {
    const shapes = shapesOf([
      { id: 'p', at: { lat: 1, lng: 2 }, name: 'only a place' },
      { id: 'l', line: [{ lat: 1, lng: 2 }, { lat: 1, lng: 3 }], color: '#ff0000', width: 3 },
      { id: 'a', polygon: [{ lat: 1, lng: 2 }, { lat: 1, lng: 3 }, { lat: 2, lng: 3 }], color: '#00ff00', opacity: 0.1 },
      { id: 'c', at: { lat: 0, lng: 0 }, radius: 1113.2, fill: '#0000ff' },
      { id: 'short', line: [{ lat: 1, lng: 2 }] },
    ])
    expect(shapes.features.map((f) => [f.geometry.type, f.properties])).toEqual([
      ['LineString', { color: '#ff0000', width: 3 }], ['Polygon', { color: '#00ff00', fill: '#00ff00', opacity: 0.1 }], ['Polygon', { fill: '#0000ff' }],
    ])
    const [, area, circle] = shapes.features.map((f) => (f.geometry as GeoJSON.Polygon).coordinates?.[0])
    expect(area).toEqual([[2, 1], [3, 1], [3, 2], [2, 1]])
    // 1113.2 m is a hundredth of a degree: north first, then east
    expect([circle![0], circle![16]].map(([lng, lat]) => [Math.round(lng! * 1e4) / 1e4, Math.round(lat! * 1e4) / 1e4])).toEqual([[0, 0.01], [0.01, 0]])
    expect([placeOf({ id: 'x', line: [{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }] }), placeOf({ id: 'x' }), middle([])]).toEqual([{ lat: 2, lng: 3 }, undefined, undefined])
  })
  it('a plugin’s is sent to TAK under an id of its own, with a type and colors that need no theme', () => {
    expect(sharedObject('glide', 'reach', { id: 'end', at: { lat: 1, lng: 2 }, name: 'Glide end', color: '{status.good}' }, tokens))
      .toEqual({ uid: 'tgcs.glide.reach.end', type: 'b-m-p-s-m', lat: 1, lng: 2, name: 'Glide end', color: '#33cc66', stale: 0 })
    expect(sharedObject('p', 'g', { id: 'a', polygon: [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 2, lng: 2 }, { lat: 2, lng: 0 }], color: '#fff', fill: '{map.fill}', opacity: 0.4, width: 2 }, tokens))
      .toMatchObject({ uid: 'tgcs.p.g.a', type: 'u-d-f', lat: 1, lng: 1, color: '#ffffff', fill: '#ff8800', opacity: 0.2, width: 2 })
    expect(sharedObject('p', 'g', { id: 'c', at: { lat: 1, lng: 2 }, radius: 50, type: 'u-r-b-c-c', color: '{no.such}' }, tokens)).toEqual({ uid: 'tgcs.p.g.c', type: 'u-r-b-c-c', lat: 1, lng: 2, radius: 50, stale: 0 })
    expect([sharedObject('p', 'g', { id: 'nowhere' }, tokens), plainColor('red', tokens)?.color, plainColor('nonsense', tokens)]).toEqual([undefined, '#ff0000', undefined])
  })
  it('one of TAK’s has its uid for its id, and a unit the frame TAK draws: by whose it is, and by where', () => {
    const o = { uid: 'ANDROID-1', lat: 1, lng: 2, stale: 0 }
    expect(shown({ ...o, type: 'a-f-G-U-C', name: 'ALPHA' })).toEqual({ id: 'ANDROID-1', at: { lat: 1, lng: 2 }, type: 'a-f-G-U-C', name: 'ALPHA' })
    expect(shown({ ...o, type: 'a-h-G', color: '#123456' }).color).toBe('#123456')
    expect(['a-f-G-U-C', 'a-h-A-M-F', 'a-n-S', 'a-u-U', 'a-s-G', 'a-p-P', 'a-x-G', 'b-m-p-s-m', 'u-d-f', undefined].map((t) => { const s = symbolOf(t); return s && `${s.side} ${s.where}` }))
      .toEqual(['friend ground', 'hostile air', 'neutral sea', 'unknown under', 'hostile ground', 'unknown air', undefined, undefined, undefined, undefined])
  })
it('an event that was sent is a line of the feed: who, what kind, where, and how it moves', () => {
  const at = new Date(2026, 11, 29, 7, 42, 46)
  const event = (inside: string, type = 'a-f-A-M-H-Q') => `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<event version="2.0" uid="NOsysid1" type="${type}" time="2026-12-29T07:42:46.38Z" start="2026-12-29T07:42:41.38Z" stale="2026-12-29T07:44:46.38Z" how="m-g">${inside}<point lat="47.4983663" lon="-121.7971596" hae="130.29" ce="1.2" le="9999999" /></event>`
  expect(feedLine(event('<detail><contact callsign="UAS 1" /><track course="90.00" speed="12.35" /></detail>'), at)).toBe('07:42:46  UAS 1        a-f-A-M-H-Q  47.498366, -121.797160  130 m  090°  12.3 m/s')
  expect(feedLine(event('<detail><link uid="tgcs.demo.main.0" relation="none" type="none" /></detail>', 't-x-d-d'), at)).toBe('07:42:46  removed      tgcs.demo.main.0')
  expect(feedLine('<nothing/>', at)).toBeUndefined()
})
})

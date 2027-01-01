/** The lines and walls at a height are written into arrays that are kept, and grow only when they must (map/lines3d.ts, map/scene3d.ts). */
import type { BufferAttribute } from 'three'
import { describe, expect, it } from 'vitest'
import { fillLines, fillWalls, lineArrays, lineCount, roomFor, sameShapes, STILL_DEG, STILL_M, wallArrays, wallCount, type At, type Line3, type Wall3, inSteps } from '../src/map/lines3d.ts'
import { LinePart, WallPart } from '../src/map/scene3d.ts'

/** a place's own numbers, a meter up for each of its meters */
const at: At = (p, alt) => [p.lng, p.lat, alt]
const line = (n: number, more: Partial<Line3> = {}): Line3 => ({ path: Array.from({ length: n }, (_, i) => ({ lat: i, lng: 10 + i, alt: 100 + i })), color: '#ff0000', ...more })

describe('room', () => {
  it('stays as it is while it is enough, and grows by half again, or to what is wanted', () => {
    expect(roomFor(5, 10)).toBe(10)
    expect(roomFor(10, 10)).toBe(10)
    expect(roomFor(11, 10)).toBe(15)
    expect(roomFor(40, 10)).toBe(40)
    expect(roomFor(1, 0)).toBe(8)
  })
  it('has each piece as four corners and two triangles, written once', () => {
    const a = lineArrays(2)
    expect([...a.corner]).toEqual([0, -1, 0, 1, 1, -1, 1, 1, 0, -1, 0, 1, 1, -1, 1, 1])
    expect([...a.index]).toEqual([0, 1, 2, 2, 1, 3, 4, 5, 6, 6, 5, 7])
    expect([...wallArrays(1).index]).toEqual([0, 1, 2, 2, 1, 3])
  })
})

describe('lines', () => {
  it('are written piece by piece, faded and narrowed along them as they ask', () => {
    const into = lineArrays(lineCount([line(3, { fade: true, taper: true, width: 4, opacity: 0.5 })]))
    expect(fillLines(into, [line(3, { fade: true, taper: true, width: 4, opacity: 0.5 })], at, 2)).toBe(2)
    // the first piece from the first point to the second, at each of its four corners
    expect([...into.a.slice(0, 3), ...into.b.slice(0, 3)]).toEqual([10, 0, 100, 11, 1, 101])
    // red; half seen, and fading out over the second half of the way
    expect([...into.tint.slice(0, 4)]).toEqual([1, 0, 0, 0.5])
    expect(into.tint[16 + 15]).toBeCloseTo(0, 6)
    // 4 pixels at twice the pixels, to a point at its end; not capped, as it is seen through
    expect([...into.wide]).toEqual([8, 8, 4, 4, 4, 4, 0, 0])
    expect([...into.cap]).toEqual([0, 0, 0, 0, 0, 0, 0, 0])
  })
  it('are capped where they are whole', () => {
    const into = lineArrays(1)
    fillLines(into, [line(2)], at, 1)
    expect([...into.cap, ...into.wide]).toEqual([1, 1, 1, 1, 2, 2, 2, 2])
  })
  it('are dotted by their width, and not capped then', () => {
    const into = lineArrays(2)
    fillLines(into, [line(2, { dotted: true, width: 3 }), line(2)], at, 2)
    expect([...into.dots, ...into.cap]).toEqual([12, 12, 12, 12, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1])
    expect(sameShapes({ lines: [line(2)] }, { lines: [line(2, { dotted: true })] })).toBe(false)
  })
  it('keep their mesh, its material and its arrays as they change, and grow them only for more pieces than they hold', () => {
    const part = new LinePart(), material = part.mesh.material
    part.fill([line(4)], at, 1)
    const geometry = part.mesh.geometry, a = geometry.getAttribute('a') as BufferAttribute
    expect([part.count, geometry.drawRange.count]).toEqual([3, 18])
    // only what is drawn is sent to the card
    expect(a.updateRanges).toEqual([{ start: 0, count: 3 * 12 }])
    const version = a.version
    part.fill([line(2)], at, 1)
    expect(part.mesh.geometry).toBe(geometry)
    expect(geometry.getAttribute('a')).toBe(a)
    expect([part.count, geometry.drawRange.count]).toEqual([1, 6])
    expect(a.version).toBeGreaterThan(version)
    let gone = false
    geometry.addEventListener('dispose', () => { gone = true })
    part.fill([line(4), line(30)], at, 1)
    expect(part.mesh.geometry).not.toBe(geometry)
    expect(part.mesh.material).toBe(material)
    expect([gone, part.count]).toEqual([true, 32])
    part.fill([], at, 1)
    expect([part.count, part.mesh.geometry.drawRange.count]).toEqual([0, 0])
  })
})

describe('walls', () => {
  const wall = (more: Partial<Wall3> = {}): Wall3 => ({ path: [{ lat: 0, lng: 0, low: 0, high: 100 }, { lat: 1, lng: 1, low: 10, high: 50 }], color: '#0000ff', ...more })
  it('are one piece a side, or two where they fade out', () => {
    expect([wallCount([wall()]), wallCount([wall({ fade: { at: 0.5, opacity: 0.1 } })])]).toEqual([1, 2])
    const into = wallArrays(2)
    expect(fillWalls(into, [wall({ fade: { at: 0.5, opacity: 0.1 }, opacity: 0.4 })], at)).toBe(2)
    // foot, half way up, the foot of the next corner, its half way
    expect([...into.position.slice(0, 12)]).toEqual([0, 0, 0, 0, 0, 50, 1, 1, 10, 1, 1, 30])
    expect([into.tint[3], into.tint[7], into.tint[16 + 3], into.tint[16 + 7]]).toEqual([expect.closeTo(0.4, 6), expect.closeTo(0.1, 6), expect.closeTo(0.1, 6), 0])
  })
  it('keep their mesh too', () => {
    const part = new WallPart()
    part.fill([wall()], at)
    const geometry = part.mesh.geometry
    part.fill([wall({ color: '#00ff00' })], at)
    expect(part.mesh.geometry).toBe(geometry)
    expect(part.count).toBe(1)
  })
})

describe('the same shapes', () => {
  const shapes = (lat: number, alt = 100) => ({ lines: [line(2)].map((l) => ({ ...l, path: [{ lat, lng: 0, alt }, ...l.path.slice(1)] })) })
  it('are exactly the same, or within a centimeter and five of height', () => {
    expect(sameShapes(shapes(1), shapes(1))).toBe(true)
    expect(sameShapes(shapes(1), shapes(1 + 1e-9))).toBe(false)
    expect(sameShapes(shapes(1), shapes(1 + 0.5e-7), STILL_DEG, STILL_M)).toBe(true)
    expect(sameShapes(shapes(1), shapes(1 + 2e-7), STILL_DEG, STILL_M)).toBe(false)
    expect(sameShapes(shapes(1), shapes(1, 100.04), STILL_DEG, STILL_M)).toBe(true)
    expect(sameShapes(shapes(1), shapes(1, 100.1), STILL_DEG, STILL_M)).toBe(false)
  })
  it('differ in anything else, and in how many there are', () => {
    const one = shapes(1)
    expect(sameShapes(one, { lines: [{ ...one.lines[0]!, width: 3 }] }, STILL_DEG, STILL_M)).toBe(false)
    expect(sameShapes(one, { lines: [...one.lines, ...one.lines] }, STILL_DEG, STILL_M)).toBe(false)
    expect(sameShapes(one, undefined)).toBe(false)
    expect(sameShapes(undefined, undefined)).toBe(true)
    expect(sameShapes({ walls: [] }, {})).toBe(true)
    expect(sameShapes({ ...one, over: true }, one)).toBe(false)
  })
})

it('a long way is cut into pieces short enough to go round a globe, its heights with it', () => {
  const way = inSteps([{ lat: 0, lng: 0, alt: 0 }, { lat: 0, lng: 0.89, alt: 100 }])
  expect(way).toHaveLength(6)
  expect(way.at(-1)).toEqual({ lat: 0, lng: 0.89, alt: 100 })
  expect(way[2]!.lng).toBeCloseTo(0.356)
  expect(way[2]!.alt).toBeCloseTo(40)
  // a short one is as it was, and the longest has no more than 200 from one place to the next
  const short = [{ lat: 47, lng: 8 }, { lat: 47.01, lng: 8.01 }]
  expect(inSteps(short)).toEqual(short)
  expect(inSteps([{ lat: 0, lng: -170 }, { lat: 0, lng: 170 }])).toHaveLength(201)
})

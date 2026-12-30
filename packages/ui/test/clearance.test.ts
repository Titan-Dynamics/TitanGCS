import { describe, expect, it } from 'vitest'
import { clearOf, GAP, LEAST_RAIL, PAD, placeCorners, RAIL, type Parts } from '../src/fly/map/clearance.ts'

const room = { w: 1300, h: 800 }
const where = { x: 12, y: 734, w: 320, h: 54 }, credit = { x: 1040, y: 778, w: 200, h: 12 }
const radar = { x: 1056, y: 588, w: 184, h: 184 }, atTop = { ...radar, y: 56 }
const parts: Parts = { top: { h: 78, need: 420, strip: 36, line: { w: 376, h: 34 } }, rail: true, where, credit, radar }
const video = { w: 376, h: 282 }
const at = (x: number, y: number, size = video) => [{ x, y, ...size }]

describe('the map’s corners', () => {
  it('stay as they are with nothing over the map, or something that covers none of them', () => {
    expect(placeCorners(parts, [], room)).toBeUndefined()
    // beside the map, and not on it
    expect(placeCorners(parts, at(1300, 0), room)).toBeUndefined()
    const free = placeCorners(parts, at(420, 250), room)!
    expect([free.where, free.credit, free.radar]).toEqual([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }])
    expect(free.top).toEqual({ left: PAD, right: PAD, top: PAD })
    // under the mission's strip, as without it
    expect(free.rail).toEqual({ right: PAD, top: 56, bottom: PAD })
  })
  it('at the foot go over a video that covers them', () => {
    const left = placeCorners(parts, at(12, 506), room)!
    expect(where.y + left.where!.y + where.h).toBe(506 - GAP)
    expect(left.radar).toEqual({ x: 0, y: 0 })
    // at the other side: the credit and the radar over it, the radar clear of the credit too, and the zoom's bar ends over it
    const right = placeCorners(parts, at(912, 506), room)!
    const words = { ...credit, y: credit.y + right.credit!.y }, round = { ...radar, y: radar.y + right.radar!.y }
    expect(words.y + words.h).toBe(506 - GAP)
    expect(round.y + round.h).toBe(words.y - GAP)
    expect(right.where).toEqual({ x: 0, y: 0 })
    expect(right.rail).toEqual({ right: PAD, top: 56, bottom: 800 - 506 + GAP })
  })
  it('the radar goes over what covers it from the foot, and under it from the top', () => {
    const high = placeCorners({ ...parts, radar: atTop, radarTop: true }, at(912, 56), room)!
    expect(atTop.y + high.radar!.y).toBe(56 + 282 + GAP)
    const low = placeCorners({ ...parts, credit: undefined as never }, at(912, 506), room)!
    expect(radar.y + low.radar!.y + radar.h).toBe(506 - GAP)
  })
  it('the controls at the top go beside a video there, and under one that leaves no room for them', () => {
    expect(placeCorners(parts, at(0, 0), room)!.top).toEqual({ left: 376 + GAP, right: PAD, top: PAD })
    // at the right they stay where they are, and the strip ends before it
    expect(placeCorners(parts, at(924, 0), room)!.top).toEqual({ left: PAD, right: 1300 - 924 + GAP, top: PAD })
    expect(placeCorners(parts, at(100, 0, { w: 1100, h: 300 }), room)!.top).toEqual({ left: PAD, right: PAD, top: 300 + GAP })
  })
  it('the zoom’s bar is beside what covers all of the map’s side, and what is at the side goes with it', () => {
    const tall = placeCorners(parts, at(1000, 0, { w: 300, h: 800 }), room)!
    expect(tall.rail!.right).toBe(300 + GAP)
    expect(room.h - tall.rail!.top - tall.rail!.bottom).toBeGreaterThan(LEAST_RAIL)
    // no room over it or under it: to its side, and to the bar's
    expect(radar.x + tall.radar!.x + radar.w).toBeLessThanOrEqual(1000 - GAP - RAIL - GAP)
  })
  it('stay where they are when there is no room anywhere', () => {
    expect(clearOf(where, at(0, 0, room), room, 'up')).toEqual({ x: 0, y: 0 })
    expect(placeCorners(parts, at(0, 0, room), room)!.top).toEqual({ left: PAD, right: PAD, top: PAD })
  })
})

/**
 * The HUD, the gauges and the dashboard's tiles render and draw again only where what they show changes, and rest while out of
 * sight (hud/drawn.ts, hud/frames.ts, fly/gauges/model.ts, fly/dashboard/reading.ts and trend-line.ts).
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tileOf, type DashboardTile } from '@tgcs/core/dashboard/tiles.ts'
import { displayUnits, SI_UNITS } from '@tgcs/core/util/units.ts'
import { emptyHud, type HudData } from '../src/hud/data.ts'
import { every, hudKey, LastDrawn } from '../src/hud/drawn.ts'
import { Frames } from '../src/hud/frames.ts'
import { HudEase } from '../src/hud/smooth.ts'
import { drawnKey, readingOf, type Gauge } from '../src/fly/gauges/model.ts'
import { shownKey, tileShows, tileValue } from '../src/fly/dashboard/reading.ts'
import { trendDrawn, TREND_STEP_MS, whileAway } from '../src/fly/dashboard/trend-line.ts'

afterEach(() => { vi.useRealTimers() })

describe('the last drawn', () => {
  const key = (n: number) => n.toFixed(1)
  it('is given again for a reading drawn the same, and gives way to one drawn otherwise', () => {
    const last = new LastDrawn<{ v: number }>(), by = (r: { v: number }) => key(r.v)
    const first = { v: 1.01 }
    expect(last.take(first, by)).toBe(first)
    expect(last.take({ v: 1.04 }, by)).toBe(first)
    const next = { v: 1.06 }
    expect(last.take(next, by)).toBe(next)
    expect(last.take(next, by)).toBe(next)
  })
  it('compares the last as it would be drawn now, where what it is drawn by has changed', () => {
    const last = new LastDrawn<number>(), meters = (n: number) => n.toFixed(0), feet = (n: number) => (n * 3.28084).toFixed(0)
    expect(last.take(10.2, meters)).toBe(10.2)
    expect(last.take(10.4, meters)).toBe(10.2)
    // 10.2 m and 10.4 m are 33 ft and 34 ft: the new one is drawn
    expect(last.take(10.4, feet)).toBe(10.4)
  })
})

const flying = (more: Partial<HudData> = {}): HudData => ({ ...emptyHud, connected: true, roll: 10, pitch: 2, heading: 90, alt: 100, airspeed: 14, north: 5, east: 6, ...more })
describe('what the HUD draws', () => {
  it('is the same under a hundredth of a degree and a thousandth of a unit', () => {
    expect(hudKey(flying({ roll: 10.001, heading: 90.004, alt: 100.0001 }))).toBe(hudKey(flying()))
    expect(hudKey(flying({ north: 5.0004, airspeed: 14.0002 }))).toBe(hudKey(flying()))
  })
  it('changes with an angle that moves a pixel, any figure, a text or a flag', () => {
    const was = hudKey(flying())
    for (const more of [{ roll: 10.02 }, { pitch: 1.98 }, { heading: 90.01 }, { alt: 100.002 }, { north: 5.01 }, { mode: 'RTL' }, { armed: true }, { message: 'PreArm: Compass not calibrated' }, { vibe: [0, 0, 1] as [number, number, number] }, { items: [{ label: 'x', value: '1' }] }])
      expect(hudKey(flying(more)), JSON.stringify(more)).not.toBe(was)
    // home not set yet is not a place at 0
    expect(hudKey(flying({ north: NaN }))).not.toBe(hudKey(flying({ north: 0 })))
  })
})

describe('the HUD rests out of sight', () => {
  /** frames that come when they are run */
  const frames = () => {
    const asked = new Map<number, () => void>()
    let id = 0
    const draw = vi.fn()
    const loop = new Frames(draw, (f) => { asked.set(++id, f); return id }, (n) => { asked.delete(n) })
    const run = () => { const all = [...asked.values()]; asked.clear(); for (const f of all) f() }
    return { loop, draw, asked, run }
  }
  it('draws once a frame however often it is asked', () => {
    const { loop, draw, asked, run } = frames()
    loop.request()
    loop.request()
    expect(asked.size).toBe(1)
    run()
    expect(draw).toHaveBeenCalledTimes(1)
    loop.request()
    run()
    expect(draw).toHaveBeenCalledTimes(2)
  })
  it('asks for no frame while it rests, and draws at once when it is back', () => {
    const { loop, draw, asked, run } = frames()
    loop.request()
    loop.rest(true)
    expect(asked.size).toBe(0)
    loop.request()
    loop.now()
    run()
    expect(draw).not.toHaveBeenCalled()
    loop.rest(false)
    expect(draw).toHaveBeenCalledTimes(1)
    // a new size is drawn at once, in place of the frame asked for
    loop.request()
    loop.now()
    expect([draw.mock.calls.length, asked.size]).toEqual([2, 0])
    loop.stop()
    loop.request()
    expect(asked.size).toBe(0)
  })
  it('starts where the vehicle is when it is back, not on its way from where it was', () => {
    const ease = new HudEase()
    ease.update(flying({ roll: 0 }), 0, 'a')
    expect(ease.update(flying({ roll: 30 }), 10, 'a').data.roll).toBeLessThan(30)
    ease.reset()
    expect(ease.update(flying({ roll: 30 }), 5000, 'a')).toMatchObject({ data: { roll: 30 }, moving: false })
  })
})

describe('what the gauges draw', () => {
  const four: Gauge[] = [{ kind: 'speed' }, { kind: 'altitude' }, { kind: 'climb' }, { kind: 'heading' }]
  const key = (v: Record<string, unknown> | undefined, units = SI_UNITS) => drawnKey(four.map((g) => readingOf(g, v, units, 60)))
  const still = { airspeed: 12, groundspeed: 11, verticalspeed: 0.5, alt: 120, targetalt: 150, yaw: 45, nav_bearing: 50 }
  it('writes their numbers as before', () => {
    expect(four.map((g) => readingOf(g, still, SI_UNITS, 60).text)).toEqual(['12', '120', '0.5', '45°'])
    expect(readingOf({ kind: 'climb' }, { verticalspeed: -0.01 }, SI_UNITS, 60).text).toBe('0.0')
    expect(readingOf({ kind: 'speed' }, undefined, SI_UNITS, 60).text).toBe('–')
    expect(readingOf({ kind: 'value', field: 'battery_remaining', min: 0, max: 100 }, { battery_remaining: 76.4 }, SI_UNITS, 60).text).toBe('76')
  })
  it('are the same for a change no hand or number shows', () => {
    expect(key({ ...still, alt: 120.0001, yaw: 45.00001 })).toBe(key(still))
  })
  it('change with a hand that turns, a number, the units or the vehicle gone', () => {
    const was = key(still)
    // the long hand turns 0.36° a meter
    expect(key({ ...still, alt: 120.1 })).not.toBe(was)
    expect(key({ ...still, airspeed: 12.6 })).not.toBe(was)
    expect(key(still, displayUnits({ altunits: 'Feet' }))).not.toBe(was)
    expect(key(undefined)).not.toBe(was)
  })
  it('are read again every so often, until that stops', () => {
    vi.useFakeTimers()
    const changed = vi.fn(), stop = every(50)(changed)
    vi.advanceTimersByTime(160)
    expect(changed).toHaveBeenCalledTimes(3)
    stop()
    vi.advanceTimersByTime(500)
    expect(changed).toHaveBeenCalledTimes(3)
  })
})

describe('what a tile draws', () => {
  const planner = { distance: 1, altitude: 1, speed: 1 }
  const shows = (tile: DashboardTile, raw: unknown, live = true) => tileShows(tile, tileValue(tile, new Map(), planner), raw, planner, live)
  const alt = tileOf('alt', { decimals: 1, bar: true, barFrom: 0, barTo: 100, alert: 'Above', caution: 80, warning: 90 })
  it('is its text, its level and its bar', () => {
    expect(shows(alt, 50.04)).toMatchObject({ text: '50.0', level: 'normal', part: 0.5004 })
    expect(shows(alt, 85).level).toBe('caution')
    expect(shows(alt, 95, false).level).toBe('normal')
  })
  it('is the same for a reading drawn the same, and not for one drawn otherwise', () => {
    const key = (raw: number) => shownKey(shows(alt, raw))
    expect(key(50.0001)).toBe(key(50.0002))
    expect(key(50.0)).not.toBe(key(50.1))
    // past a level, with the same figures
    expect(shownKey(shows(tileOf('alt', { decimals: 0, alert: 'Above', caution: 80, warning: 90 }), 79.6))).not.toBe(shownKey(shows(tileOf('alt', { decimals: 0, alert: 'Above', caution: 80, warning: 90 }), 80.4)))
  })
})

describe('a trend', () => {
  it('is drawn the same for points under a tenth of a pixel apart', () => {
    const a = trendDrawn([[1, 10], [50.01, 20]], 40), b = trendDrawn([[1.02, 10], [50.04, 20.03]], 40)
    expect(a).toEqual({ line: '1.0,10.0 50.0,20.0', area: '1.0,10.0 50.0,20.0 50.0,40 1.0,40', dot: [50, 20] })
    expect(b?.area).toBe(a?.area)
    expect(trendDrawn([[1, 10]], 40)).toBeUndefined()
  })
  it('out of sight goes on taking its readings, with one timer for all of them that stops with the last', () => {
    vi.useFakeTimers()
    const spy = vi.spyOn(globalThis, 'setInterval')
    const a = vi.fn(), b = vi.fn()
    const offA = whileAway(a), offB = whileAway(b)
    vi.advanceTimersByTime(TREND_STEP_MS * 2)
    expect([a.mock.calls.length, b.mock.calls.length, spy.mock.calls.length]).toEqual([2, 2, 1])
    offA()
    vi.advanceTimersByTime(TREND_STEP_MS)
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([2, 3])
    offB()
    expect(vi.getTimerCount()).toBe(0)
    spy.mockRestore()
  })
})

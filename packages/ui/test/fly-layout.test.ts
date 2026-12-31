import { describe, expect, it } from 'vitest'
import { tileOf } from '@tgcs/core/dashboard/tiles.ts'
import {
  atFoot, asNamed, BAR, changeTo, closes, DASHBOARD, dockAt, docked, floatAt, gridSize, HUD, leaf, MAP, newTile, panelsOf, pictureIn, readLayout, remove, resetDashboard, resized, sameShape, setShare, snap, solve, split, STRIP, swapPanels, swapSides, TABS, targetAt, UNDER, withGrid, writeLayout,
  type Box, type Layout, type View,
} from '../src/fly/layout/model.ts'
import { classic, presetFor, presets } from '../src/fly/layout/presets.ts'
import { fromOneStrip, oneStrip } from '../src/fly/tab-arrangement.ts'

const room = { w: 1400, h: 850 }, narrow: View = { aspect: 4 / 3, shut: true }, free: View = { aspect: undefined, shut: true }
const box = (l: Layout, panel: string, view = narrow, size = room): Box => solve(l, size, view).boxes.get(panel)!
/** the docked panels and the bars cover the room, and none is over another */
const covers = (l: Layout, view: View, size = room) => {
  const s = solve(l, size, view), all = [...docked(l.dock).map((p) => s.boxes.get(p)!), ...s.bars.map((b) => b.box)]
  expect(all.reduce((sum, b) => sum + b.w * b.h, 0)).toBeCloseTo(size.w * size.h, 0)
  for (const b of all) expect(b.w > 0 && b.h > 0 && b.x >= 0 && b.y >= 0 && b.x + b.w <= size.w && b.y + b.h <= size.h).toBe(true)
}

describe('where the panels are', () => {
  it('the classic layout is the two columns there were: the HUD of its shape over the tabs, the map over its strip', () => {
    const hud = box(classic, HUD), map = box(classic, MAP), strip = box(classic, UNDER)
    expect(hud.w / hud.h).toBeCloseTo(4 / 3, 1)
    expect(hud.w).toBeCloseTo((room.w - BAR) / 2, -1)
    expect([strip.h, map.h]).toEqual([STRIP, room.h - STRIP - BAR])
    expect(box(classic, UNDER, { ...narrow, shut: false }).h).toBe((room.h - BAR + STRIP) / 2)
  })
  it('every layout there is fills any window, whatever the HUD’s shape and with the tabs open or closed', () => {
    for (const { layout } of presets) for (const aspect of [4 / 3, 16 / 9, undefined]) for (const shut of [true, false]) for (const size of [room, { w: 900, h: 560 }, { w: 2560, h: 1300 }]) covers(layout, { aspect, shut: shut && closes(layout) }, size)
  })
  it('the tabs under the HUD keep a part of the height, however wide its column is made', () => {
    for (const view of [narrow, free, { aspect: 16 / 9, shut: true }]) {
      const wide = setShare(classic, '', 0.95), { h } = box(wide, TABS, view)
      expect(h / room.h).toBeGreaterThan(0.14)
    }
  })
  it('a floating panel is all in sight in a window that got smaller, and keeps to its corner', () => {
    const l = floatAt(classic, HUD, { x: 1000, y: 580, w: 380, h: 260 }, room), b = box(l, HUD, free), small = box(l, HUD, free, { w: 700, h: 400 })
    expect([room.w - b.x - b.w, room.h - b.y - b.h]).toEqual([20, 10])
    expect([700 - small.x - small.w, 400 - small.y - small.h]).toEqual([20, 10])
    const tiny = box(l, HUD, free, { w: 300, h: 200 })
    expect(tiny.x >= 0 && tiny.y >= 0 && tiny.x + tiny.w <= 300 && tiny.y + tiny.h <= 200).toBe(true)
  })
})

describe('what floats at the foot of the screen', () => {
  const l: Layout = { dock: split('down', MAP, UNDER), tiles: {}, floats: [{ panel: HUD, ax: -1, ay: -1, x: 12, y: 100, w: 340, h: 255 }, { panel: DASHBOARD, ax: 0, ay: 1, x: 0, y: STRIP + BAR + 12, w: 620, h: 220 }] }, open = { ...narrow, shut: false }
  it('goes up with the tabs there as they open, and the rest stays', () => {
    const tabs = box(l, UNDER, open), dash = box(l, DASHBOARD, open), map = box(l, MAP), shut = box(l, DASHBOARD)
    expect(map.y + map.h - shut.y - shut.h).toBe(12)
    expect(dash.y + dash.h).toBeLessThanOrEqual(tabs.y)
    expect(box(l, DASHBOARD).y - dash.y).toBe(tabs.h - STRIP)
    expect(box(l, HUD, open)).toEqual(box(l, HUD))
    // with no more room over it, it is at the top
    expect(box(l, DASHBOARD, open, { w: 900, h: 420 }).y).toBe(0)
  })
})

describe('what an edit does', () => {
  it('a bar’s two sides change places as a whole, each as large as it was', () => {
    const l = swapSides(classic, '')
    expect(docked(l.dock)).toEqual([MAP, UNDER, HUD, TABS])
    expect(box(l, HUD).w).toBeCloseTo(box(classic, HUD).w, -1)
    expect(box(l, HUD).x).toBeGreaterThan(box(l, MAP).x)
    expect(sameShape(l, presets.find((p) => p.id === 'mirrored')!.layout)).toBe(true)
    expect(sameShape(swapSides(l, ''), classic)).toBe(true)
  })
  it('a panel that goes leaves its room to what is beside it, and the last one leaves none', () => {
    const l = remove(classic, HUD)
    expect(docked(l.dock)).toEqual([TABS, MAP, UNDER])
    expect(box(l, TABS).h).toBe(room.h)
    expect(remove({ dock: leaf(MAP), floats: [], tiles: {} }, MAP).dock).toBeNull()
  })
  it('it is docked beside another, and floats, and is there once', () => {
    const beside = dockAt(classic, HUD, 'right', MAP), floats = floatAt(beside, HUD, { x: 10, y: 10, w: 300, h: 200 }, room)
    for (const l of [beside, floats]) expect(panelsOf(l).filter((p) => p === HUD)).toHaveLength(1)
    expect(box(beside, HUD).x).toBeGreaterThan(box(beside, MAP).x)
    expect(docked(dockAt(floats, HUD, 'left').dock)[0]).toBe(HUD)
  })
  it('the HUD that floats over the map and the map change places', () => {
    const l = presets.find((p) => p.id === 'map')!.layout, s = swapPanels(l, HUD, MAP)
    expect(docked(s.dock)).toEqual([HUD])
    expect(s.floats.some((f) => f.panel === MAP)).toBe(true)
    expect(sameShape(swapPanels(s, HUD, MAP), l)).toBe(true)
  })
  it('the map is no smaller than it starts as in the place of a small video, which has its own size again after', () => {
    const small = floatAt(presets.find((p) => p.id === 'map')!.layout, HUD, { x: 40, y: 60, w: 300, h: 225 }, room), was = box(small, HUD)
    const kept = (l: typeof small) => readLayout(writeLayout(l))!, swapped = kept(swapPanels(small, HUD, MAP))
    expect(box(swapped, MAP)).toMatchObject({ w: 460, h: 320 })
    expect(box(kept(swapPanels(swapped, HUD, MAP)), HUD)).toEqual(was)
  })
  it('one that is let go stays where it was put, closed or not', () => {
    for (const at of [{ x: 40, y: 60, w: 400, h: 300 }, { x: 500, y: 270, w: 400, h: 300 }, { x: 980, y: 530, w: 400, h: 300 }]) {
      expect(box(floatAt(classic, UNDER, at, room), UNDER, { ...free, shut: false })).toEqual(at)
      const l = floatAt(classic, UNDER, at, room), strip = box(l, UNDER, free), moved = { ...strip, x: strip.x + 5, y: strip.y - 5 }
      const next = floatAt(l, UNDER, moved, room, true)
      expect(box(next, UNDER, free)).toEqual(moved)
      expect(box(next, UNDER, { ...free, shut: false }).h).toBe(300)
    }
  })
  it('the tabs under the map close only where that makes room for something', () => {
    expect([closes(classic), atFoot(classic)]).toEqual([true, true])
    expect(closes({ dock: split('across', MAP, UNDER), floats: [], tiles: {} })).toBe(false)
    expect(closes({ dock: leaf(UNDER), floats: [], tiles: {} })).toBe(false)
    expect(atFoot(floatAt(classic, UNDER, { x: 0, y: 0, w: 400, h: 300 }, room))).toBe(false)
  })
})

describe('the dashboard’s columns and rows', () => {
  const eight = { columns: 8, rows: 1 }, bar = presets.find((p) => p.id === 'bar')!.layout
  it('one row along the bottom is as high as it needs, in any window', () => {
    for (const size of [room, { w: 1000, h: 600 }, { w: 2560, h: 1300 }]) {
      const b = box(bar, DASHBOARD, narrow, size)
      expect([b.x, b.w, b.h, b.y + b.h]).toEqual([0, size.w, gridSize(eight).h, size.h])
    }
  })
  it('a docked one gets the height of its rows, and a floating one their size where it is', () => {
    const under = dockAt(classic, DASHBOARD, 'bottom'), low = withGrid(under, eight), two = withGrid(low, { columns: 8, rows: 2 })
    expect([box(low, DASHBOARD).h, box(two, DASHBOARD).h]).toEqual([gridSize(eight).h, gridSize({ columns: 8, rows: 2 }).h])
    const top = withGrid(dockAt(classic, DASHBOARD, 'top'), eight)
    expect([box(top, DASHBOARD).y, box(top, DASHBOARD).h]).toEqual([0, gridSize(eight).h])
    const over = withGrid(floatAt(classic, DASHBOARD, { x: 400, y: 600, w: 460, h: 240 }, room), eight), b = box(over, DASHBOARD)
    expect([b.w, b.h, room.h - b.y - b.h]).toEqual([gridSize(eight).w, gridSize(eight).h, 10])
  })
  it('changes no other panel where it is a tab, and by its room again it is as it was', () => {
    const l = withGrid(classic, eight)
    expect(solve(l, room, narrow)).toEqual(solve(classic, room, narrow))
    expect(withGrid(l, undefined)).toEqual(classic)
    expect(sameShape(l, classic)).toBe(false)
  })
  it('a layout’s own take nothing from the person’s, which come back with one that has none', () => {
    const preset = (id: string, now: Layout) => presetFor(presets.find((p) => p.id === id)!, now)
    for (const mine of [{ columns: 4, rows: 4 }, undefined]) {
      const row = preset('map', withGrid(classic, mine))
      expect(row.grid).toEqual({ columns: 5, rows: 3 })
      // another count there is that layout's too, and so it is after a start and with another preset between
      const later = preset('bar', readLayout(writeLayout(withGrid(row, { columns: 9, rows: 1 })))!)
      expect(later.grid).toEqual(eight)
      expect(preset('widgets', later).grid).toEqual(mine)
      expect(preset('mirrored', later).grid).toEqual(mine)
      expect(preset('classic', later)).toEqual(withGrid(classic, mine))
      // under a name it has its own alone
      const named = asNamed(row)
      expect([named.grid, 'own' in named]).toEqual([{ columns: 5, rows: 3 }, false])
      expect(preset('classic', changeTo(named, later, false)).grid).toEqual(mine)
    }
  })
  it('is kept with the layout, within what there can be', () => {
    expect(readLayout(writeLayout(withGrid(classic, eight)))?.grid).toEqual(eight)
    const read = (grid: unknown) => readLayout({ dock: { panel: MAP }, grid })?.grid
    expect([read({ columns: 99, rows: 0 }), read({ columns: 'x', rows: 1 }), read(3)]).toEqual([{ columns: 12, rows: 1 }, undefined, undefined])
  })
})

describe('a drag', () => {
  const solved = solve(classic, room, narrow), at = (x: number, y: number, free = false) => targetAt({ x, y }, classic, solved, room, HUD, free), map = solved.boxes.get(MAP)!, mid = { x: map.x + map.w / 2, y: map.y + map.h / 2 }
  it('docks at the edges of the whole, beside a panel near its sides, and swaps in its middle; between them it floats', () => {
    expect(at(room.w + 30, 300)).toEqual({ kind: 'dock', side: 'right', beside: undefined })
    expect(at(map.x + 40, mid.y)).toEqual({ kind: 'dock', side: 'left', beside: MAP })
    expect(at(mid.x, mid.y)).toEqual({ kind: 'swap', with: MAP })
    expect(at(mid.x + 110, mid.y + 110)).toEqual({ kind: 'float' })
    expect(at(100, 100)).toEqual({ kind: 'stay' })
  })
  it('one that floats goes anywhere, and is docked at the edges of the whole alone', () => {
    expect(at(map.x + 40, mid.y, true)).toEqual({ kind: 'float' })
    expect(at(2, 300, true)).toEqual({ kind: 'dock', side: 'left', beside: undefined })
  })
  it('takes what floats to a line that is near', () => {
    const other = { x: 300, y: 300, w: 200, h: 100 }
    expect(snap({ x: 3, y: 100, w: 100, h: 50 }, [], room).box.x).toBe(0)
    expect(snap({ x: 505, y: 303, w: 100, h: 50 }, [other], room)).toEqual({ box: { x: 508, y: 300, w: 100, h: 50 }, guides: { x: [508], y: [300] } })
    expect(snap({ x: 650, y: 111, w: 101, h: 50 }, [], room).box.x + 50.5).toBe(700)
    expect(snap({ x: 700, y: 120, w: 96, h: 50 }, [{ x: 600, y: 300, w: 200, h: 50 }], room, { right: true }).box).toEqual({ x: 700, y: 120, w: 100, h: 50 })
  })
  it('makes one larger from any side, no smaller than it can be, and a HUD in its shape', () => {
    const b = { x: 100, y: 100, w: 200, h: 100 }, min = { w: 80, h: 40 }
    expect(resized(b, { left: true, top: true }, -50, 20, min, room)).toEqual({ x: 50, y: 120, w: 250, h: 80 })
    expect(resized(b, { left: true }, 500, 0, min, room)).toEqual({ x: 220, y: 100, w: 80, h: 100 })
    const hud = resized(b, { right: true, bottom: true }, 100, 0, min, room, 4 / 3)
    expect(hud.w / hud.h).toBeCloseTo(4 / 3)
  })
})

describe('as it is kept', () => {
  it('is read as it was written', () => {
    for (const { layout } of presets) expect(readLayout(writeLayout(layout))).toEqual(layout)
    const { layout, panel } = newTile(classic, tileOf('alt', { label: 'Height' })), l = floatAt(layout, panel, { x: 5, y: 5, w: 100, h: 60 }, room)
    expect(readLayout(writeLayout(l))?.tiles[panel]?.label).toBe('Height')
    expect(readLayout(writeLayout({ dock: null, floats: [], tiles: {} }))).toEqual({ dock: null, floats: [], tiles: {} })
  })
  it('is no layout where it can’t be read, and has no panel twice or that it doesn’t know', () => {
    for (const bad of ['', 'x', '[]', '3', '{}', '{"dock":{"panel":"nothing"}}', '{"dock":3}']) expect(readLayout(bad)).toBeUndefined()
    const l = readLayout({ dock: { dir: 'across', a: { panel: MAP }, b: { dir: 'down', a: { panel: MAP }, b: { panel: 'tile:9' } } }, floats: [{ panel: HUD, x: 1, y: 1, w: 1, h: 'a' }, { panel: HUD, x: 1, y: 1, w: 1, h: 1 }] })!
    expect(panelsOf(l)).toEqual([MAP, HUD])
    expect(l.floats[0]!.w).toBeGreaterThan(100)
  })
})

it('one strip has the tabs of both, and each side has its own again after it', () => {
  const sides = { hud: ['a', 'b'], map: ['c', 'd'] }
  expect(oneStrip(sides, 'map', undefined)).toEqual(['c', 'd', 'a', 'b'])
  expect(oneStrip(sides, 'map', 'b;c;gone;')).toEqual(['b', 'c', 'd', 'a'])
  expect(fromOneStrip(['b', 'd', 'c', 'e'], sides, 'map')).toEqual({ hud: ['b'], map: ['c', 'd', 'e'] })
})
it('Reset has the dashboard as its layout had it at first, whatever columns and rows, size and place it was given', () => {
  const all = presets.map((p) => p.layout), of = (id: string) => presets.find((p) => p.id === id)!.layout, six = { columns: 6, rows: 4 }
  for (const id of ['classic', 'bar', 'map', 'columns']) expect(resetDashboard(withGrid(of(id), six), all), id).toEqual(of(id))
  const moved = floatAt(withGrid(of('map'), six), DASHBOARD, { x: 20, y: 30, w: 900, h: 500 }, room)
  expect(box(resetDashboard(moved, all), DASHBOARD)).toEqual(box(of('map'), DASHBOARD))
  // one's own layout: no columns and rows, and the size it starts with
  const own = resetDashboard(withGrid(floatAt(classic, DASHBOARD, { x: 400, y: 300, w: 900, h: 500 }, room), six), all)
  expect(own.grid).toBeUndefined()
  expect(box(own, DASHBOARD)).toMatchObject({ w: 460, h: 240 })
})
it('the HUD is as large as its shape has room for, in the middle of its place', () => {
  const tall = { x: 600, y: 40, w: 800, h: 900 }, wide = { x: 0, y: 0, w: 2000, h: 600 }
  expect(pictureIn(tall, 4 / 3)).toEqual({ x: 600, y: 190, w: 800, h: 600 })
  expect(pictureIn(wide, 16 / 9)).toEqual({ x: 467, y: 0, w: 1067, h: 600 })
  // freeform it fills it, but for one that is wider than twice its height
  expect(pictureIn(tall, undefined)).toEqual(tall)
  expect(pictureIn(wide, undefined)).toEqual({ x: 400, y: 0, w: 1200, h: 600 })
})
it('the video of Widgets is as wide as the map’s controls until it is given another size', () => {
  const room = { w: 1400, h: 800 }, view = (controls?: number) => ({ aspect: 4 / 3, shut: true, controls })
  const layout = presets.find((p) => p.id === 'widgets')!.layout, at = (l: typeof layout, controls?: number) => solve(l, room, view(controls)).boxes.get('hud')!
  // before the map has said how wide they are, and as they change
  expect([at(layout).w, at(layout, 412).w, at(layout, 412).h, at(layout, 300).w]).toEqual([376, 412, 309, 300])
  // moved it still goes by them, also once it was kept; made larger it is as large as that
  const box = at(layout, 412), moved = readLayout(writeLayout(floatAt(layout, 'hud', { ...box, x: 500 }, room, false, true)))!
  expect(at(moved, 300).w).toBe(300)
  expect(at(floatAt(layout, 'hud', { ...box, w: 600, h: 450 }, room), 300).w).toBe(600)
})

/** ADSB's aircraft, drawn from outlines. map/airspace/aircraft.ts */
import { expect, it } from 'vitest'
import { AIRCRAFT, GRID } from '../src/map/airspace/aircraft.ts'
import { radarShapes } from '../src/map/airspace/radarShapes.ts'
import { sprite } from '../src/map/airspace/traffic.ts'

/** the corners of a path of straight lines; undefined for one with curves */
const corners = (d: string): [number, number][] | undefined =>
  /[^MLZ\d .-]/.test(d) ? undefined : d.replace(/[MZ]/g, '').split('L').map((p) => p.trim().split(' ').map(Number) as [number, number])

it('has an outline for every category, inside its grid', () => {
  // every category ADSB has, and one that isn't
  for (const c of ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'B0', 'B1', 'B2', 'B3', 'B4', 'B6', 'B7', 'C1', 'C2', 'C3', 'C4', 'C5', 'Z9']) expect(AIRCRAFT[sprite(c).name] ?? radarShapes.get(sprite(c).name), c).toBeDefined()
  for (const [name, a] of Object.entries(AIRCRAFT)) for (const d of a.body) for (const [x, y] of corners(d) ?? [])
    expect(x >= 0 && x <= GRID && y >= 0 && y <= GRID, `${name} ${x} ${y}`).toBe(true)
})
it('has every part going round clockwise on the screen, so that parts over each other fill as one', () => {
  for (const [name, a] of Object.entries(AIRCRAFT)) for (const d of a.body) {
    const c = corners(d)
    if (!c) continue
    // twice the area, more than nought clockwise where y is down
    const area = c.reduce((s, [x, y], i) => { const [u, v] = c[(i + 1) % c.length]!; return s + x * v - u * y }, 0)
    expect(area, name).toBeGreaterThan(0)
  }
})

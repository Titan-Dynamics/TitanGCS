import { describe, expect, it } from 'vitest'
import { added, blocks, mostLines } from '../src/sitl/output.ts'
import { addPlace, allPlaces, AT, checkName, firstPlace, flat, givenPlaces, headingTo, parsePlaces, placeAt, turned, type End } from '../src/sitl/locations.ts'

const field = { Name: 'Field', Lat: -27.5, Lng: 153.1, Heading: 90 }
describe('simulator locations: TP SITL.cs', () => {
  it('reads what TP keeps, and nothing from what is not a list of places', () => {
    expect(parsePlaces('[{"Name":"Field","Lat":-27.5,"Lng":153.1,"Heading":90},{"Name":"No heading","Lat":1,"Lng":2},{"Name":"Bad"},null,{"Name":"apollo xi field","Lat":1,"Lng":2},{"Name":"Mt.Si View Park","Lat":47.5,"Lng":-121.8}]'))
      .toEqual([field, { Name: 'No heading', Lat: 1, Lng: 2, Heading: 0 }])
    for (const bad of ['', '{', '{}', 'null', '3']) expect(parsePlaces(bad)).toEqual([])
  })
  it('a place of the same name, whatever its case, is replaced', () => {
    const list = addPlace([field, { ...field, Name: 'Other' }], { ...field, Name: 'FIELD', Lat: 1 })
    expect(list.map((p) => [p.Name, p.Lat])).toEqual([['Other', -27.5], ['FIELD', 1]])
  })
  it('ArduPilot’s places follow the person’s own, by name, and give way to one of the same name', () => {
    // Tools/autotest/locations.txt, but for Apollo XI, which is the first here
    expect(givenPlaces).toHaveLength(124)
    expect(givenPlaces.find((p) => p.Name === 'CMAC')).toEqual({ Name: 'CMAC', Lat: -35.363261, Lng: 149.16523, Heading: 353 })
    expect(givenPlaces.some((p) => /^apollo xi/i.test(p.Name))).toBe(false)
    const names = givenPlaces.map((p) => p.Name.toLowerCase())
    expect(names).toEqual([...names].sort())
    expect(new Set(names).size).toBe(names.length)
    for (const p of givenPlaces) expect(Math.abs(p.Lat) <= 90 && Math.abs(p.Lng) <= 180 && p.Heading >= 0 && p.Heading <= 360, p.Name).toBe(true)
    const all = allPlaces([field, { ...field, Name: 'cmac' }])
    expect(all.slice(0, 5).map((p) => p.Name)).toEqual(['Apollo XI Field', 'Mt.Si View Park', 'Markham Field', 'Field', 'cmac'])
    expect(all).toHaveLength(3 + 2 + 123)
    expect(all.filter((p) => p.Name.toLowerCase() === 'cmac')).toHaveLength(1)
  })
  it('the list shows the place home is at, the one chosen last before a nearer one, and none where home is far from them all', () => {
    const places = allPlaces([field, { ...field, Name: 'Its other end', Lat: field.Lat + 0.002 }])
    const home = (north: number) => ({ lat: field.Lat + north / 111_320, lng: field.Lng })
    expect(placeAt(places, home(0))?.Name).toBe('Field')
    // nearer the other end, which is 220 m on: the nearest, but for the one that was chosen while home is still at it
    expect(placeAt(places, home(150))?.Name).toBe('Its other end')
    expect(placeAt(places, home(150), 'Field')?.Name).toBe('Field')
    expect(placeAt(places, home(-(AT - 5)), 'Its other end')?.Name).toBe('Field')
    // home put somewhere else: it said Apollo XI Field, the first, wherever home was
    expect(placeAt(places, home(-(AT + 5)), 'Field')).toBeUndefined()
    expect(placeAt(places, { lat: 27.9881, lng: 86.925 }, firstPlace.Name)).toBeUndefined()
    expect(placeAt(places, { lat: firstPlace.Lat, lng: firstPlace.Lng })).toBe(firstPlace)
  })
  it('names', () => {
    expect(checkName('  ')).toMatch(/empty/)
    for (const name of [firstPlace.Name.toUpperCase(), 'mt.si view park']) expect(checkName(name)).toMatch(/overwrite/)
    expect(checkName('Field')).toBeUndefined()
  })
  it('the heading is the way from home to the handle, and never 360', () => {
    expect(([[0, -9], [9, 0], [0, 9], [-9, 0], [9, -9], [-0.01, -9]] as const).map(([right, down]) => headingTo(right, down))).toEqual([0, 90, 180, 270, 45, 0])
  })
  it('the arrow turns to another heading the short way round, and ends at that one', () => {
    expect([[90, 180], [350, 20], [20, 350], [0, 360]].map(([from, to]) => turned(from!, to!, 0.5))).toEqual([135, 365, 5, 0])
    expect(turned(350, 20, 1)).toBe(20)
  })
  it('on a map that is turned and tilted it is the way on the ground', () => {
    // east is up, and what goes up the screen is half as long
    const tilted: End = (h) => { const p = flat(100)(h - 90)!; return { x: p.x, y: p.y / 2 } }
    expect(([[0, -9], [9, 0], [0, 9], [9, -4.5]] as const).map(([right, down]) => headingTo(right, down, tilted))).toEqual([90, 180, 270, 135])
    // part of it behind the eye
    expect(headingTo(1, 9, (h) => (h > 90 && h < 270 ? undefined : flat(1)(h)))).toBe(90)
  })
})

describe('what the simulators print: TP SITL.Layout.cs', () => {
  it('joins what came since, by vehicle in the order of their numbers', () => {
    const one = added([], [{ vehicle: 10, lines: ['b'] }, { vehicle: 2, lines: ['a'] }])
    expect(added(one, [{ vehicle: 10, lines: ['c', ''] }, { vehicle: 1, lines: ['z'] }])).toEqual([{ vehicle: 1, first: 0, lines: ['z'] }, { vehicle: 2, first: 0, lines: ['a'] }, { vehicle: 10, first: 0, lines: ['b', 'c', ''] }])
  })
  it('keeps the last 3000 lines of each, and how many are gone', () => {
    const line = (i: number) => String(i), [p] = added(added([], [{ vehicle: 0, lines: Array.from({ length: mostLines }, (_, i) => line(i)) }]), [{ vehicle: 0, lines: ['3000', '3001'] }])
    expect([p!.first, p!.lines.length, p!.lines[0], p!.lines.at(-1)]).toEqual([2, 3000, '2', '3001'])
  })
  it('is drawn in blocks that stay where they are as lines come and go', () => {
    const from = (first: number, n: number) => blocks({ vehicle: 0, first, lines: Array.from({ length: n }, (_, i) => String(first + i)) }, 10).map((b) => [b.at, b.from, b.lines.length, b.lines[0]])
    expect(from(0, 25)).toEqual([[0, 0, 10, '0'], [10, 10, 10, '10'], [20, 20, 5, '20']])
    expect(from(13, 12)).toEqual([[10, 13, 7, '13'], [20, 20, 5, '20']])
    expect(from(0, 0)).toEqual([])
  })
})

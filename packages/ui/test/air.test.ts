/** The air over the ground, on the map and for a simulated vehicle's camera: as hazy as is set, or the weather's. */
import { describe, expect, it } from 'vitest'
import { airFor, eased, takenBy, hazeOf } from '../src/map/air.ts'
import { fogShare } from '../src/map/fog-layer.ts'

const weather = { visibility: 30_000, ground: 200, rain: 0 }
describe('the air', () => {
  it('is as thick as the haze that is set', () => {
    expect([0, 0.1, 1].map((h) => 1 / airFor(h).clear)).toEqual([50_000, 46_250, 12_500].map((v) => expect.closeTo(v, 3)))
  })
  it('is fog with all of the haze, and as before with a little', () => {
    const fogs = [0, 0.1, 0.2, 0.5, 0.8, 1].map((h) => airFor(h).fog)
    expect(fogs.slice(0, 2)).toEqual([0, 0])
    for (let i = 2; i < fogs.length; i++) expect(fogs[i]!).toBeGreaterThan(fogs[i - 1]!)
    // as thick as what the weather has where one sees a kilometer
    expect(fogs.at(-1)! / airFor(0, { ...weather, visibility: 1000 }).fog).toBeCloseTo(1, 0)
    expect(1 / fogs[3]!).toBeGreaterThan(3000)
  })
  it('is as it is set up to 10 %, and never so thick that nothing is seen', () => {
    expect([-5, 0, 5, 10].map(hazeOf)).toEqual([0, 0, 0.05, 0.1])
    expect(hazeOf(55)).toBeCloseTo(0.35)
    expect([100, 200].map(hazeOf)).toEqual([0.6, 0.6])
  })
  it('has the more fog the less far one sees, from the ground up', () => {
    expect(airFor(0, weather)).toMatchObject({ clear: airFor(0).clear, fog: 0, rain: 0, foot: 200 })
    const fogs = [Infinity, 10_000, 3000, 300, 0].map((visibility) => airFor(0, { ...weather, visibility }))
    expect(fogs[0]!.fog).toBe(0)
    for (let i = 1; i < fogs.length; i++) expect(fogs[i]!.fog).toBeGreaterThan(fogs[i - 1]!.fog)
    expect(Number.isFinite(fogs[4]!.fog)).toBe(true)
    // thick fog is a layer that hills stand out of
    expect(1 / fogs[3]!.thins).toBeCloseTo(300, 3)
    expect(1 / fogs[1]!.thins).toBeCloseTo(1500, 3)
  })
  it('does not count the rain twice', () => {
    const dry = airFor(0, { ...weather, visibility: 2000 }), wet = airFor(0, { ...weather, visibility: 2000, rain: 5 })
    expect(wet.rain).toBe(takenBy(5))
    expect(wet.fog + wet.rain).toBeCloseTo(dry.fog, 9)
  })
  it('changes over some seconds, and comes to an end', () => {
    const to = airFor(0, { ...weather, visibility: 500 })
    let is = airFor(0)
    expect(eased(undefined, to, 0)).toBe(to)
    expect(eased(is, to, 0.1).fog).toBeLessThan(to.fog * 0.1)
    for (let i = 0; i < 150; i++) is = eased(is, to, 0.1)
    expect(is).toBe(to)
  })
  it('leaves the map clear from above and from far up', () => {
    expect([[0, 100], [15, 100], [60, 8000]].map(([pitch, high]) => fogShare(pitch!, high!))).toEqual([0, 0, 0])
    expect(fogShare(60, 300)).toBe(1)
    expect(fogShare(30, 300)).toBeCloseTo(0.5, 5)
  })
})

import { describe, expect, it } from 'vitest'
import { distance, newpos } from '../src/mission/geodesy.ts'
import { clearanceColors, coverage, heightColors, heightRange, NO_HEIGHT, type ColorAt, type Ground, type Sight } from '../src/propagation/index.ts'

const home = { lat: -35.363261, lng: 149.16523, alt: 100 }
const flat: Ground = () => Promise.resolve(100)
const s: Sight = { home, altitude: 200, antenna: 2, range: 2000, clearance: 5 }

describe('RF coverage, as TP SightGen', () => {
  // newpos and distance take the earth's radius as 6378.1 and 6371 km, as TP's do: 2000 m are 1997.77
  it('reaches the whole range over flat ground, all around, and closes the outline', async () => {
    const { outline, missing } = await coverage(s, flat)
    expect(missing).toBe(false)
    expect(outline).toHaveLength(361)
    expect(outline.at(-1)).toEqual(outline[0])
    for (const p of outline) expect(distance(home, p)).toBeCloseTo(1997.77, 1)
    const east = newpos(home, 90, 2000)
    expect(outline[90]).toEqual({ lat: expect.closeTo(east.lat, 6), lng: expect.closeTo(east.lng, 6) })
  })
  it("ends where the Earth's curve hides the vehicle, and takes no more time for a longer range", async () => {
    const reach = async (altitude: number, range: number) => {
      let n = 0
      const { outline } = await coverage({ ...s, altitude, range }, () => { n++; return Promise.resolve(100) })
      return { n, far: distance(home, outline[90]!) }
    }
    // over an Earth of 4/3 of 6371 km: 5.8 km from 2 m up to where the ground hides, and 40.2 km from there to 95 m
    const near = await reach(200, 20_000), flat = await reach(200, 105_000)
    expect(near.far).toBeCloseTo(20_000 * (6371 / 6378.1), -1)
    expect(flat.far / 1000).toBeCloseTo(46, 0)
    // 995 m up, 130 km from there
    const { far } = await reach(1100, 1_000_000)
    expect(far).toBeGreaterThan(135_000)
    expect(far).toBeLessThan(136_000)
    for (const { n } of [flat, await reach(200, 1_000_000), await reach(100_000, 1_000_000)]) expect(n).toBeLessThan(near.n * 1.01)
  })
  it('ends where the ground comes within the clearance of the vehicle', async () => {
    // a wall to the east, 1000 m out, higher than the vehicle less its clearance
    const wall: Ground = (_, lng) => Promise.resolve(distance(home, { lat: home.lat, lng }) >= 1000 && lng > home.lng ? 196 : 100)
    const { outline } = await coverage(s, wall)
    expect(distance(home, outline[90]!)).toBeGreaterThan(985)
    expect(distance(home, outline[90]!)).toBeLessThan(1000)
    expect(distance(home, outline[270]!)).toBeCloseTo(1997.77, 1)
  })
  it('ends where a hill hides the vehicle, farther out the higher it is', async () => {
    // a ridge 20 m over home, 500 m out: the line over it, from 2 m, rises 18 m in 500 m
    const ridge: Ground = (lat, lng) => {
      const d = distance(home, { lat, lng })
      return Promise.resolve(d > 490 && d < 511 ? 120 : 100)
    }
    const reach = async (altitude: number) => distance(home, (await coverage({ ...s, altitude }, ridge)).outline[0]!)
    // seen while (altitude - clearance - 102) / d is no less than 18 / 500
    expect(await reach(140)).toBeGreaterThan((33 / 18) * 490 - 11)
    expect(await reach(140)).toBeLessThan((33 / 18) * 511)
    expect(await reach(160)).toBeGreaterThan(1400)
  })
  it("moves the vehicle by what terrain and home's altitude differ", async () => {
    // home says 100 m and the terrain 160 m: 70 m over home is 70 m over this ground
    const raised: Ground = () => Promise.resolve(160)
    expect(distance(home, (await coverage({ ...s, altitude: 170 }, raised)).outline[0]!)).toBeCloseTo(1997.77, 1)
    expect((await coverage({ ...s, altitude: 104 }, raised)).outline).toHaveLength(1)
  })
  it('takes a vehicle without an altitude as just in sight', async () => {
    expect(distance(home, (await coverage({ ...s, altitude: 0 }, flat)).outline[0]!)).toBeCloseTo(1997.77, 1)
  })
  it('stops at missing terrain and says so', async () => {
    const { outline, missing } = await coverage(s, (lat, lng) => Promise.resolve(distance(home, { lat, lng }) > 700 ? null : 100))
    expect(missing).toBe(true)
    expect(distance(home, outline[0]!)).toBeLessThan(701)
    expect(await coverage(s, () => Promise.resolve(null))).toEqual({ outline: [], missing: true })
  })
})

describe('terrain colors', () => {
  /** the color of a height, mixed as the map mixes it */
  const colorOf = (colors: readonly ColorAt[], h: number): number[] => {
    const parts = (c: string) => /\((.*)\)/.exec(c)![1]!.split(',').map(Number)
    const next = colors.findIndex(([at]) => at > h)
    if (next <= 0) return parts(next ? colors.at(-1)![1] : colors[0]![1])
    const [a, from] = colors[next - 1]!, [b, to] = colors[next]!, share = (h - a) / (b - a)
    return parts(from).map((v, i) => v + (parts(to)[i]! - v) * share)
  }
  const rising = (colors: readonly ColorAt[]) => colors.every(([h], i) => i === 0 || h > colors[i - 1]![0])
  it('is red on ground as high as the vehicle and clear where it is over it by the clearance', () => {
    const colors = clearanceColors(100, 5)
    expect(colorOf(colors, 100)).toEqual([255, 0, 0, 0.39])
    expect(colorOf(colors, 120)).toEqual([255, 0, 0, 0.39])
    expect(colorOf(colors, 95)).toEqual([255, 0, 255, 0.39])
    // half way, between cyan and green
    expect(colorOf(colors, 97.5)).toEqual([0, 255, expect.closeTo(127.5, 3), 0.39])
    for (const h of [94.9, 0, NO_HEIGHT]) expect(colorOf(colors, h)[3]).toBe(0)
  })
  it('goes from pink at the lowest to red at the highest, and leaves out what is beyond a band', () => {
    const heights = Float32Array.of(0, 250, 500, NaN)
    expect(heightRange(heights)).toEqual({ low: 0, high: 500 })
    const colors = heightColors(0, 500, false)
    // ground past what is in view near by has the last color of its side
    for (const h of [-400, 0]) expect(colorOf(colors, h)).toEqual([255, 0, 255, 0.39])
    for (const h of [500, 3000]) expect(colorOf(colors, h)).toEqual([255, 0, 0, 0.39])
    expect(colorOf(colors, NO_HEIGHT)[3]).toBe(0)
    expect([0, 250, 500].map((h) => colorOf(heightColors(100, 400, true), h)[3])).toEqual([0, 0.39, 0])
    expect(heightRange(Float32Array.of(NaN))).toBeUndefined()
  })
  it('has its heights in order on ground that is level, and with no clearance', () => {
    for (const colors of [heightColors(12, 12, false), heightColors(12, 12, true), clearanceColors(100, 0)]) expect(rising(colors)).toBe(true)
  })
})

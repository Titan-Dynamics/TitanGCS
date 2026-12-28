import { MercatorCoordinate } from 'maplibre-gl'
import { expect, it } from 'vitest'
import { ceilingAt, ceilingOf, HeldHeight, landAround, placeOf } from '../src/map/ceiling.ts'
import { DEFAULT_BASE } from '../src/map/weather.ts'
import { fieldIn } from '../src/map/wind.ts'

const W = 36, H = 19, grid = { width: W, height: H, north: 90, west: 0, step: 10 }
/** ground at 500 m; clouds at 7000 m in the west, 1000 m from 180° on, and none north of 60° */
const made = () => ceilingOf(
  { ...grid, values: Float32Array.from({ length: W * H }, (_, i) => (i < 4 * W ? 19999.9 : i % W < 18 ? 7000 : 1000)) },
  { ...grid, values: new Float32Array(W * H).fill(500) })

it('finds the ceiling in the index, and not a mean over some hours', () => {
  const index = '1:0:d=1:HGT:cloud ceiling:0-6 hour ave fcst:\n2:100:d=1:HGT:cloud ceiling:6 hour fcst:\n3:300:d=1:HGT:surface:6 hour fcst:\n'
  expect(fieldIn(index, 'HGT', 'cloud ceiling')).toEqual([100, 299])
  expect(fieldIn(index, 'HGT', 'surface')).toBeUndefined() // its end isn't known
  expect(fieldIn('<html></html>', 'HGT', 'surface')).toBeUndefined()
})

it('has the clouds over the ground, by a ceiling over the sea', () => {
  const map = made()
  expect(ceilingAt(map, 0, 90)).toEqual({ base: 6500, ground: 500 })
  expect(ceilingAt(map, 0, -90)).toEqual({ base: 500, ground: 500 })
  expect(ceilingAt(map, 80, 90)).toEqual({ base: undefined, ground: 500 })
  // a gap between clouds has those beside it, also over the seam of the map
  map.heights[9 * W] = NaN
  expect(ceilingAt(map, 0, -1).base).toBe(500)
  expect(() => ceilingOf({ ...grid, step: 5, values: map.heights }, { ...grid, step: 5, values: map.ground })).toThrow(RangeError)
})

it('keeps the clouds where they are while the map goes to and fro over the edge of two cells', () => {
  const map = made(), held = new HeldHeight(), field = {}
  const at = (lng: number, lat = 0, ceiling: typeof map | undefined = map, row?: { base: number; ground: number }, ground?: number) => {
    const { x, y } = MercatorCoordinate.fromLngLat([lng, lat])
    return held.at(x, y, ceiling, field, () => row, () => ground)
  }
  expect([174.99, 175.01, 174.98, 175.02].map((lng) => at(lng).base)).toEqual([6500, 6500, 6500, 6500])
  expect(at(178).base).toBe(500)
  // no ceiling: by the forecast, or as usual over the model's ground
  expect(at(90, 80, map, { base: 3000, ground: 9 })).toEqual({ base: 3000, ground: 500 })
  expect(at(120, 80)).toEqual({ base: DEFAULT_BASE, ground: 500 })
})

it('has the clouds as high as over the vehicle while the map is moved away from it', () => {
  const at = (lng: number, lat = 47) => MercatorCoordinate.fromLngLat([lng, lat]), vehicle = at(23.7)
  expect(placeOf(at(23.7), vehicle)).toBe(vehicle)
  expect(placeOf(at(25.5), vehicle)).toBe(vehicle) // 137 km
  const far = at(-122)
  expect(placeOf(far, vehicle)).toBe(far)
  expect(placeOf(far, undefined)).toBe(far)
  // over the seam of the map it is no way at all
  const west = at(179.9)
  expect(placeOf(at(-179.9), west)).toBe(west)
})

it('without any data keeps to the ground where it was first known, and not to every hill', () => {
  const held = new HeldHeight(), at = (lng: number, ground: number | undefined) => {
    const { x, y } = MercatorCoordinate.fromLngLat([lng, 47])
    return held.at(x, y, undefined, undefined, () => undefined, () => ground).ground
  }
  expect([at(8, undefined), at(8, 150), at(9, 900)]).toEqual([0, 150, 900])
})

it('has low clouds over the real ground where that is higher than the model’s, by the ground around and not by one hill', () => {
  const { x, y } = MercatorCoordinate.fromLngLat([-90, 0]), held = new HeldHeight(), map = made()
  const over = (land: number | undefined) => held.at(x, y, map, undefined, () => undefined, () => land)
  expect(over(undefined)).toEqual({ base: 500, ground: 500 })
  expect(over(560)).toEqual({ base: 500, ground: 560 })
  expect(new HeldHeight().at(x, y, map, undefined, () => undefined, () => 100)).toEqual({ base: 500, ground: 500 })
  // asked at the place that is held, also as the map moves
  const asked: number[] = []
  for (const lng of [-90, -89.9]) { const m = MercatorCoordinate.fromLngLat([lng, 0]); held.at(m.x, m.y, map, undefined, () => undefined, (_, l) => { asked.push(Math.round(l * 100) / 100); return 560 }) }
  expect(asked).toEqual([-90, -90])
  expect(landAround(47, 8, ({ lat }) => (lat > 47.09 ? 3000 : 180))).toBe(180)
  expect(landAround(47, 8, () => undefined)).toBeUndefined()
})

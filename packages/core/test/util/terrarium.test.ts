import { describe, expect, it } from 'vitest'
import { TERRARIUM_SIDE, terrariumHeights } from '../../src/util/terrarium.ts'

const N = TERRARIUM_SIDE
/** a tile's pixels, `height(column, row)` in meters */
const pixels = (height: (x: number, y: number) => number): Uint8Array => {
  const out = new Uint8Array(N * N * 3)
  for (let i = 0; i < N * N; i++) {
    const v = height(i % N, Math.floor(i / N)) + 32_768
    out.set([Math.floor(v / 256), Math.floor(v) % 256, Math.floor((v % 1) * 256)], i * 3)
  }
  return out
}
const read = (height: (x: number, y: number) => number, zoom: number) => {
  const h = terrariumHeights(pixels(height), 3, zoom)
  return (x: number, y: number) => h[y * N + x]!
}
describe('the heights of Mapzen’s tiles', () => {
  // from tiles of zoom 11 and 12 of a shore, where the finer ones have the sea
  const eleven = [[0.4, -0.8, -5, -7, -2], [0.4, -0.6, 71, -29, -7], [0.2, -0.1, 203, -55, -10], [-0.5, 0.7, 326, -69, -6], [-1.3, 1.6, 326, -49, 29.8]]
  const twelve = [[1.1, 19.1, 34.8, 38.6, 40.4], [0, 2.4, 9.5, 10.4, 13.2], [0, 0, 76, 1, 0], [0, 0, 76, -11, 0], [0, 0, 19, -36, -4]]
  const on = (patch: number[][]) => (x: number, y: number) => patch[y - 100]?.[x - 100] ?? (y < 100 ? patch[0]![Math.min(4, Math.max(0, x - 100))]! : -1)
  it('have no false peaks by the shore in the coarse ones', () => {
    for (const [patch, zoom] of [[eleven, 11], [twelve, 12]] as const) {
      const at = read(on(patch), zoom), all = [98, 99, 100, 101, 102, 103, 104, 105, 106].flatMap((y) => [100, 101, 102, 103, 104].map((x) => at(x, y)))
      expect(Math.max(...all)).toBeLessThan(45)
    }
    expect(read(on(twelve), 12)(102, 102)).toBeLessThan(5)
  })
  it('are as they are in the fine ones, but for a hole, which has the height about it', () => {
    expect(read(on(twelve), 13)(102, 102)).toBe(76)
    expect(read((x, y) => (x === 50 && y === 50 ? -32_768 : 40), 14)(50, 50)).toBe(40)
    expect(read(() => -32_768, 14)(50, 50)).toBeNaN()
  })
  it('keep a slope, a ridge and a cliff over the sea', () => {
    // 38 m a pixel at zoom 12: a slope of 45 degrees, a ridge of 30 and a cliff of 90 m
    const slope = read((x) => x * 38, 12), ridge = read((x) => 3000 - Math.abs(x - 100) * 22, 12), cliff = read((x) => (x < 100 ? 90 : 0), 12)
    expect([slope(0, 9), slope(100, 9), slope(255, 9)]).toEqual([0, 3800, 9690])
    expect([ridge(99, 9), ridge(100, 9), ridge(101, 9)]).toEqual([2978, 3000, 2978])
    expect([cliff(98, 9), cliff(99, 9), cliff(100, 9)]).toEqual([90, 90, 0])
  })
})
it('takes out just what lies too far from the middle one of those about it: by counting, as sorting them took a tenth of a second a tile', () => {
  let seed = 7
  const random = () => (seed = (seed * 16_807) % 2_147_483_647) / 2_147_483_647, N = TERRARIUM_SIDE
  for (const [zoom, land] of [[8, 900], [12, 900], [11, 0], [9, -30]] as const) {
    // mountains with peaks that are none, and holes; at `land` a shore
    const put = Float32Array.from({ length: N * N }, (_, i) => {
      const v = land + 700 * Math.sin((i % N) / 9) * Math.cos(i / N / 13) + 60 * random()
      return Math.round((random() < 0.01 ? v + 5000 * random() : land < 900 && v < 0 ? 0 : v) * 256) / 256
    })
    const holes = land === 0 ? new Set(Array.from({ length: 300 }, () => Math.floor(random() * N * N))) : new Set<number>()
    const got = terrariumHeights(pixels((x, y) => (holes.has(y * N + x) ? -20_000 : put[y * N + x]!)), 3, zoom), wide = 40_075_016.68 / 2 ** zoom / N
    let taken = 0
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const v = holes.has(y * N + x) ? undefined : put[y * N + x]!, about: number[] = [], next = [[-1, 0], [1, 0], [0, -1], [0, 1]].map(([a, b]) => [Math.min(N - 1, Math.max(0, x + a!)), Math.min(N - 1, Math.max(0, y + b!))] as const).map(([a, b]) => (holes.has(b * N + a) ? -20_000 : put[b * N + a]!))
      for (let q = Math.max(0, y - 2); q <= Math.min(N - 1, y + 2); q++) for (let p = Math.max(0, x - 2); p <= Math.min(N - 1, x + 2); p++) if (!holes.has(q * N + p)) about.push(put[q * N + p]!)
      const middle = about.sort((a, b) => a - b)[about.length >> 1]!, over = about[0]! <= 0.5 ? Math.min(10, wide) : wide
      const near = v !== undefined && v - Math.min(v, ...next) <= 10 && Math.max(v, ...next) - v <= wide
      const want = v === undefined || (!near && (v - middle > over || middle - v > wide)) ? middle : v
      if (want !== v) taken++
      if (got[y * N + x] !== want) throw new Error(`zoom ${zoom}, ${x} ${y}: ${got[y * N + x]} and not ${want}`)
    }
    expect(taken).toBeGreaterThan(100)
  }
})

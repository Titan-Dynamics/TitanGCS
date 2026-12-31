import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { encode } from 'fast-png'
import { describe, expect, it } from 'vitest'
import { Elevation } from '../src/elevation/elevation.ts'
import { sight, terrainGrid } from '../src/elevation/grid.ts'
import { parseHeader } from '../src/elevation/dted.ts'
import { ascName, cellName, parseAsc, parseHgt, sampleAsc, sampleGrid, SRTM1_URL, SRTM3_URL } from '../src/elevation/srtm.ts'
import { mercatorX, mercatorY, tileBounds } from '@tgcs/core/util/mercator.ts'
import { ZipWriter } from '../src/zip.ts'
import { fakeFetch, hostWith, noFetch, put, tempDir } from './helpers.ts'
import { readFileSync } from 'node:fs'

/** An .hgt of 1201 x 1201, `height(column from the west, row from the north)`. */
function hgt(height: (x: number, y: number) => number): Buffer {
  const b = Buffer.alloc(1201 * 1201 * 2)
  for (let y = 0; y < 1201; y++) for (let x = 0; x < 1201; x++) b.writeInt16BE(height(x, y), (y * 1201 + x) * 2)
  return b
}
const service = (dir: string, fetch: typeof globalThis.fetch = noFetch, o = {}) => new Elevation(dir, fetch, new AbortController().signal, { gap: 0, ...o })

describe('SRTM', () => {
  it('names a cell by its south-west corner', () => {
    expect(cellName(34.17, -118.48)).toBe('N34W119.hgt')
    expect(cellName(-35.36, 149.16)).toBe('S36E149.hgt')
    expect(cellName(0, 0)).toBe('N00E000.hgt')
    expect(cellName(-0.5, -0.5)).toBe('S01W001.hgt')
    expect(cellName(NaN, 0)).toBeUndefined()
    expect(ascName(-35.36, 149.16)).toBe('srtm_66_20.asc')
  })
  it('interpolates between the four nearest heights', () => {
    // 10 m a column eastward, 1 m a row southward
    const g = parseHgt(hgt((x, y) => x * 10 + y))!
    // the south-west corner: column 0, the last row
    expect(sampleGrid(g, 10, 20)).toBe(1200)
    // column 0.5 from the west, 0.25 from the south: 5 + 1199.75
    expect(sampleGrid(g, 10 + 0.25 / 1200, 20 + 0.5 / 1200)).toBeCloseTo(1204.75, 6)
    // column 600, row 600 from the north
    expect(sampleGrid(g, 10.5, 20.5)).toBeCloseTo(6600, 6)
    // the north-east corner of the cell's own data
    expect(sampleGrid(g, 11 - 1e-9, 21 - 1e-9)).toBeCloseTo(12_000, 3)
  })
  it('works the four corners out by hand', () => {
    const h: Record<string, number> = { '0,1199': 100, '1,1199': 200, '0,1200': 10, '1,1200': 30 }
    const g = parseHgt(hgt((x, y) => h[`${x},${y}`] ?? 0))!
    // a quarter east and a half north: south 10 + 20/4 = 15, north 100 + 100/4 = 125, between them 70
    expect(sampleGrid(g, 0.5 / 1200, 0.25 / 1200)).toBeCloseTo(70, 9)
  })
  it('gives nothing where a height that counts is missing', () => {
    const g = parseHgt(hgt((x, y) => (x === 1 && y === 1200 ? -32768 : 50)))!
    expect(sampleGrid(g, 0.5 / 1200, 0.5 / 1200)).toBeNull()
    // on column 0 exactly the missing one has no weight
    expect(sampleGrid(g, 0.5 / 1200, 0)).toBe(50)
    expect(parseHgt(Buffer.alloc(1000))).toBeUndefined()
  })
  it('reads a five-degree ASCII grid without interpolating', () => {
    const g = parseAsc('ncols 5\nnrows 5\nxllcorner 145\nyllcorner -40\ncellsize 1\nNODATA_value -9999\n' +
      Array.from({ length: 5 }, (_, r) => Array.from({ length: 5 }, (_, c) => (r === 4 && c === 4 ? -9999 : r * 10 + c)).join(' ') + ' ').join('\n'))!
    // row 5 - 2, column 1
    expect(sampleAsc(g, -37.5, 146.5)).toBe(31)
    expect(sampleAsc(g, -38.5, 149.5)).toBeNull()
    expect(sampleAsc(g, -39.5, 146.5)).toBeNull()
  })
  it('reads a cell once for many points', async () => {
    const dir = tempDir()
    const file = put(join(dir, 'N10E020.hgt'), hgt((x) => x))
    const e = service(dir)
    expect(await e.at([{ lat: 10.5, lng: 20.5 }, { lat: 10.5, lng: 20.25 }])).toEqual([600, 300])
    writeFileSync(file, '')
    expect(await e.at([{ lat: 10.1, lng: 20.5 }])).toEqual([600])
  })
  it('drops the cells used longest ago', async () => {
    const dir = tempDir()
    for (const lng of ['020', '021', '022']) put(join(dir, `N10E${lng}.hgt`), hgt(() => Number(lng)))
    const e = service(dir, noFetch, { memory: 6_000_000 })
    for (const lng of [20.5, 21.5, 20.5, 22.5]) await e.at([{ lat: 10.5, lng }])
    expect(e.grids.keys).toEqual(['N10E020.hgt', 'N10E022.hgt'])
  })
})

it('SITL’s home is at the height of the ground there, and at 10 m where that isn’t known', async () => {
  const dataDir = tempDir()
  put(join(dataDir, 'srtm', 'N10E020.hgt'), hgt(() => 437))
  const { client } = hostWith(fakeFetch(() => new Response('', { status: 500 })).fetch, dataDir)
  expect(await client.call('sitl.homeAltitude', { lat: 10.5, lng: 20.5 })).toBe(437)
  expect(await client.call('sitl.homeAltitude', { lat: 45.5, lng: 20.5 })).toBe(10)
})

describe('SRTM downloads', () => {
  const cell = async (): Promise<Uint8Array<ArrayBuffer>> => {
    const file = join(tempDir(), 'c.zip')
    const zip = await ZipWriter.create(file)
    await zip.add('S36E149.hgt', hgt(() => 600), true)
    await zip.finish()
    return new Uint8Array(readFileSync(file))
  }
  const links = (...names: string[]) => new Response(names.map((n) => `<a href="${n}">${n}</a>`).join('\n'))
  it('reads a cell once for all the points that waited for it', async () => {
    const zip = await cell()
    const e = service(tempDir(), fakeFetch((url) => (url === SRTM1_URL ? links('S36E149.hgt.zip') : new Response(zip))).fetch)
    let read = 0
    const get = e.grids.get.bind(e.grids)
    e.grids.get = (key, load) => get(key, async () => {
      const g = await load()
      if (g && key === 'S36E149.hgt') read++
      return g
    })
    const heights = await Promise.all(Array.from({ length: 200 }, (_, i) => e.altitude(-35.5, 149.1 + i / 1000)))
    expect(heights.every((h) => h?.alt === 600)).toBe(true)
    expect(read).toBe(1)
  })
  it('looks in SRTM1, then in the SRTM3 folders, and unpacks the cell', async () => {
    const zip = await cell()
    const net = fakeFetch((url) => {
      if (url === SRTM1_URL) return links('../', 'N00E006.hgt.zip')
      if (url === SRTM3_URL) return links('../', 'Africa/', 'Australia/', 'Eurasia/')
      if (url.endsWith('/Australia/')) return links('S36E149.hgt.zip')
      return url.endsWith('.zip') ? new Response(zip) : links('N01E001.hgt.zip')
    })
    const dir = tempDir()
    const e = service(dir, net.fetch)
    const points = [{ lat: -35.36, lng: 149.16 }, { lat: -35.3, lng: 149.2 }]
    expect(await Promise.all([e.at(points), e.at(points)])).toEqual([[600, 600], [600, 600]])
    expect(net.urls).toEqual([SRTM1_URL, SRTM3_URL, `${SRTM3_URL}Africa/`, `${SRTM3_URL}Australia/`, `${SRTM3_URL}Australia/S36E149.hgt.zip`])
    // the zip goes; the lists stay for a week
    expect(readdirSync(dir).sort()).toEqual(['Africa', 'Australia', 'S36E149.hgt', 'SRTM1', 'SRTM3'])
  })
  it('takes a cell missing from complete lists for sea', async () => {
    const many = Array.from({ length: 4300 }, (_, i) => `X${i}.hgt.zip`)
    const net = fakeFetch((url) => url === SRTM3_URL ? links(...Array.from({ length: 8 }, (_, i) => `R${i}/`)) : links(...many))
    const e = service(tempDir(), net.fetch)
    expect(await e.altitude(0.5, 0.5)).toEqual({ alt: 0, source: 'Ocean' })
    const asked = net.urls.length
    expect(await e.at([{ lat: 0.1, lng: 0.1 }])).toEqual([0])
    expect(net.urls).toHaveLength(asked)
  })
  it('knows nothing when a list is short or the server is down, and waits before trying again', async () => {
    const short = fakeFetch((url) => (url === SRTM3_URL ? links('Africa/') : links('X.hgt.zip')))
    expect(await service(tempDir(), short.fetch).at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    const down = fakeFetch(() => new Response('', { status: 500 }))
    const e = service(tempDir(), down.fetch)
    expect(await e.at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    expect(await e.at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    expect(down.urls).toHaveLength(1)
  })
  it('downloads nothing when offline', async () => {
    const net = fakeFetch(() => links())
    const e = service(tempDir(), net.fetch)
    e.cacheOnly = true
    expect(await e.at([{ lat: 0.5, lng: 0.5 }])).toEqual([null])
    expect(net.urls).toEqual([])
    expect(existsSync('SRTM1')).toBe(false)
  })
})

describe('DTED', () => {
  /** columns x rows of heights over one degree, as signed magnitude */
  function dted(columns: number, rows: number, height: (x: number, y: number) => number | null): Buffer {
    const tenths = (n: number) => String(36_000 / (n - 1)).padStart(4, '0')
    const head = Buffer.alloc(3428, ' ')
    head.write(`UHL10200000E0100000N${tenths(columns)}${tenths(rows)}`.padEnd(47) + `${String(columns).padStart(4, '0')}${String(rows).padStart(4, '0')}0`, 'latin1')
    const body = Array.from({ length: columns }, (_, x) => {
      const r = Buffer.alloc(12 + rows * 2)
      r[0] = 0xaa
      r.writeUInt16BE(x, 4)
      for (let y = 0; y < rows; y++) {
        const h = height(x, y)
        r.writeUInt16BE(h === null ? 0xffff : h < 0 ? 0x8000 | -h : h, 8 + y * 2)
      }
      return r
    })
    return Buffer.concat([head, ...body])
  }
  it('reads the header', () => {
    expect(parseHeader('x', dted(11, 21, () => 0).toString('latin1', 0, 80))).toEqual({ path: 'x', west: 20, south: 10, columns: 11, rows: 21, dx: 0.1, dy: 0.05 })
    expect(parseHeader('x', 'VOL'.padEnd(80))).toBeUndefined()
  })
  it('interpolates, in grids that are not square, below sea level, and up to the edge', async () => {
    const dir = tempDir()
    put(join(dir, 'sub/n10.dt1'), dted(11, 21, (x, y) => x * 10 - y))
    const e = service(dir)
    // column 5, row 2; half way between columns 0 and 1 on row 20; the far corner
    const got = await e.at([{ lat: 10.1, lng: 20.5 }, { lat: 11, lng: 20.05 }, { lat: 11, lng: 21 }, { lat: 11, lng: 20 }])
    for (const [i, want] of [48, -15, 80, -20].entries()) expect(got[i]).toBeCloseTo(want, 6)
  })
  it('comes before SRTM, the finest level first, and lets SRTM fill its gaps', async () => {
    const dir = tempDir()
    const own = tempDir()
    put(join(dir, 'N10E020.hgt'), hgt(() => 1))
    put(join(own, 'a.dt0'), dted(11, 11, () => 100))
    const e = service(dir)
    expect(await e.at([{ lat: 10.5, lng: 20.5 }])).toEqual([1])
    e.folders = [own]
    expect((await e.at([{ lat: 10.5, lng: 20.5 }]))[0]).toBeCloseTo(100, 9)
    put(join(own, 'a.dt2'), dted(11, 11, (x) => (x > 5 ? null : 200)))
    e.folders = [own]
    expect((await e.at([{ lat: 10.5, lng: 20.25 }]))[0]).toBeCloseTo(200, 9)
    expect((await e.at([{ lat: 10.5, lng: 20.95 }]))[0]).toBeCloseTo(100, 9)
  })
})

describe('propagation', () => {
  it('gives a grid of heights as the map shows them, without waiting for what is missing', async () => {
    const dir = tempDir()
    const e = service(dir, fakeFetch(() => new Response('', { status: 500 })).fetch)
    // 10 m a column eastward
    put(join(dir, 'N10E020.hgt'), hgt((x) => x * 10))
    const stop = new AbortController().signal
    const area = { west: 20.5, east: 21.5, south: 10.2, north: 10.6 }
    const g = await terrainGrid(e, area, 100, 40, stop)
    expect(g.loading).toBe(true)
    expect(g.heights).toHaveLength(4000)
    // column 10 is at 20.605 degrees
    expect(g.heights[20 * 100 + 10]).toBeCloseTo(0.605 * 12_000, 0)
    expect(g.heights[20 * 100 + 60]).toBeNaN()
    expect(await terrainGrid(e, { west: -180, east: 180, south: -80, north: 80 }, 10, 10, stop)).toMatchObject({ tooWide: true, loading: false })
  })
  it('works out a full circle of 10 km in good time, over real grids', async () => {
    const dir = tempDir()
    put(join(dir, 'N10E020.hgt'), hgt(() => 50))
    const start = performance.now()
    const r = await sight(service(dir), { home: { lat: 10.5, lng: 20.5, alt: 50 }, altitude: 150, antenna: 2, range: 10_000, clearance: 5 }, new AbortController().signal)
    expect(r.outline).toHaveLength(361)
    expect(r.missing).toBe(false)
    expect(performance.now() - start).toBeLessThan(5000)
  })
})

/** a tile of Mapzen's as they are, `height(column, row)` in meters */
const tile = (height: (x: number, y: number) => number): Uint8Array => {
  const data = new Uint8Array(256 * 256 * 3)
  for (let i = 0; i < 256 * 256; i++) {
    const v = height(i % 256, Math.floor(i / 256)) + 32_768
    data.set([Math.floor(v / 256), Math.floor(v) % 256, Math.floor((v % 1) * 256)], i * 3)
  }
  return encode({ width: 256, height: 256, data, channels: 3, depth: 8 })
}
const mapzen = (dir: string, get: (z: number, x: number, y: number) => Uint8Array | null) => {
  const asked: string[] = []
  const e = service(dir, noFetch, { tile: (z: number, x: number, y: number) => {
    asked.push(`${z}/${x}/${y}`)
    return Promise.resolve().then(() => get(z, x, y))
  } })
  e.source = 'Mapzen'
  return { e, asked }
}

describe('Fused', () => {
  const stop = new AbortController().signal
  /** the map's tile of a zoom a place is in */
  const under = (z: number, lat: number, lng: number) => tileBounds(z, Math.floor(mercatorX(lng) * 2 ** z), Math.floor(mercatorY(lat) * 2 ** z))
  const fused = (dir: string, height = 500) => {
    const m = mapzen(dir, () => tile(() => height))
    m.e.source = 'Fused'
    return m
  }
  it('has SRTM’s heights near, and Mapzen’s for what is coarser, for which no cell is fetched', async () => {
    const dir = tempDir(), { e, asked } = fused(dir)
    put(join(dir, 'N10E020.hgt'), hgt(() => 50))
    const near = await terrainGrid(e, under(12, 10.5, 20.5), 128, 128, stop)
    expect([new Set(near.heights), near.loading, asked]).toEqual([new Set([50]), false, []])
    const wide = await terrainGrid(e, under(11, 10.5, 20.5), 128, 128, stop)
    expect([new Set(wide.heights), wide.loading, asked.length]).toEqual([new Set([500]), false, 1])
    // where no cell is on disk nothing is on its way either
    expect((await terrainGrid(e, under(9, 40.5, 60.5), 128, 128, stop)).loading).toBe(false)
    expect(e.fetching).toBe(false)
  })
  it('has the RF coverage of a long range from a few of Mapzen’s tiles, over the sea too, and fetches no cell for it', async () => {
    const cells: string[] = [], dir = tempDir()
    const fetch = ((u: string | URL) => { cells.push(String(u)); return Promise.reject(new Error('none')) }) as typeof globalThis.fetch
    for (const [source, range] of [['Fused', 300_000], ['SRTM', 2_000_000]] as const) {
      const asked = new Set<string>()
      const e = new Elevation(dir, fetch, stop, { gap: 0, tile: (z: number, x: number, y: number) => { asked.add(`${z}/${x}/${y}`); return Promise.resolve(tile((_, row) => (row < 128 ? 20 : -900))) } })
      e.source = source
      const r = await sight(e, { home: { lat: 34, lng: 179, alt: 0 }, altitude: 500, antenna: 2, range, clearance: 5 }, stop)
      expect(r).toMatchObject({ missing: false, outline: { length: 361 } })
      expect(asked.size).toBeLessThan(150)
    }
    expect(cells).toEqual([])
  }, 30_000)
  it('has Mapzen’s near too until SRTM’s cell is there, and for good where that has holes', async () => {
    const dir = tempDir(), { e } = fused(dir)
    const g = await terrainGrid(e, under(12, 30.5, 40.5), 128, 128, stop)
    expect([new Set(g.heights), g.loading]).toEqual([new Set([500]), true])
    put(join(dir, 'N10E020.hgt'), hgt((x) => (x < 600 ? -32768 : 50)))
    const holes = await terrainGrid(e, under(12, 10.5, 20.5), 128, 128, stop)
    expect(new Set(holes.heights)).toEqual(new Set([500, 50]))
    expect(await e.at([{ lat: 10.5, lng: 20.2 }, { lat: 10.5, lng: 20.9 }])).toEqual([500, 50])
  })
  it('keeps land that lies lower than the sea where a cell on disk says so, and the sea at its level', async () => {
    const dir = tempDir(), { e } = fused(dir, -83)
    put(join(dir, 'N10E020.hgt'), hgt(() => -80))
    expect(new Set((await terrainGrid(e, under(10, 10.5, 20.5), 64, 64, stop)).heights)).toEqual(new Set([-80]))
    expect(new Set((await terrainGrid(e, under(10, 40.5, 60.5), 64, 64, stop)).heights)).toEqual(new Set([NaN]))
  })
})

it('a whole tile of heights is worked out at once, and is what each of its places has by itself: one by one took 30 ms, while the map’s pictures waited', async () => {
  const dir = tempDir(), rough = (x: number, y: number) => Math.round(90 * Math.sin(x / 17) + 70 * Math.cos(y / 11))
  // a hole, the sea, land under its level, and beside it a cell that is not there
  put(join(dir, 'N10E020.hgt'), hgt((x, y) => (x > 300 && x < 330 ? -32768 : x > 700 ? 0 : rough(x, y))))
  const place = (from: number, to: number, n: number) => Float64Array.from({ length: n }, (_, i) => from + ((to - from) * (i + 0.5)) / n)
  const lats = place(10.9, 10.05, 41), lngs = place(20.02, 21.3, 57)
  for (const [from, get] of [['SRTM', () => null], ['Mapzen', () => tile((x, y) => rough(x * 3, y * 2))], ['Mapzen', () => null]] as const) {
    const { e } = mapzen(dir, get)
    await e.prepare({ west: 20, east: 21.4, south: 10, north: 11 }, 9, from)
    const { heights } = await e.grid(lats, lngs, 'never', { zoom: 9, from }), each: number[] = []
    for (const lat of lats) for (const lng of lngs) {
      const a = await e.altitude(lat, lng, 'never', { zoom: 9, from })
      each.push(a && a.source !== 'Ocean' ? Math.fround(a.alt) : NaN)
    }
    expect([...heights], from).toEqual(each)
  }
})

describe('Mapzen’s tiles', () => {
  it('are read where a place is in them, between the nearest four', async () => {
    const { e, asked } = mapzen(tempDir(), () => tile((x, y) => 100 + x * 2 + y / 4))
    // the middle of the tile north-west of 0, 0: 128 pixels from its edges, so between the 128th and the 129th
    const side = 360 / 2 ** 14
    expect((await e.at([{ lat: side / 2, lng: -side / 2 }]))[0]).toBeCloseTo(100 + 127.5 * 2 + 127.5 / 4, 1)
    expect(asked).toEqual(['14/8191/8191'])
  })
  it('come after the person’s own files, and not at all where SRTM is asked for', async () => {
    const dir = tempDir(), { e, asked } = mapzen(dir, () => tile(() => 500))
    put(join(dir, 'N10E020.hgt'), hgt(() => 50))
    const at = [{ lat: 10.5, lng: 20.5 }]
    expect(await e.at(at)).toEqual([500])
    asked.length = 0
    expect(await e.at(at, 'SRTM')).toEqual([50])
    e.source = 'SRTM'
    expect(await e.at(at)).toEqual([50])
    expect(asked).toEqual([])
  })
  it('have the sea where SRTM has no land that lies lower, whatever heights it has there, and SRTM stands in for a tile that can’t be had', async () => {
    const dir = tempDir()
    // land that lies low, where the tiles might as well have the sea's floor
    put(join(dir, 'N10E020.hgt'), hgt(() => -80))
    expect(await mapzen(dir, () => tile(() => -83)).e.at([{ lat: 10.5, lng: 20.5 }])).toEqual([-80])
    // false peaks by the shore
    put(join(dir, 'N11E020.hgt'), hgt(() => 60))
    expect(await mapzen(dir, () => tile(() => -3)).e.at([{ lat: 11.5, lng: 20.5 }])).toEqual([0])
    expect(await mapzen(dir, () => null).e.at([{ lat: 10.5, lng: 20.5 }])).toEqual([-80])
    expect(await mapzen(dir, () => { throw new Error('no network') }).e.at([{ lat: 10.5, lng: 20.5 }])).toEqual([-80])
  })
  it('are as fine as a grid is, there at once, and asked for again where one failed', async () => {
    const dir = tempDir(), area = { west: 0, east: 360 / 2 ** 12, south: 0, north: 0.0878 }, stop = new AbortController().signal
    put(join(dir, 'N00E000.hgt'), hgt(() => 7))
    const good = mapzen(dir, () => tile((x) => x))
    const g = await terrainGrid(good.e, area, 128, 128, stop)
    expect(good.asked).toEqual(['11/1024/1023'])
    expect(g.loading).toBe(false)
    // a map's tile has a height for each pixel of a quarter of one of these
    expect([...g.heights.slice(0, 3)].map(Math.round)).toEqual([0, 1, 2])
    const down = await terrainGrid(mapzen(dir, () => { throw new Error('no network') }).e, area, 128, 128, stop)
    expect(down.loading).toBe(true)
    expect(down.heights[0]).toBe(7)
  })
  it('give ground too wide for cells its heights, whichever source is chosen: the far ground of a tilted map stood at sea level', async () => {
    const dir = tempDir(), stop = new AbortController().signal
    // a tile of the map's ground at zoom 5, the south-east quarter of the world's tile 4/11/6: 11 degrees wide, over a hundred cells
    const area = tileBounds(5, 23, 13)
    // land in that quarter's upper half, 10 m higher a pixel eastward; the sea's floor in its lower one
    const { e, asked } = mapzen(dir, () => tile((x, y) => (y < 192 ? 4000 + x * 10 : -50)))
    e.source = 'SRTM'
    expect(await terrainGrid(e, area, 128, 128, stop)).toMatchObject({ tooWide: true, loading: false })
    expect(asked).toEqual([])
    const g = await terrainGrid(e, area, 128, 128, stop, true)
    // one tile as coarse as the grid is: a height for each of its pixels
    expect(asked).toEqual(['4/11/6'])
    expect(g).toMatchObject({ loading: false, tooWide: false })
    expect([g.heights[0], g.heights[127], g.heights[60 * 128 + 5]].map((h) => Math.round(h!))).toEqual([4000 + 1280, 4000 + 2550, 4000 + 1330])
    expect([g.heights[64 * 128], g.heights[127 * 128 + 127]]).toEqual([NaN, NaN])
  })
  it('have a cell on disk stand in for a far tile that is not to be had, and say so where it failed', async () => {
    const dir = tempDir(), stop = new AbortController().signal, area = { west: 20, east: 21.40625, south: 9.9, north: 11.2 }
    put(join(dir, 'N10E020.hgt'), hgt(() => 50))
    const none = mapzen(dir, () => null)
    none.e.source = 'SRTM'
    const g = await terrainGrid(none.e, area, 64, 64, stop, true)
    expect(g.loading).toBe(false)
    // the cell from 10 to 11 north and 20 to 21 east has its heights, and what is beside it none: nothing is fetched for it
    expect(new Set(g.heights)).toEqual(new Set([50, NaN]))
    expect(g.heights[32 * 64 + 10]).toBe(50)
    expect(g.heights[32 * 64 + 60]).toBeNaN()
    const down = mapzen(dir, () => { throw new Error('no network') })
    down.e.source = 'SRTM'
    expect(await terrainGrid(down.e, area, 64, 64, stop, true)).toMatchObject({ loading: true })
  })
  it('are fewer and coarser for places far apart', async () => {
    const { e, asked } = mapzen(tempDir(), () => tile(() => 1))
    expect(new Set(await e.at(Array.from({ length: 2000 }, (_, i) => ({ lat: 10 + i / 100, lng: 20 + i / 100 }))))).toEqual(new Set([1]))
    expect(asked.length).toBeGreaterThan(10)
    expect(asked.length).toBeLessThanOrEqual(64)
  })
  it('are chosen by the settings, and every window hears of it', async () => {
    const dir = tempDir(), { client } = hostWith(fakeFetch((url) => new Response(url.includes('/terrarium/') ? new Uint8Array(tile(() => 321)) : '')).fetch, dir)
    const heard: string[] = []
    client.on('elevation', (from) => heard.push(from))
    await client.call('services.configure', { elevation: 'SRTM' })
    await client.call('services.configure', { elevation: 'Mapzen' })
    await client.call('services.configure', { elevation: 'Mapzen' })
    expect(await client.call('elevation.at', { points: [{ lat: 10.5, lng: 20.5 }] })).toEqual([321])
    expect(heard).toEqual(['Mapzen'])
  })
})

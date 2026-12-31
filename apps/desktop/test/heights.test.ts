/** The threads that unpack the ground's heights: src/services/heights.ts */
import { readHeights } from '@tgcs/services/elevation/mapzen.ts'
import { deflateSync } from 'node:zlib'
import { crc32 } from '@tgcs/core/util/crc.ts'
import { expect, it } from 'vitest'
import { HeightThreads } from '../src/services/heights.ts'

/** a tile of so many meters, as Mapzen's are: each row kept as what it differs by from the one over it */
function png(meters: (x: number, y: number) => number): Uint8Array {
  const N = 256, plain = new Uint8Array(N * N * 3), raw = new Uint8Array((N * 3 + 1) * N)
  for (let i = 0; i < N * N; i++) {
    const v = meters(i % N, Math.floor(i / N)) + 32_768
    plain.set([Math.floor(v / 256), Math.floor(v) % 256, 0], i * 3)
  }
  for (let y = 0; y < N; y++) {
    raw[y * (N * 3 + 1)] = 2
    for (let i = 0; i < N * 3; i++) raw[y * (N * 3 + 1) + 1 + i] = plain[y * N * 3 + i]! - (y ? plain[(y - 1) * N * 3 + i]! : 0)
  }
  const part = (name: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(name, 'latin1'), data]), out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length)
    body.copy(out, 4)
    out.writeUInt32BE(crc32(body) >>> 0, body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(N, 0)
  head.writeUInt32BE(N, 4)
  head.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', new Uint8Array())])
}

it('unpack a tile as this thread does, several at once, and say of what is none that it is none', async () => {
  const threads = new HeightThreads(2)
  try {
    const tiles = Array.from({ length: 6 }, (_, i) => png((x, y) => 100 * i + x + 2 * y))
    const [there, here] = await Promise.all([Promise.all(tiles.map((t) => threads.read(t, 14))), Promise.all(tiles.map((t) => readHeights(t, 14)))])
    expect(there).toEqual(here)
    expect([there[3]!.data[0], there[3]!.data[256 * 10 + 7]]).toEqual([300, 327])
    await expect(threads.read(new Uint8Array(100), 14)).rejects.toThrow()
  } finally {
    await threads.stop()
  }
})

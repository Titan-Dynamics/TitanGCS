import type { StorageKind } from '@tgcs/core/api/services.ts'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { hostWith, noFetch, put } from './helpers.ts'

const dataflash = '\xa3\x95'.padEnd(100, 'x')
/** What each kind is, and what is beside it and stays. */
const cases: Record<StorageKind, { gone: [string, string][]; stays: [string, string][] }> = {
  terrain: { gone: [['srtm/N45E007.hgt', 'x'], ['srtm/S33W071.hgt', 'x']], stays: [['srtm/mine.tif', 'x'], ['srtm/dted/n45.dt2', 'x'], ['srtm/SRTM1', 'x']] },
  tiles: { gone: [['tiles/OpenStreetMap/3/2/1.jpg', 'x'], ['tiles/Custom/18/7/9.png', 'x']], stays: [['tiles/notes.txt', 'x'], ['tiles/OpenStreetMap/about.jpg', 'x'], ['offlinemaps.json', '[]']] },
  logs: {
    gone: [['logs/a.tlog', 'x'], ['logs/a.rlog', 'x'], ['logs/a.tlog.jpg', 'x'], ['logs/QUADROTOR/1/7.bin', dataflash], ['logs/old.log', 'FMT, 128, 89'], ['logs/px4.ulg', 'ULog']],
    stays: [['logs/firmware.bin', 'not a log'], ['logs/install.log', 'not a log'], ['logs/photo.jpg', 'x'], ['logs/empty.bin', '']],
  },
  recordings: { gone: [['logs/2026-12-30 06-40-58.mp4', 'x'], ['logs/2026-12-30 06-40-58 2.png', 'x']], stays: [['logs/holiday.mp4', 'x'], ['logs/trip/2026-12-30 06-40-58.mp4', 'x'], ['logs/2026-12-30 06-40-58.txt', 'x']] },
  sitl: { gone: [['sitl/plane/logs/00000001.BIN', 'x'], ['sitl/quad2/logs/00000001.BIN', 'x']], stays: [['sitl/plane/eeprom.bin', 'x'], ['sitl/plane/logs/LASTLOG.TXT', 'x'], ['sitl/ArduPlane.exe', 'x']] },
}
const make = (dir: string, files: [string, string][]) => files.map(([name, text]) => put(join(dir, name), Buffer.from(text, 'latin1')))

it.each(Object.keys(cases) as StorageKind[])('%s: deletes the app\'s own files, and nothing else', async (kind) => {
  const { client, dataDir } = hostWith(noFetch)
  const others = Object.entries(cases).flatMap(([k, c]) => (k === kind ? [] : make(dataDir, c.gone)))
  const gone = make(dataDir, cases[kind].gone), stays = [...others, ...make(dataDir, cases[kind].stays)]
  const bytes = cases[kind].gone.reduce((n, [, text]) => n + text.length, 0)
  expect(await client.call('storage.size', { kind })).toEqual({ bytes })
  expect(await client.call('storage.clear', { kind, keep: [] })).toEqual({ freed: bytes, left: 0 })
  expect(await client.call('storage.size', { kind })).toEqual({ bytes: 0 })
  expect(gone.filter((f) => existsSync(f))).toEqual([])
  expect(stays.filter((f) => !existsSync(f))).toEqual([])
  if (kind === 'tiles') expect(existsSync(join(dataDir, 'tiles/Custom'))).toBe(false)
})
it('leaves what is being written: the log of a link, with its .rlog, and a recording', async () => {
  const { client, dataDir } = hostWith(noFetch), [tlog, rlog, old] = make(dataDir, [['logs/now.tlog', 'x'], ['logs/now.rlog', 'x'], ['logs/old.tlog', 'x']])
  expect(await client.call('storage.clear', { kind: 'logs', keep: [tlog!] })).toEqual({ freed: 1, left: 2 })
  expect([tlog, rlog, old].map((f) => existsSync(f!))).toEqual([true, true, false])
  const { id, path } = await client.call('video.create', { extension: 'mp4' })
  expect(await client.call('storage.clear', { kind: 'recordings', keep: [] })).toEqual({ freed: 0, left: 1 })
  expect(existsSync(path)).toBe(true)
  await client.call('video.close', { id, keep: true })
})

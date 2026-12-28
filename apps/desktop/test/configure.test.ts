/** Offline and Cache Only hold in the link host too, which gets heights for vehicles and maps for joined phones. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { cacheOnly, type ServicesConfig } from '@tgcs/core/api/services-config.ts'
import { TileService } from '@tgcs/services/tiles/tiles.ts'
import { configure, followConfig } from '../src/linkhost/config.ts'
import { configureAll } from '../src/main/configure.ts'
import { Settings } from '../src/main/settings.ts'

let dir = ''
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'tgcs-configure-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

it('both processes are told of them at the start, as they change, and once more where one starts again', () => {
  const settings = new Settings(join(dir, 'settings.json'))
  const told: Record<'link' | 'services', ServicesConfig[]> = { link: [], services: [] }
  const hosts = { link: { send: (m: { configure: ServicesConfig }) => { told.link.push(m.configure) } }, services: { send: (m: { configure: ServicesConfig }) => { told.services.push(m.configure) } } }
  const again = configureAll(settings, [hosts.services, hosts.link])
  settings.set({ offline: 'True' })
  settings.set({ offline: 'False', mapCache: 'CacheOnly' })
  again(hosts.link)
  settings.flush()
  expect(told.link.map((c) => [c.offline, c.mapCache])).toEqual([[false, 'ServerAndCache'], [true, 'ServerAndCache'], [false, 'CacheOnly'], [false, 'CacheOnly']])
  expect(told.services).toEqual(told.link.slice(0, 3))
  expect(told.link.map(cacheOnly)).toEqual([false, true, true, true])
})
it('the link host keeps them for what it makes later, and passes each change on: nothing is fetched', async () => {
  const fetch = vi.fn(() => Promise.reject(new Error('asked the network')))
  configure({ offline: false, mapCache: 'CacheOnly' })
  const tiles = new TileService(join(dir, 'tiles'), fetch, new AbortController().signal)
  followConfig((c) => tiles.configure(c))
  expect(await tiles.tile('GoogleSatelliteMap', 1, 0, 0)).toBeNull()
  configure({ offline: true, mapCache: 'ServerAndCache' })
  expect(await tiles.tile('GoogleSatelliteMap', 1, 0, 0)).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  configure({ offline: false })
  await expect(tiles.tile('GoogleSatelliteMap', 1, 0, 0)).rejects.toThrow()
  expect(fetch).toHaveBeenCalled()
})

import { expect, it } from 'vitest'
import { servicesConfig } from '../../src/api/services-config.ts'

const from = (values: Record<string, string>) => servicesConfig({ get: (key) => values[key] })
it('has the defaults with no settings', () => expect(from({})).toMatchObject({ offline: false, mapCache: 'ServerAndCache', elevationFolders: [], elevation: 'SRTM', wmsUrl: '' }))
it('reads TP\'s keys, and passes over an access mode it does not know', () => {
  expect(from({ mapCache: 'CacheOnly', WMSserver: 'http://a', WMSLayer: 'b', MapBoxAPIKey: 'k' })).toMatchObject({ mapCache: 'CacheOnly', wmsUrl: 'http://a', wmsLayer: 'b', mapboxKey: 'k' })
  expect(from({ mapCache: 'rubbish', offline: 'True', elevation_folders: '/a\n/b', elevation_source: 'Mapzen' })).toMatchObject({ mapCache: 'ServerAndCache', offline: true, elevationFolders: ['/a', '/b'], elevation: 'Mapzen' })
})

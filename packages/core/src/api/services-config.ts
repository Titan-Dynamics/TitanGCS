import type { ParamsOf } from '../rpc/index.ts'
import { parseSetting } from '../settings/text.ts'
import { ELEVATION_SOURCES, type ElevationSource, type servicesMethods } from './services.ts'

export type ServicesConfig = ParamsOf<(typeof servicesMethods)['services.configure']>
/**
 * The setting that says where the ground's heights come from, and where they do until it is set: Fused, by the maintainer. A plan
 * then has the heights a vehicle is sent, which are SRTM's, and a look from high up fetches none of SRTM's cells of 26 MB, of
 * which it had sixteen.
 */
export const ELEVATION_SOURCE = 'elevation_source', ELEVATION_DEFAULT: ElevationSource = 'Fused'
export const elevationSource = (text: string | undefined): ElevationSource => ELEVATION_SOURCES.find((s) => s === text) ?? ELEVATION_DEFAULT
/** Nothing is downloaded: not a map, and not the ground's heights either. */
export const cacheOnly = (c: Pick<ServicesConfig, 'offline' | 'mapCache'>): boolean => c.offline === true || c.mapCache === 'CacheOnly'
const opacity = (text: string): number => (text.trim() && Number(text) >= 0 && Number(text) <= 1 ? Number(text) : 1)

/**
 * `services.configure` from the settings. TP's keys where TP has the setting (FlightPlanner.cs, Mapbox.cs, Program.cs); those
 * with a lower case name are this project's: TP keeps its WMTS layer as a place in a list, and has nothing like the others.
 */
export function servicesConfig(settings: { get(key: string): string | undefined }): ServicesConfig {
  const text = (key: string) => settings.get(key) ?? ''
  const cache = text('mapCache')
  return {
    offline: parseSetting(settings.get('offline'), false),
    mapCache: cache === 'ServerOnly' || cache === 'CacheOnly' ? cache : 'ServerAndCache',
    customUrl: text('map_custom_url'),
    wmsUrl: text('WMSserver'), wmsLayer: text('WMSLayer'), wmtsUrl: text('WMSTserver'), wmtsLayer: text('wmts_layer_id'),
    mapboxKey: text('MapBoxAPIKey'), mapboxStyleUrl: text('MapBoxURL'),
    imageryFolder: text('GDALImageDir'), imageryOpacity: opacity(text('gdal_opacity')),
    elevationFolders: text('elevation_folders').split('\n').filter(Boolean), elevation: elevationSource(settings.get(ELEVATION_SOURCE)),
    sitlDir: text('sitl_dir'),
  }
}

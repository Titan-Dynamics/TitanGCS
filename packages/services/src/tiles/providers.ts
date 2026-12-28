/**
 * The map providers TP registers (GMapProviders' fields, then Program.cs), in its drop-down's order. Taken out by the
 * maintainer: those whose servers no longer answer (checked 2026-12-27), and those in China and Russia.
 * `terms` is this project's reading, not legal advice: anything not plainly open is marked restricted.
 */
import type { MapArea, MapTerms } from '@tgcs/core/api/services.ts'
import { alaskaPolar, bathymetry, gibsAntarctic, gibsArctic, gridArea, gridRange, lithuania, type Grid } from './grids.ts'
import { quadKey, rangeArea, tileBox, tileRange, type TileRange } from './mercator.ts'

export interface TileUrlContext {
  x: number
  y: number
  z: number
  /** the version found on the service's page, or the one TP ships */
  version: string
}
export interface ProviderDef {
  id: string
  /** undefined: it has no server, only what is in the cache */
  url?: (t: TileUrlContext) => string
  /** what TP's OnInitialized looks up, and the number it ships for when that fails */
  version?: { group: 'google' | 'bing'; kind: string; shipped: string }
  referer?: string
  attribution: string
  minZoom?: number
  /** TP's null is "no limit", which its maps hold to 24. With a grid it is the last map zoom that shows more than the one before. */
  maxZoom: number
  /** Its tiles are cut on another grid: those are what is cached, and the map's are made from them. `url` takes the grid's numbers. */
  grid?: Grid
  /** drawn from the user's own files: nothing to download or cache */
  local?: true
  bounds?: MapArea
  layers?: string[]
  terms: MapTerms
  default?: true
  bulkDiscouraged?: true
  /** rows are counted from the south, in the URL and in the cache */
  invertedY?: true
  /** the user's setting it needs before it can fetch anything */
  needs?: 'customUrl' | 'wms' | 'wmts' | 'mapboxKey' | 'mapboxStyleUrl' | 'imagery'
}

const NO_LIMIT = 24
const year = new Date().getFullYear()
/** GMapProvider.GetServerNum */
const server = (t: TileUrlContext, max: number): number => (t.x + 2 * t.y) % max
/** a RectLatLng: the top left corner, the width and the height */
const rect = (north: number, west: number, width: number, height: number): MapArea => ({ north, west, east: west + width, south: north - height })
const pad = (n: number, width: number): string => String(n).padStart(width, '0')

const osmCopyright = `© OpenStreetMap - Map data ©${year} OpenStreetMap`
const osm = (id: string, url: (t: TileUrlContext) => string, more: Partial<ProviderDef> = {}): ProviderDef =>
  ({ id, url, referer: 'https://www.openstreetmap.org/', attribution: osmCopyright, maxZoom: NO_LIMIT, terms: 'restricted', ...more })
const cycle = (id: string, path: string): ProviderDef =>
  osm(id, (t) => `http://${'abc'[server(t, 3)]}.${path}/${t.z}/${t.x}/${t.y}.png`, { referer: 'http://www.opencyclemap.org/' })

const bing = (id: string, url: (t: TileUrlContext) => string): ProviderDef => ({
  id, url, version: { group: 'bing', kind: 'map', shipped: '4810' }, referer: 'http://www.bing.com/maps/', maxZoom: NO_LIMIT, terms: 'restricted',
  attribution: `©${year} Microsoft Corporation, ©${year} NAVTEQ, ©${year} Image courtesy of NASA`,
})

/** GoogleMapProviderBase.GetSecureWords */
const googleWords = (t: TileUrlContext): { sec1: string; sec2: string } =>
  ({ sec1: t.y >= 10_000 && t.y < 100_000 ? '&s=' : '', sec2: 'Galileo'.slice(0, (t.x * 3 + t.y) % 8) })
const google = (
  id: string, kind: string, shipped: string, host: (t: TileUrlContext) => string, version = 'v', more: Partial<ProviderDef> = {},
): ProviderDef => ({
  id, version: { group: 'google', kind, shipped }, referer: 'https://www.google.com/maps/preview', maxZoom: NO_LIMIT, terms: 'restricted',
  attribution: `©${year} Google - Map data ©${year} Tele Atlas, Imagery ©${year} TerraMetrics`,
  url: (t) => {
    const { sec1, sec2 } = googleWords(t)
    return `${host(t)}/${version}=${t.version}&hl=en&x=${t.x}${sec1}&y=${t.y}&z=${t.z}&s=${sec2}`
  },
  ...more,
})

// http in TP, which redirects
const arcgis = (id: string, service: string, query = ''): ProviderDef => ({
  id, attribution: `©${year} ESRI - Map data ©${year} ArcGIS`, maxZoom: NO_LIMIT, terms: 'restricted',
  url: (t) => `https://server.arcgisonline.com/ArcGIS/rest/services/${service}/MapServer/tile/${t.z}/${t.y}/${t.x}${query}`,
})
const gsi = (id: string, kind?: string, from = 0, to = 0, ext = 'png'): ProviderDef => ({
  id, attribution: '©Geospatial Information Authority of Japan.', minZoom: 2, maxZoom: 22, terms: 'open',
  // outside the zooms a special map has, TP shows the standard one
  url: (t) => kind && t.z >= from && t.z <= to
    ? `https://cyberjapandata.gsi.go.jp/xyz/${kind}/${t.z}/${t.x}/${t.y}.${ext}`
    : `https://cyberjapandata.gsi.go.jp/xyz/std/${t.z}/${t.x}/${t.y}.png`,
})

const hex = (n: number): string => n.toString(16).padStart(8, '0')
const baltic = (id: string, cache: string, ext = 'png'): ProviderDef => ({
  id, grid: lithuania, referer: 'http://www.maps.lt/map/', attribution: `©${year} Hnit-Baltic - Map data ©${year} ESRI`, minZoom: 5, maxZoom: 19, terms: 'restricted',
  bounds: rect(56.431489960361, 20.8962105239809, 5.8924169643369, 2.58940626652217),
  url: (t) => `http://dc1.maps.lt/cache/${cache}/map/_alllayers/L${pad(t.z, 2)}/R${hex(t.y)}/C${hex(t.x)}.${ext}`,
})
const polar = (id: string, grid: Grid, maxZoom: number, attribution: string, base: string, ext = '', referer?: string): ProviderDef => ({
  // the map ends at 85 degrees, where Web Mercator does
  id, grid, attribution, maxZoom, terms: 'restricted', bounds: { ...grid.area, north: Math.min(grid.area.north, 85.05112878), south: Math.max(grid.area.south, -85.05112878) },
  url: (t) => `${base}/${t.z}/${t.y}/${t.x}${ext}`, ...(referer && { referer }),
})
/** A WMS 1.1.1 GetMap of one tile in degrees. TP WMSProvider.MakeTileImageUrl. */
export function wmsTileUrl(base: string, layer: string, t: { x: number; y: number; z: number }): string {
  return `${base}${base.includes('?') ? '&' : '?'}VERSION=1.1.1&REQUEST=GetMap&SERVICE=WMS${layer && `&layers=${encodeURIComponent(layer)}`}` +
    `&styles=&bbox=${tileBox(t.x, t.y, t.z).join(',')}&width=256&height=256&srs=EPSG:4326&format=image/png`
}

export const providers: readonly ProviderDef[] = [
  { id: 'None', attribution: '', maxZoom: NO_LIMIT, terms: 'open' },
  // TP has no limit; the tile usage policy's servers stop at 19 and answer 400 past it
  osm('OpenStreetMap', (t) => `https://tile.openstreetmap.org/${t.z}/${t.x}/${t.y}.png`, {
    // TP sends OpenStreetMap's own address as the referer, and its servers answer that with a notice of a block. An app has none to send
    referer: '', maxZoom: 19, terms: 'open', bulkDiscouraged: true,
  }),
  cycle('OpenCycleMap', 'tile.opencyclemap.org/cycle'),
  cycle('OpenCycleLandscapeMap', 'tile3.opencyclemap.org/landscape'),
  cycle('OpenCycleTransportMap', 'tile2.opencyclemap.org/transport'),
  osm('OpenSeaMapHybrid', (t) => `http://tiles.openseamap.org/seamark/${t.z}/${t.x}/${t.y}.png`,
    { referer: 'http://openseamap.org/', terms: 'open', bulkDiscouraged: true, layers: ['OpenStreetMap', 'OpenSeaMapHybrid'] }),
  bing('BingMap', (t) => `http://ecn.t${server(t, 4)}.tiles.virtualearth.net/tiles/r${quadKey(t.x, t.y, t.z)}?g=${t.version}&mkt=en&lbl=l1&stl=h&shading=hill&n=z`),
  bing('BingSatelliteMap', (t) => `http://ecn.t${server(t, 4)}.tiles.virtualearth.net/tiles/a${quadKey(t.x, t.y, t.z)}.jpeg?g=${t.version}&mkt=en&n=z`),
  bing('BingHybridMap', (t) => `http://ecn.t${server(t, 4)}.tiles.virtualearth.net/tiles/h${quadKey(t.x, t.y, t.z)}.jpeg?g=${t.version}&mkt=en&n=z`),
  google('GoogleMap', 'm', 'm@354000000', (t) => `https://mts${server(t, 4)}.google.com/vt`, 'lyrs'),
  // the default, as TP's is and as the maintainer decided
  google('GoogleSatelliteMap', 'k', '955', (t) => `https://khms${server(t, 4)}.google.com/kh`, undefined, { default: true }),
  google('GoogleHybridMap', 'h', 'h@333000000', (t) => `https://mts${server(t, 4)}.google.com/maps/vt`, 'lyrs', { layers: ['GoogleSatelliteMap', 'GoogleHybridMap'] }),
  google('GoogleTerrainMap', 't', 't@354,r@354000000', (t) => `https://mts${server(t, 4)}.google.com/maps/vt`, 'lyrs'),
  // its own satellite tiles: the hybrid's labels and the map are on a server that no longer answers
  google('GoogleKoreaSatelliteMap', 'k', '130', (t) => `http://khm${server(t, 4)}.google.co.kr/kh`),
  baltic('LithuaniaMap', 'mapslt'),
  baltic('LithuaniaOrtoFotoMapOld', 'mapslt_ortofoto_2005', 'jpg'),
  // The simulated vehicles' cameras show it too (packages/ui/src/sitl/camera). It goes to zoom 23 in some places and ends
  // sooner in others: there it is to say so (blankTile), and not send a gray picture with a text on it. The credit is the service's own
  { ...arcgis('ArcGIS_World_Imagery', 'World_Imagery', '?blankTile=false'), maxZoom: 23, attribution: 'Esri, Vantor, Earthstar Geographics, and the GIS User Community' },
  arcgis('ArcGIS_World_Physical_Map', 'World_Physical_Map'),
  arcgis('ArcGIS_World_Shaded_Relief_Map', 'World_Shaded_Relief'),
  arcgis('ArcGIS_World_Street_Map', 'World_Street_Map'),
  arcgis('ArcGIS_World_Terrain_Base_Map', 'World_Terrain_Base'),
  arcgis('ArcGIS_World_Topo_Map', 'World_Topo_Map'),
  { id: 'WMS Custom', attribution: '', maxZoom: NO_LIMIT, terms: 'user', needs: 'wms' },
  { id: 'WMTS Custom', attribution: '', maxZoom: NO_LIMIT, terms: 'user', needs: 'wmts' },
  { id: 'Custom', attribution: '', maxZoom: 22, terms: 'user', needs: 'customUrl' },
  { id: 'NoMap', attribution: '', maxZoom: 22, terms: 'open' },
  { id: 'Eniro_Topo', referer: 'http://eniro.se/', attribution: 'Eniro', maxZoom: 17, terms: 'restricted',
    url: (t) => `http://map.eniro.com/geowebcache/service/tms1.0.0/map/${t.z}/${t.x}/${2 ** t.z - 1 - t.y}.png` },
  { id: 'MapBox Satellite', attribution: '© Mapbox © OpenStreetMap', maxZoom: 24, terms: 'user', needs: 'mapboxKey' },
  { id: 'MapBox User', attribution: '© Mapbox © OpenStreetMap', maxZoom: 24, terms: 'user', needs: 'mapboxStyleUrl' },
  gsi('Japan'),
  gsi('Japan_Lake', 'lake1', 16, 17),
  gsi('Japan_1974', 'gazo1', 10, 17, 'jpg'),
  gsi('Japan_1979', 'gazo2', 10, 17, 'jpg'),
  gsi('Japan_1984', 'gazo3', 10, 17, 'jpg'),
  gsi('Japan_1988', 'gazo4', 10, 17, 'jpg'),
  gsi('Japan_Relief', 'relief', 5, 15),
  gsi('Japan_Slopezone', 'slopezone1map', 3, 15),
  gsi('Japan_Sea', 'ccm1', 14, 16),
  polar('GIBS Arctic', gibsArctic, 8, 'NASA GIBS', 'https://gibs.earthdata.nasa.gov/wmts/epsg3413/best/BlueMarble_ShadedRelief_Bathymetry/default/2004-08/500m', '.jpeg',
    'https://gibs.earthdata.nasa.gov'),
  polar('GIBS Antarctic', gibsAntarctic, 8, 'NASA GIBS', 'https://gibs.earthdata.nasa.gov/wmts/epsg3031/best/BlueMarble_ShadedRelief/default/2004-08/500m', '.jpeg',
    'https://gibs.earthdata.nasa.gov'),
  polar('ArcGIS Arctic Bathymetry', bathymetry, 11, 'Esri, IBCAO, GEBCO, Natural Earth',
    'https://tiles.arcgis.com/tiles/C8EMgrsFcRFL6LrL/arcgis/rest/services/Arctic_Bathymetry_Basemap/MapServer/tile'),
  polar('Esri Arctic Imagery', alaskaPolar, 16, 'Esri', 'https://services.arcgisonline.com/arcgis/rest/services/Polar/Arctic_Imagery/MapServer/tile'),
  polar('Esri Arctic Ocean Base', alaskaPolar, 16, 'Esri', 'https://services.arcgisonline.com/arcgis/rest/services/Polar/Arctic_Ocean_Base/MapServer/tile'),
  // Program.cs adds it when GDAL has loaded, over Google's imagery
  { id: 'GDAL Custom', attribution: '', maxZoom: NO_LIMIT, terms: 'restricted', needs: 'imagery', local: true, layers: ['GoogleSatelliteMap', 'GDAL Custom'] },
]

/** What a simulated vehicle's camera needs (packages/ui/src/sitl/camera), and the ground's heights where they are chosen to be Mapzen's (elevation/mapzen.ts), and no map offers: those heights as colors, open data on AWS. */
const cameraProviders: readonly ProviderDef[] = [
  { id: 'Terrarium', attribution: 'Mapzen, AWS Terrain Tiles', maxZoom: 15, terms: 'open', url: (t) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${t.z}/${t.x}/${t.y}.png` },
]
const byId = new Map([...providers, ...cameraProviders].map((p) => [p.id, p]))
export const findProvider = (id: string): ProviderDef | undefined => byId.get(id)
/** The cache folders a provider's tiles are in, bottom layer first. TP OfflineMapPack.TileDirNames. */
export const layersOf = (id: string): string[] => byId.get(id)?.layers ?? [id]

/** The zooms an area of a provider is downloaded and recorded at: its grid's own where it has one, as in TP. */
export const zoomsOf = (p: ProviderDef): { minZoom: number; maxZoom: number } =>
  p.grid ? { minZoom: 0, maxZoom: p.grid.maxZoom } : { minZoom: p.minZoom ?? 0, maxZoom: p.maxZoom }
/** The tiles an area has at one of those zooms. */
export const rangeOf = (p: ProviderDef | undefined, area: MapArea, zoom: number): TileRange => (p?.grid ? gridRange(p.grid, area, zoom) : tileRange(area, zoom))
export const areaOf = (p: ProviderDef | undefined, range: TileRange, zoom: number): MapArea => (p?.grid ? gridArea(p.grid, range, zoom) : rangeArea(range, zoom))

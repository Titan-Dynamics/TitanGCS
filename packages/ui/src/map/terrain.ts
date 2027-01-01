/**
 * The ground's heights for the map's terrain: tiles made here from the elevation service's heights, as Terrarium pictures,
 * which MapLibre drapes everything it draws over. The same heights as the profile's and the old 3D map's.
 */
import { addProtocol, type Map as GlMap, type RasterDEMSourceSpecification } from 'maplibre-gl'
import type { ElevationSource } from '@tgcs/core/api/services.ts'
import { ELEVATION_SOURCE, elevationSource } from '@tgcs/core/api/services-config.ts'
import { NO_HEIGHT } from '@tgcs/core/propagation/index.ts'
import { tileBounds } from '@tgcs/core/util/mercator.ts'
import { sleep, within } from '@tgcs/core/util/time.ts'
import { readSetting, services } from '../stores/index.ts'

export const DEM = 'dem'
/** a tile's side in heights: a tile of zoom 13 has one every 38 m at the equator, as fine as SRTM's, which Fused has near, and one of zoom 15 every 10 m, as Mapzen's are read (elevation/mapzen.ts) */
const SIDE = 128
const FINEST: Record<ElevationSource, number> = { SRTM: 13, Mapzen: 15, Fused: 13 }
/** cells that were on their way are asked for again after this long */
const AGAIN_MS = 4000
/** a finer tile comes this long after the coarsest one of its ground, and no longer waits for one than the second number */
const AFTER_MS = 60, WAIT_MS = 2000
/** the maps whose ground is made of the heights, and those that have the terrain's colors, which a flat one has too */
const maps = new Set<GlMap>(), colored = new Set<GlMap>()
let version = 0, again: ReturnType<typeof setTimeout> | undefined

/**
 * The coarsest tile whose heights are of the elevation service's cells: one of zoom 9 is over four one-degree cells at most,
 * which the service reads and fetches. It is the tile MapLibre keeps under every finer one, and draws a place with while that
 * place's own heights are on their way (TerrainTileManager.getSourceTile), as TP's 3D map starts a tile from its nearest
 * ancestor with heights (TerrainQuadtree.Request, whose roots are of this zoom too).
 *
 * Coarser ones are of the world's own tiles (services elevation/grid.ts coarse). MapLibre draws the far ground of a tilted map
 * with them, the coarser the further, and reads from them how high the ground stands as it chooses what is in view (6.22
 * TileManager._addTerrainIdealTiles). There were none: that ground stood at sea level, also where it is five kilometers up,
 * and which of it was that coarse changed with every turn and tilt, so it went and came.
 */
const LOWEST = 9
const tiles = (): string[] => [`dem://${version}/{z}/{x}/{y}`]
export const demSource = (from = elevationSource(readSetting(ELEVATION_SOURCE, ''))): RasterDEMSourceSpecification =>
  ({ type: 'raster-dem', tiles: tiles(), tileSize: 256, encoding: 'terrarium', minzoom: 0, maxzoom: FINEST[from] })
/**
 * The same heights for the terrain's colors (PropagationLayer.tsx), in which sea and what isn't known have none (NO_HEIGHT). A
 * source of its own, too, as one that the ground is made of is loaded coarser than what is seen of it. As coarse as the ground's
 * for the far end of a tilted map: from zoom 9 on, the colors ended where that one's coarser tiles began.
 */
export const COLORS = 'terrain-colors'
const colorTiles = (): string[] => [`dem://${version}/known/{z}/{x}/{y}`]
const colorSource = (): RasterDEMSourceSpecification => ({ ...demSource(), tiles: colorTiles() })

/** Heights as Terrarium has them: red and green the whole meters above -32768, blue the 256ths. Sea and what isn't known are at `none`. */
export function terrarium(heights: Float32Array, none = 0): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(heights.length * 4)
  for (let i = 0; i < heights.length; i++) {
    const h = heights[i]!, v = (Number.isFinite(h) ? h : none) + 32768, whole = Math.floor(v)
    out[i * 4] = whole >> 8
    out[i * 4 + 1] = whole & 255
    out[i * 4 + 2] = Math.floor((v - whole) * 256)
    out[i * 4 + 3] = 255
  }
  return out
}

interface At { z: number; x: number; y: number }
/**
 * The tiles of each source that lack heights which are on their way, until they have them: they alone are asked for again, where
 * they are in view, and not all there are, which had the whole ground made anew every few seconds. The latest LACKING of them.
 */
const lacking = { [DEM]: new Map<string, At>(), [COLORS]: new Map<string, At>() }, LACKING = 1000
function lacks(source: keyof typeof lacking, key: string, at: At | undefined): void {
  const of = lacking[source]
  of.delete(key)
  if (!at) return
  of.set(key, at)
  if (of.size > LACKING) of.delete(of.keys().next().value!)
  again ??= setTimeout(refresh, AGAIN_MS)
}
/** how many of the ground's tiles wait for heights of their own */
export const waitingHeights = (): number => lacking[DEM].size
function refresh(): void {
  again = lacking[DEM].size + lacking[COLORS].size > 0 ? setTimeout(refresh, AGAIN_MS) : undefined
  for (const [source, on] of [[DEM, maps], [COLORS, colored]] as const) {
    for (const m of on) try { if (lacking[source].size > 0 && m.getSource(source)) m.refreshTiles(source, [...lacking[source].values()]) } catch { /* gone */ }
  }
}

/** the coarsest tiles that are on their way, each until a moment after it is there */
const coming = new Map<string, Promise<void>>()
/** The tiles that had every height, the latest MOST of them: asked for again with the rest, they are not worked out again. */
const whole = new Map<string, Uint8ClampedArray<ArrayBuffer>>(), MOST = 300

/**
 * Heights that are not known yet take the nearest known one of their row, a row with none the nearest row's: the ground goes
 * on level from where it is known, and does not drop to the sea. False where none is known. TP starts a tile whose heights
 * have not come from its ancestor's, and from the ground's height by the camera (TerrainQuadtree.Request, FallbackHeights).
 */
export function fill(heights: Float32Array, side: number): boolean {
  let rows = 0
  const known = new Uint8Array(side)
  for (let y = 0; y < side; y++) {
    const row = y * side
    let last = NaN
    for (let x = 0; x < side; x++) {
      if (Number.isFinite(heights[row + x]!)) last = heights[row + x]!
      else if (Number.isFinite(last)) heights[row + x] = last
    }
    if (!Number.isFinite(last)) continue
    for (let x = side - 1; x >= 0; x--) {
      if (Number.isFinite(heights[row + x]!)) last = heights[row + x]!
      else heights[row + x] = last
    }
    known[y] = 1
    rows++
  }
  if (!rows) return false
  for (let y = 0; y < side; y++) {
    if (known[y]) continue
    let from = -1
    for (let d = 1; d < side && from < 0; d++) from = known[y - d] ? y - d : known[y + d] ? y + d : -1
    heights.copyWithin(y * side, from * side, (from + 1) * side)
  }
  return true
}

/**
 * A tile's heights as a picture; none where they are all still on their way, and the coarser tile's stand in for them. `known`:
 * those alone that are there, and no others in the place of the rest.
 */
async function heights(z: number, x: number, y: number, known = false): Promise<ImageBitmap | null> {
  const key = `${z}/${x}/${y}`, had = whole.get(key)
  if (had) return createImageBitmap(new ImageData(had, SIDE, SIDE))
  const area = tileBounds(z, x, y)
  // without the services, or their heights, the ground is level: a map with no terrain beats none
  const grid = await services.call('elevation.grid', { area, columns: SIDE, rows: SIDE, ...(z < LOWEST && { coarse: true }) }).catch(() => undefined)
  lacks(known ? COLORS : DEM, key, grid?.loading ? { z, x, y } : undefined)
  if (grid?.loading) {
    if (known ? !grid.heights.some(Number.isFinite) : !fill(grid.heights, SIDE)) return null
  }
  const bytes = grid ? terrarium(grid.heights, known ? NO_HEIGHT : 0) : terrarium(new Float32Array(SIDE * SIDE).fill(NaN), known ? NO_HEIGHT : 0)
  if (grid && !grid.loading && grid.heights.every(Number.isFinite)) {
    whole.set(key, bytes)
    if (whole.size > MOST) whole.delete(whole.keys().next().value!)
  }
  return createImageBitmap(new ImageData(bytes, SIDE, SIDE))
}

/** The heights come from another source: the ground of every map is made anew, as fine as that one has it. */
function changed(from: ElevationSource): void {
  whole.clear()
  coming.clear()
  for (const of of Object.values(lacking)) of.clear()
  version++
  for (const m of maps) {
    try {
      m.setTerrain(null)
      m.removeSource(DEM)
      m.addSource(DEM, demSource(from))
      m.setTerrain({ source: DEM, exaggeration: 1 })
    } catch { /* gone */ }
  }
}

/** MapLibre's answer for a tile that has nothing: it draws the ground there with the coarser tile's heights (RasterDEMTileSource.loadTile) */
const NONE = new ArrayBuffer(0)
let registered = false
function register(): void {
  if (registered) return
  registered = true
  services.on('elevation', changed)
  addProtocol(DEM, async ({ url }) => {
    const [z, x, y] = url.split('/').slice(-3).map(Number) as [number, number, number]
    if (url.includes('/known/')) return { data: (await heights(z, x, y, true)) ?? NONE }
    if (z <= LOWEST) {
      const key = `${z}/${x}/${y}`, data = heights(z, x, y)
      const there = data.then(() => sleep(AFTER_MS), () => undefined).then(() => { if (coming.get(key) === there) coming.delete(key) })
      coming.set(key, there)
      return { data: (await data) ?? NONE }
    }
    // After the coarsest tile of its ground, which the map asks for first (around.ts): until that one is there the ground
    // beside this tile is at sea level, and this one alone at its height would stand over it as a block
    const by = z - LOWEST, coarse = coming.get(`${LOWEST}/${x >> by}/${y >> by}`)
    const [data] = await Promise.all([heights(z, x, y), coarse && within(coarse, WAIT_MS)])
    return { data: data ?? NONE }
  })
}

/** The map's terrain is on or off. Its source stays, so that the tiles it has are there the next time. */
export function setTerrain(map: GlMap, on: boolean): void {
  register()
  if (on) {
    maps.add(map)
    if (!map.getSource(DEM)) map.addSource(DEM, demSource())
    if (!map.getTerrain()) map.setTerrain({ source: DEM, exaggeration: 1 })
  } else {
    maps.delete(map)
    if (map.getTerrain()) map.setTerrain(null)
  }
}
/** Puts the heights for the terrain's colors on a map, anew if it has them, or takes them off it. */
export function setColors(map: GlMap, on: boolean): void {
  if (map.getSource(COLORS)) map.removeSource(COLORS)
  if (!on) return void colored.delete(map)
  register()
  colored.add(map)
  map.addSource(COLORS, colorSource())
}
export const forget = (map: GlMap): void => {
  maps.delete(map)
  colored.delete(map)
}

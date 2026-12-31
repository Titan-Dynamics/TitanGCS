/** Heights for the propagation layers: a grid for the terrain colors, and the line of sight's. */
import type { MapArea, TerrainGrid } from '@tgcs/core/api/services.ts'
import { coverage, farthest, type Coverage, type Sight } from '@tgcs/core/propagation/index.ts'
import { wrap180 } from '@tgcs/core/util/math.ts'
import { latOfY, mercatorY, metersPerWorld } from '@tgcs/core/util/mercator.ts'
import { pause } from '../pause.ts'
import type { Elevation } from './elevation.ts'
import { zoomFor } from './mapzen.ts'

/** More one-degree cells than this and none is read: at 26 MB each that is a world map, whose colors would say nothing. */
const MOST_CELLS = 30
/** Cells that are missing are fetched only for a view this small. */
const FETCH_CELLS = 6
/** Fused: a grid as fine as Mapzen's tiles of this zoom has SRTM's heights, one every 38 m or so; what is coarser is seen from too far for them. The map's own tiles are a zoom deeper. */
const NEAR = 11

/**
 * Heights at the middles of `columns` by `rows` cells of an area as the map shows it. NaN is sea, or not known. `coarse`: of
 * the world's own tiles and not of cells: ground too wide for those.
 */
export async function terrainGrid(elevation: Elevation, area: MapArea, columns: number, rows: number, signal: AbortSignal, coarse = false): Promise<TerrainGrid> {
  const lngs = Float64Array.from({ length: columns }, (_, i) => area.west + ((area.east - area.west) * (i + 0.5)) / columns)
  const top = mercatorY(area.north)
  const bottom = mercatorY(area.south)
  const lats = Float64Array.from({ length: rows }, (_, i) => latOfY(top + ((bottom - top) * (i + 0.5)) / rows))
  const count = (v: Float64Array) => new Set(v.map(Math.floor)).size, cells = count(lngs) * count(lats)
  // Mapzen's tiles are as fine as the grid is. By the first and the last places: the area's own edge is the next tile's too
  const zoom = zoomFor((area.east - area.west) / 360 / columns), ends = { west: lngs[0]!, east: lngs.at(-1)!, north: lats[0]!, south: lats.at(-1)! }
  const fused = elevation.source === 'Fused', done = (heights: Float32Array, loading: boolean): TerrainGrid => ({ heights, loading: loading && !signal.aborted, tooWide: false })
  if (coarse || (fused && zoom < NEAR)) {
    // Of the world's own tiles, whichever source is chosen, one as coarse as the grid is or a few: the ground of a tilted map's far
    // end, whose tiles are too wide for cells. It had no heights, and stood at sea level: a plateau five kilometers up was under the
    // hills before it, and came up as the map was turned and its tiles were finer ones. A place those tiles don't have, as without
    // the internet, has what a cell on disk has of it, where the area is narrow enough for cells to be read. Fused's, nearer, has the
    // person's own files first, and land that lies lower than the sea where a cell on disk tells it. No cell is fetched for any.
    const whole = await elevation.prepare(ends, zoom, 'Mapzen'), narrow = cells <= MOST_CELLS
    const { heights } = await elevation.grid(lats, lngs, 'never', { zoom, from: 'Mapzen', own: !coarse, low: !coarse && narrow, cells: narrow })
    return done(heights, !whole)
  }
  if (cells > MOST_CELLS) return { heights: new Float32Array(columns * rows).fill(NaN), loading: false, tooWide: true }
  const fetch = cells <= FETCH_CELLS ? 'later' : 'never'
  let whole = fused || (await elevation.prepare(ends, zoom))
  const { heights, unknown } = await elevation.grid(lats, lngs, fetch, { zoom, from: elevation.source === 'Mapzen' ? 'Mapzen' : 'SRTM' })
  // Fused: Mapzen's until the cell is there, and for good where SRTM has none
  if (fused && heights.some(Number.isNaN)) {
    whole = await elevation.prepare(ends, zoom, 'Mapzen')
    const rest = await elevation.grid(lats, lngs, 'never', { zoom, from: 'Mapzen', own: false, low: false, cells: false })
    for (let i = 0; i < heights.length; i++) if (Number.isNaN(heights[i]!)) heights[i] = rest.heights[i]!
  }
  // on its way only where a height of its own is not known: one that has them all is not asked for again every few seconds
  // for a cell far from it that is being fetched, or that failed
  return done(heights, (unknown && elevation.fetching) || !whole)
}

export async function sight(elevation: Elevation, asked: Sight, signal: AbortSignal): Promise<Coverage> {
  // a longer range than the Earth's curve leaves is looked at no coarser for that
  const { home } = asked, s = { ...asked, range: Math.min(asked.range, farthest(home.alt + asked.antenna, Math.max(asked.altitude, home.alt + asked.antenna))) }
  // some eight of Mapzen's tiles across, however far it goes
  const zoom = zoomFor(Math.max(s.range, 1) / 4 / 256 / metersPerWorld(s.home.lat)), far = s.range / (metersPerWorld(0) / 360), wide = far / Math.cos((s.home.lat * Math.PI) / 180)
  const area = { west: s.home.lng - wide, east: s.home.lng + wide, south: s.home.lat - far, north: s.home.lat + far }
  // Far out it has the world's own tiles, by the same rules as terrainGrid: no cell is fetched, and one on disk stands in where they are few
  const cells = (Math.floor(area.east) - Math.floor(area.west) + 1) * (Math.floor(area.north) - Math.floor(area.south) + 1), narrow = cells <= MOST_CELLS
  const coarse = !narrow || (elevation.source === 'Fused' && zoom < NEAR), from = coarse ? 'Mapzen' : elevation.source
  await elevation.prepare(area, zoom, from)
  let n = 0
  return coverage(s, async (lat, lng) => {
    if (++n % 2000 === 0) await pause()
    return (await elevation.altitude(lat, wrap180(lng), coarse ? 'never' : 'later', { zoom, from, low: !coarse, cells: narrow }))?.alt ?? null
  }, signal)
}

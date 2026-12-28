/** Heights for the propagation layers: a grid for the terrain colors, and the line of sight's. */
import type { MapArea, TerrainGrid } from '@tgcs/core/api/services.ts'
import { coverage, type Coverage, type Sight } from '@tgcs/core/propagation/index.ts'
import { latOfY, mercatorY, metersPerWorld } from '@tgcs/core/util/mercator.ts'
import { pause } from '../pause.ts'
import type { Elevation } from './elevation.ts'
import { zoomFor } from './mapzen.ts'

/** More one-degree cells than this and none is read: at 26 MB each that is a world map, whose colors would say nothing. */
const MOST_CELLS = 30
/** Cells that are missing are fetched only for a view this small. */
const FETCH_CELLS = 6

/** Heights at the middles of `columns` by `rows` cells of an area as the map shows it. NaN is sea, or not known. */
export async function terrainGrid(elevation: Elevation, area: MapArea, columns: number, rows: number, signal: AbortSignal): Promise<TerrainGrid> {
  const heights = new Float32Array(columns * rows).fill(NaN)
  const lngs = Float64Array.from({ length: columns }, (_, i) => area.west + ((area.east - area.west) * (i + 0.5)) / columns)
  const top = mercatorY(area.north)
  const bottom = mercatorY(area.south)
  const lats = Float64Array.from({ length: rows }, (_, i) => latOfY(top + ((bottom - top) * (i + 0.5)) / rows))
  const spans = (v: Float64Array) => {
    const out: [number, number][] = []
    for (let i = 0; i < v.length; i++) {
      if (i === 0 || Math.floor(v[i]!) !== Math.floor(v[i - 1]!)) out.push([i, i])
      out.at(-1)![1] = i + 1
    }
    return out
  }
  const across = spans(lngs)
  const down = spans(lats)
  const cells = across.length * down.length
  if (cells > MOST_CELLS) return { heights, loading: false, tooWide: true }
  // Mapzen's tiles are as fine as the grid is. By the first and the last places: the area's own edge is the next tile's too
  const zoom = zoomFor((area.east - area.west) / 360 / columns), whole = await elevation.prepare({ west: lngs[0]!, east: lngs.at(-1)!, north: lats[0]!, south: lats.at(-1)! }, zoom)
  if (signal.aborted) return { heights, loading: false, tooWide: false }
  // a cell at a time, so that no more than one needs to be in memory
  let points = 0, unknown = false
  for (const [y1, y2] of down) {
    for (const [x1, x2] of across) {
      for (let y = y1; y < y2; y++) {
        for (let x = x1; x < x2; x++) {
          const a = await elevation.altitude(lats[y]!, lngs[x]!, cells <= FETCH_CELLS ? 'later' : 'never', { zoom })
          if (a && a.source !== 'Ocean') heights[y * columns + x] = a.alt
          unknown ||= !a
        }
        if ((points += x2 - x1) > 2000) {
          points = 0
          await pause()
          if (signal.aborted) return { heights, loading: false, tooWide: false }
        }
      }
    }
  }
  // on its way only where a height of its own is not known: one that has them all is not asked for again every few seconds
  // for a cell far from it that is being fetched, or that failed
  return { heights, loading: (unknown && elevation.fetching) || !whole, tooWide: false }
}

export async function sight(elevation: Elevation, s: Sight, signal: AbortSignal): Promise<Coverage> {
  // some eight of Mapzen's tiles across, however far it goes
  const zoom = zoomFor(Math.max(s.range, 1) / 4 / 256 / metersPerWorld(s.home.lat)), far = s.range / (metersPerWorld(0) / 360), wide = far / Math.cos((s.home.lat * Math.PI) / 180)
  await elevation.prepare({ west: s.home.lng - wide, east: s.home.lng + wide, south: s.home.lat - far, north: s.home.lat + far }, zoom)
  let n = 0
  return coverage(s, async (lat, lng) => {
    if (++n % 2000 === 0) await pause()
    return (await elevation.altitude(lat, lng, 'later', { zoom }))?.alt ?? null
  }, signal)
}

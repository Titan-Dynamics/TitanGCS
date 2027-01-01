import { flatDistance, type LatLng, type LatLngAlt } from '@tgcs/core/mission/geodesy.ts'
import { overTerrain, type MissionOverlay } from '@tgcs/core/mission/overlay.ts'
import { SEGMENT, type Segment } from '@tgcs/core/mission/segments.ts'
import type { LngLat } from './MapView.tsx'

/** The leg to a waypoint, as the mission has it: not an alternate's, nor a bookmark's. */
export const legTo = (overlay: Pick<MissionOverlay, 'segments'>, current: number): Segment | undefined => overlay.segments.find((s) => s.end !== undefined && s.end.index + 1 === current && !(s.flags & (SEGMENT.ALTERNATE | SEGMENT.FROM_BOOKMARK)))
/** Where a vehicle that flies to waypoint `current` is going: the end of the leg to it, or the waypoint's own place. None for an item without one. */
export function goingTo(overlay: Pick<MissionOverlay, 'segments' | 'markers'>, current: number): LngLat | undefined {
  if (current <= 0) return undefined
  const end = legTo(overlay, current)?.path.at(-1) ?? overlay.markers.find((m) => m.number === current)
  return end && { lat: end.lat, lng: end.lng }
}

/** A path up to its point nearest to `at`. Flat about there, which a leg is short enough for. */
export function pathTo(path: readonly LngLat[], at: LngLat): LngLat[] {
  const wide = Math.cos((at.lat * Math.PI) / 180)
  let best = { far: Infinity, i: 0, point: path[0] }
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!
    const dx = (b.lng - a.lng) * wide, dy = b.lat - a.lat, px = (at.lng - a.lng) * wide, py = at.lat - a.lat
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1))), far = Math.hypot(px - t * dx, py - t * dy)
    if (far < best.far) best = { far, i, point: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) } }
  }
  return best.point ? [...path.slice(0, best.i), best.point] : []
}

/** How far the vehicle goes, in meters, before the line from it is worked out again, and the grid its ground is asked for on, in parts of a degree: about 10 m, so that a line that moves doesn't ask for new places all the time. */
const MOVED = 10, GRID = 1e4
/**
 * The line from the vehicle to where it is going, for one that is drawn every frame: straight, or over the terrain to an altitude
 * in its frame, `above` meters over the ground.
 */
export function lineAhead(): (from: LatLngAlt, to: LatLngAlt, above: number | undefined, ground: (p: LatLng) => number | undefined) => LatLngAlt[] {
  let was: { from: LatLngAlt; to: LatLngAlt; above: number; ground: unknown; between: LatLngAlt[] } | undefined
  return (from, to, above, ground) => {
    if (above === undefined) return [from, to]
    if (!was || was.above !== above || was.ground !== ground || flatDistance(was.to, to) > 0.1 || Math.abs(was.to.alt - to.alt) > 0.1 || flatDistance(was.from, from) > MOVED) {
      const near = (p: LatLng) => ground({ lat: Math.round(p.lat * GRID) / GRID, lng: Math.round(p.lng * GRID) / GRID }), under = near(from)
      const line = under === undefined ? [] : overTerrain([from, to], [from.alt, to.alt], [from.alt - under, above], near)
      was = { from, to, above, ground, between: line.slice(1, -1) }
    }
    return [from, ...was.between, to]
  }
}

/** Where a vehicle at one height can be seen from the antenna at home, over the terrain. TP ExtLibs/Utilities/SightGen.cs */
import { distance, EARTH_RADIUS, newpos } from '../mission/geodesy.ts'

export interface Sight {
  home: { lat: number; lng: number; alt: number }
  /** above sea level, m; 0 is not known, and then it is taken as just high enough to be seen from home */
  altitude: number
  /** of the antenna above the ground, m */
  antenna: number
  range: number
  /** what the line of sight must pass the ground by, m */
  clearance: number
}
export interface Coverage { outline: { lat: number; lng: number }[]; /** terrain was missing, so the outline may grow */ missing: boolean }
/** Ground height; null when it isn't known. */
export type Ground = (lat: number, lng: number) => Promise<number | null>

/** Every this many meters the ground is compared with the line of sight, and farther apart where the way would take more than `MOST`: a long one takes no more time than that. */
const SAMPLE = 10, MOST = 2000
/** how many ways it looks from home, a degree apart */
const WAYS = 360
/** The ground falls away from a straight line, and radio bends after it: as over an Earth a third larger (ITU-R P.453, the standard atmosphere). */
const BENT = 2 * (4 / 3) * EARTH_RADIUS
/** m above sea level that no ground is much lower than, with room for a home whose height is not the terrain's */
const LOWEST = -1000
/** m: nothing at that height is seen from farther, whatever the ground is like. Both above sea level. */
export const farthest = (eye: number, target: number): number => Math.sqrt(BENT * Math.max(0, eye - LOWEST)) + Math.sqrt(BENT * Math.max(0, target - LOWEST))

export async function coverage(s: Sight, ground: Ground, signal?: AbortSignal): Promise<Coverage> {
  const { home } = s
  const at = await ground(home.lat, home.lng)
  if (at === null) return { outline: [], missing: true }
  let altitude = s.altitude || home.alt + Math.max(s.antenna, s.clearance) + 0.1
  // terrain and the vehicle's own altitude rarely agree; home is where both are known
  altitude += at - home.alt
  const eye = at + s.antenna
  const target = altitude - s.clearance
  let missing = false
  const outline: { lat: number; lng: number }[] = []
  for (let way = 0; way < WAYS; way++) {
    if (signal?.aborted) break
    const end = newpos(home, way, s.range)
    const length = distance(home, end)
    const points = Math.trunc(length / Math.max(SAMPLE, length / MOST)) + 1
    let horizon = -Infinity
    let seen = { lat: home.lat, lng: home.lng }
    for (let a = 1; a <= points; a++) {
      const lat = home.lat + ((end.lat - home.lat) * a) / points
      const lng = home.lng + ((end.lng - home.lng) * a) / points
      const d = (length * a) / points
      const alt = await ground(lat, lng)
      if (alt === null) {
        missing = true
        break
      }
      const below = eye + (d * d) / BENT
      if (alt >= target || (target - below) / d < horizon) break
      horizon = Math.max(horizon, (alt - below) / d)
      seen = { lat, lng }
    }
    const last = outline.at(-1)
    if (last?.lat !== seen.lat || last.lng !== seen.lng) outline.push(seen)
  }
  if (outline.length > 1) outline.push(outline[0]!)
  return { outline, missing }
}

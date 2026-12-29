/**
 * Places to start the simulator at: those built in, of which the first is the default, the person's own, under
 * `sitl_saved_locations`, and ArduPilot's.
 */
import { ardupilotPlaces } from './ardupilot-places.ts'

export interface Place { Name: string; Lat: number; Lng: number; Heading: number }
export const firstPlace: Place = { Name: 'Apollo XI Field', Lat: 34.174424, Lng: -118.480992, Heading: 323 }
/** Their names are taken: one saved under the same name is this one. */
/** a valley floor with a mountain beside it: where the demo flight is (demo.ts) */
export const valleyPlace: Place = { Name: 'Mt.Si View Park', Lat: 47.501568, Lng: -121.794673, Heading: 80 }
export const builtInPlaces: readonly Place[] = [firstPlace, valleyPlace,
  { Name: 'Markham Field', Lat: 26.125254, Lng: -80.348084, Heading: 315 }]

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()
const builtIn = (name: string) => builtInPlaces.find((p) => same(p.Name, name))
export function parsePlaces(json: string): Place[] {
  try {
    const list: unknown = JSON.parse(json || '[]')
    if (!Array.isArray(list)) return []
    return (list as Partial<Place>[]).filter((p): p is Place => typeof p?.Name === 'string' && Number.isFinite(p.Lat) && Number.isFinite(p.Lng))
      .map((p) => ({ Name: p.Name, Lat: p.Lat, Lng: p.Lng, Heading: Number.isFinite(p.Heading) ? p.Heading : 0 }))
      .filter((p) => !builtIn(p.Name))
  } catch {
    return []
  }
}
/** ArduPilot's, which can't be removed. */
export const givenPlaces: readonly Place[] = ardupilotPlaces.map(([Name, Lat, Lng, Heading]) => ({ Name, Lat, Lng, Heading }))
/** Those built in, the person's own, then ArduPilot's: one of those the person has a place of the same name as gives way to it. */
export const allPlaces = (own: readonly Place[]): Place[] => [...builtInPlaces, ...own, ...givenPlaces.filter((g) => !own.some((p) => same(p.Name, g.Name)))]
/** One of the same name, whatever its case, is replaced. */
export const addPlace = (list: readonly Place[], p: Place): Place[] => [...list.filter((x) => !same(x.Name, p.Name)), p]
export function checkName(text: string): string | undefined {
  if (!text.trim()) return 'Location name cannot be empty.'
  const taken = builtIn(text.trim())
  return taken && `Cannot overwrite the default ${taken.Name} location.`
}
/** The heading from home to a point of the screen so far right of it and so far below it, in whole degrees, 0 to 359. */
export const headingTo = (right: number, down: number): number => (Math.round((Math.atan2(right, -down) * 180) / Math.PI) + 360) % 360

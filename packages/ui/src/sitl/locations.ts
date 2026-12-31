/**
 * Places to start the simulator at: those built in, of which the first is the default, the person's own, under
 * `sitl_saved_locations`, and ArduPilot's.
 */
import { flatDistance } from '@tgcs/core/mission/geodesy.ts'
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
/** how near a place home is to be at it, in meters: about a field's length */
export const AT = 500
/**
 * The place home is at, which the list of places shows: the one of this name, that was chosen last, if home is that near it,
 * else the nearest that is; none where home is far from them all. By the maintainer: the list said Apollo XI Field with home
 * anywhere in the world.
 */
export function placeAt(places: readonly Place[], home: { lat: number; lng: number }, name?: string): Place | undefined {
  const far = (p: Place): number => flatDistance({ lat: p.Lat, lng: p.Lng }, home)
  const named = places.find((p) => p.Name === name)
  if (named && far(named) <= AT) return named
  let best: Place | undefined, least = AT
  for (const p of places) {
    const d = far(p)
    if (d <= least) [best, least] = [p, d]
  }
  return best
}
/** One of the same name, whatever its case, is replaced. */
export const addPlace = (list: readonly Place[], p: Place): Place[] => [...list.filter((x) => !same(x.Name, p.Name)), p]
export function checkName(text: string): string | undefined {
  if (!text.trim()) return 'Location name cannot be empty.'
  const taken = builtIn(text.trim())
  return taken && `Cannot overwrite the default ${taken.Name} location.`
}
/** Where the end of a heading's line is on the screen, so far right of home and so far below it; undefined behind the eye. */
export type End = (heading: number) => { x: number; y: number } | undefined
/** On a map seen from above with north up. */
export const flat = (reach: number): End => (h) => ({ x: Math.sin((h * Math.PI) / 180) * reach, y: -Math.cos((h * Math.PI) / 180) * reach })
/** From one heading to another the short way round: `part` of the way, 0 to 1. */
export const turned = (from: number, to: number, part: number): number => (part >= 1 ? to : from + (((((to - from) % 360) + 540) % 360) - 180) * part)
/** The heading whose line on the screen goes from home the way a point does that is so far right of it and so far below it, in whole degrees, 0 to 359. */
export function headingTo(right: number, down: number, end: End = flat(1)): number {
  let best = 0, most = -Infinity
  for (let h = 0; h < 360; h++) {
    const p = end(h), along = p ? (p.x * right + p.y * down) / Math.hypot(p.x, p.y) : -Infinity
    if (along > most) [best, most] = [h, along]
  }
  return best
}

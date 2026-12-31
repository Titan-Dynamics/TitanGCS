import { useSyncExternalStore } from 'react'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { fastRef, readField, readSetting, useVehicles } from '../stores/index.ts'
import type { LngLat } from './MapView.tsx'
import { DrawnWay, growTrack, type Flown } from './track-math.ts'

/**
 * The way each vehicle came while it was armed, kept for as long as the app runs, whichever page is open. TP keeps
 * NUM_tracklength points (200), one each 0.3 s, and its 3D map's trail is of the armed vehicle only (Overlays/TrailOverlay.cs):
 * so is this one, by the maintainer, which keeps the place a vehicle says before it has a fix out of it.
 */
/** `alt`: above home, as the vehicle says it */
export type TrackPoint = LngLat & Flown
const tracks = new Map<VehicleKey, TrackPoint[]>(), ways = new Map<VehicleKey, DrawnWay>()
const listeners = new Set<() => void>()
const empty: TrackPoint[] = []
let timer: ReturnType<typeof setInterval> | undefined

function tick(): void {
  const limit = Math.max(2, readSetting('NUM_tracklength', 200))
  let any = false
  for (const key of Object.keys(useVehicles.getState().vehicles)) {
    const f = fastRef(key).current
    // of the armed vehicle only
    if (!f || readField<boolean>('armed', key) !== true) continue
    const next = growTrack(tracks.get(key) ?? empty, ways.get(key), f, limit, performance.now())
    if (next) {
      tracks.set(key, next)
      any = true
    }
  }
  if (any) for (const l of listeners) l()
}
/** Where a map draws an armed vehicle as it eases its movement, `alt` above home; none where it is drawn as it says. */
export function drawnAt(key: VehicleKey, at: TrackPoint | undefined): void {
  if (!at) return void ways.delete(key)
  let way = ways.get(key)
  if (!way) ways.set(key, (way = new DrawnWay()))
  way.add(at, performance.now())
}
/** The way it was drawn after a point of its track. */
export const drawnSince = (key: VehicleKey, from: TrackPoint): readonly TrackPoint[] => ways.get(key)?.since(from) ?? empty
/** Starts recording. Called once, by the app. */
export function recordTracks(): void {
  timer ??= setInterval(tick, 300)
}
/** The path flown, gone from the map: a log that is played starts, or jumps. */
export function clearTrack(key?: VehicleKey): void {
  if (key === undefined) tracks.clear()
  else tracks.delete(key)
  for (const l of listeners) l()
}
const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => { listeners.delete(cb) }
}
const deaf = () => () => undefined
/** A vehicle's way. `live`: rendered again as it grows; else as it is at each render, as when its screen is back in sight. */
export const useTrack = (key: VehicleKey | undefined, live = true): readonly TrackPoint[] =>
  useSyncExternalStore(live ? subscribe : deaf, () => (key === undefined ? empty : tracks.get(key) ?? empty))

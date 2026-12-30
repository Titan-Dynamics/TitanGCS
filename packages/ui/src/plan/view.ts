/** Moving the map: to the plan, the vehicle, a place. TP FlightPlanner.MapOverlay.cs ZoomToFit. */
import { LngLatBounds, type Map as GlMap } from 'maplibre-gl'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { newpos, type LatLng } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { showMessage } from '../components/index.ts'
import { askPlace } from '../map/find.ts'
import { swipeTo } from '../map/swipe.ts'
import { editor, usePlanScreen } from './context.ts'
import { vehiclePosition } from './edit.ts'
import { placeHome } from './state.ts'

// what stands on the map keeps this much of it: the buttons left and right, the bars above and below, and a pin's own size
const CLEAR = { left: 60 + 24, right: 60 + 24, top: 56 + 42, bottom: 50 + 14 }
/** The profile's height, as it is now */
export const below = { height: 0 }

/** MapLibre's zoom is one less than everyone else's. */
const MAX = 19
export function fit(map: GlMap, points: readonly LatLng[]): void {
  const first = points[0]
  if (!first) return
  const bounds = new LngLatBounds()
  for (const p of points) bounds.extend([p.lng, p.lat])
  const sw = bounds.getSouthWest(), ne = bounds.getNorthEast()
  const { clientWidth: w, clientHeight: h } = map.getContainer()
  const bottom = CLEAR.bottom + below.height
  // a map smaller than what stands on it gets what it can
  const padding = w > CLEAR.left + CLEAR.right + 80 && h > CLEAR.top + bottom + 60 ? { ...CLEAR, bottom } : 20
  if (sw.lng === ne.lng && sw.lat === ne.lat) return void map.easeTo({ center: [first.lng, first.lat], zoom: Math.max(16, map.getZoom()), duration: 400 })
  map.fitBounds(bounds, { padding, maxZoom: MAX, duration: 400 })
}
/** Every place a list of items takes up, circles with their size. */
export function placesOf(items: readonly MissionItem[]): LatLng[] {
  return items.filter((i) => i.lat !== 0 || i.lng !== 0).flatMap((i) =>
    i.command === MAV_CMD.FENCE_CIRCLE_INCLUSION || i.command === MAV_CMD.FENCE_CIRCLE_EXCLUSION ? [0, 90, 180, 270].map((b) => newpos({ lat: i.lat, lng: i.lng }, b, i.p1)) : [{ lat: i.lat, lng: i.lng }])
}
const map = () => usePlanScreen.getState().map
export function zoomToPlan(): void {
  const m = map(), places = placesOf(editor.items())
  if (!m) return
  // home is part of a mission; without one it is all there is
  fit(m, [...(editor.home && (editor.type === 0 || !places.length) ? [editor.home] : []), ...places])
}
export function zoomToVehicle(): void {
  const at = vehiclePosition()
  if (at) goTo(at)
  else void showMessage('Zoom to', 'Invalid location')
}
export function zoomToHome(): void {
  if (editor.home) goTo(editor.home)
  else void showMessage('Zoom to', 'Invalid location')
}
/** There, and near enough to see it. */
export const goTo = (at: LatLng): void => void map()?.easeTo({ center: [at.lng, at.lat], zoom: Math.max(16, map()!.getZoom()), duration: 400 })
/** One given by its coordinates is where the plan's home goes, too. */
export async function findLocation(): Promise<void> {
  const place = await askPlace(), m = map()
  if (!place) return
  if (m) swipeTo(m, place, 16)
  if (place.typed) await placeHome({ lat: place.lat, lng: place.lng })
}

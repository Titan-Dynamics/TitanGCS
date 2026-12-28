/** Where the map's camera is, and how a place is seen from there. */
import type { Map as GlMap } from 'maplibre-gl'
import { northEastOf } from '@tgcs/core/mission/geodesy.ts'
import { DEG } from '@tgcs/core/util/math.ts'
import { eyeDistance, eyeOf } from './views.ts'

/** Where the map's camera is: its place, and meters above sea level. */
export function cameraEye(map: GlMap): { lat: number; lng: number; alt: number } {
  const c = map.getCenter(), fov = map.getVerticalFieldOfView()
  return eyeOf({ lat: c.lat, lng: c.lng, alt: map.getCenterElevation(), d: eyeDistance(map.getZoom(), fov, c.lat, map.getContainer().clientHeight || 1), bearing: map.getBearing(), pitch: map.getPitch(), roll: 0, fov })
}
/** How many of the screen's pixels a meter is at a place, seen square on: by how far it is from the camera, whichever side of it. */
export function pixelsPerMeter(map: GlMap, at: { lat: number; lng: number; alt: number }): number {
  const eye = cameraEye(map), { north, east } = northEastOf(at, eye)
  const far = Math.hypot(north, east, at.alt - eye.alt)
  return (map.getContainer().clientHeight || 1) / 2 / (Math.tan((map.getVerticalFieldOfView() * DEG) / 2) * Math.max(far, 0.01))
}

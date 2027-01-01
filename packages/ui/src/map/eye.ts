/** Where the map's camera is, and how a place is seen from there. */
import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { northEastOf } from '@tgcs/core/mission/geodesy.ts'
import { DEG } from '@tgcs/core/util/math.ts'
import { drawnAlt } from './quality.ts'
import { onMap, type View } from './views.ts'

/** A place so many meters along a view's look past what it looks at, or before it: less than 0. */
export function along(v: Pick<View, 'lat' | 'lng' | 'alt' | 'bearing' | 'pitch'>, by: number): { lat: number; lng: number; alt: number } {
  // In the map's own measure, whose meter is a thousandth another than that of the distances here: a point 600 m on worked out
  // by those had the look pass 7 cm beside the vehicle, a quarter of a small one's length
  const at = MercatorCoordinate.fromLngLat([v.lng, v.lat], v.alt), each = by * at.meterInMercatorCoordinateUnits(), flat = Math.sin(v.pitch * DEG) * each
  const there = new MercatorCoordinate(at.x + Math.sin(v.bearing * DEG) * flat, at.y - Math.cos(v.bearing * DEG) * flat, at.z - Math.cos(v.pitch * DEG) * each), { lat, lng } = there.toLngLat()
  return onMap({ lat, lng, alt: there.toAltitude() })
}
/**
 * Where the map's camera is: its place, and meters above sea level. In Chase and FPV the middle of the map's view is hundreds of
 * meters past the vehicle (fly/map/show.ts): the way back from it is in the map's own measure too.
 */
export function cameraEye(map: GlMap): { lat: number; lng: number; alt: number } {
  const { lat, lng } = map.getCenter(), alt = map.getCenterElevation(), unit = MercatorCoordinate.fromLngLat([lng, lat], alt).meterInMercatorCoordinateUnits()
  // of the world's width, which is 512 pixels at zoom 0
  const away = (map.getContainer().clientHeight || 1) / 2 / (Math.tan((map.getVerticalFieldOfView() * DEG) / 2) * 512 * 2 ** map.getZoom())
  return along({ lat, lng, alt, bearing: map.getBearing(), pitch: map.getPitch() }, -away / unit)
}
/**
 * How much of a vehicle's model is seen, 0 to 1, from `far` meters, on the way into the view from it and out again: it would be
 * all around the eye. `span`: its length; `from`: how far the camera was as it set out. It goes from well behind it, or from
 * where the camera was if that is nearer, and is gone before its tail.
 */
export function modelSeen(far: number, span: number, from: number): number {
  const gone = 0.6 * span, whole = Math.min(1.7 * span, Math.max(0.8 * span, from))
  return Math.min(1, Math.max(0, (far - gone) / (whole - gone)))
}
/** How many of the screen's pixels a meter is at a place, seen square on: by how far it is from the camera, whichever side of it. */
export function pixelsPerMeter(map: GlMap, at: { lat: number; lng: number; alt: number }): number {
  const eye = cameraEye(map), { north, east } = northEastOf(at, eye)
  const far = Math.hypot(north, east, drawnAlt(at.alt) - eye.alt)
  return (map.getContainer().clientHeight || 1) / 2 / (Math.tan((map.getVerticalFieldOfView() * DEG) / 2) * Math.max(far, 0.01))
}

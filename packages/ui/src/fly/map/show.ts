/**
 * The FLY map's camera as a view (map/views.ts): the view it has, and a view put up on it by what drives it (Director.tsx).
 */
import { LngLat, MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { DEG } from '@tgcs/core/util/math.ts'
import { depthRange, setOverGround, setViewZoom } from '../../map/camera.ts'
import { eyeDistance, onMap, zoomOf, type View } from '../../map/views.ts'

/** how near the ground the camera may come, in meters */
export const CLEAR = 0.3
/** how far the map is drawn, and how far ahead of a camera that looks level the middle of MapLibre's view is, in meters */
const FAR = 300_000, AHEAD = 600

/** the picture's height, in pixels */
export const heightOf = (map: GlMap): number => map.getContainer().clientHeight || 1
/** The view the map has now. */
export function viewOf(map: GlMap): View {
  const c = map.getCenter(), fov = map.getVerticalFieldOfView()
  return { lat: c.lat, lng: c.lng, alt: map.getCenterElevation(), d: eyeDistance(map.getZoom(), fov, c.lat, heightOf(map)), bearing: map.getBearing(), pitch: map.getPitch(), roll: map.getRoll(), fov }
}
/** A place so many meters along a view's look past what it looks at, or before it: less than 0. */
export function along(v: View, by: number): { lat: number; lng: number; alt: number } {
  // In the map's own measure, whose meter is a thousandth another than that of the distances here: a point 600 m on worked out
  // by those had the look pass 7 cm beside the vehicle, a quarter of a small one's length
  const at = MercatorCoordinate.fromLngLat([v.lng, v.lat], v.alt), each = by * at.meterInMercatorCoordinateUnits(), flat = Math.sin(v.pitch * DEG) * each
  const there = new MercatorCoordinate(at.x + Math.sin(v.bearing * DEG) * flat, at.y - Math.cos(v.bearing * DEG) * flat, at.z - Math.cos(v.pitch * DEG) * each), { lat, lng } = there.toLngLat()
  return onMap({ lat, lng, alt: there.toAltitude() })
}
/**
 * Puts a view up. The middle of MapLibre's own view is where the look meets the ground, and along a look that is level or
 * up, or meets it further, AHEAD or thrice the eye's height on: with MapLibre's own choice for a level look, 10 km on, there
 * was no ground at all. MapLibre loads the ground about that middle first, and lifts a camera it takes to be in its
 * ground by the heights it has for it (6.22 raiseCameraByPitchAndZoom): with the middle always far along the look, the
 * ground at a vehicle on it came last, and the camera flown to it stood meters over it until it came. The ground's detail
 * is by the camera's own height over it, wherever that middle is (camera.ts holdDetail). How near the picture starts is
 * set apart from that (depthRange), and before the move: MapLibre also lifts a camera whose picture starts in the ground, and
 * has that start in pixels, which are others in the new view. That of the last one threw the camera up for a frame.
 */
export function showView(map: GlMap, v: View): void {
  const eye = along(v, -v.d), slope = v.pitch - 90
  const under = map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0, lifted = Math.max(0, under + CLEAR - eye.alt)
  eye.alt += lifted
  const over = Math.max(1, eye.alt - under), most = Math.max(AHEAD, over * 3)
  // the ground's detail by the camera's own height over it, whichever way it looks (camera.ts holdDetail)
  setOverGround(map, over, eye.lat)
  const reach = slope < -0.5 ? Math.min(most, over / Math.sin(-slope * DEG)) : most
  const to = along(v, reach - v.d)
  // with MapLibre's own start of the picture, not the last view's: see fit() (camera.ts)
  if (Math.abs(map.getVerticalFieldOfView() - v.fov) > 0.005) {
    depthRange(map, undefined)
    map.setVerticalFieldOfView(v.fov)
  }
  // the zoom of this view, for what shows it: MapLibre's own is of the place before the camera, and another (camera.ts
  // viewZoom). Before the map is moved, which those hear of
  setViewZoom(map, zoomOf(v.d, v.fov, v.lat, heightOf(map)))
  const options = map.calculateCameraOptionsFromTo(new LngLat(eye.lng, eye.lat), eye.alt, new LngLat(to.lng, to.lat), to.alt + lifted)
  depthRange(map, { near: Math.max(0.05, Math.min(v.d * 0.15, (eye.alt - under) * 0.3)), far: Math.max(FAR, v.d * 4) }, { lat: to.lat, zoom: options.zoom ?? map.getZoom() })
  map.jumpTo({ ...options, bearing: v.bearing, pitch: v.pitch, roll: v.roll })
}

/** The vehicles' lines at their height, and the rings of how near they let others come (ModelLayer.tsx). */
import type { Map as GlMap } from 'maplibre-gl'
import { fastRef, readField, readParam, readSetting } from '../../stores/index.ts'
import { token } from '../../theme/tokens.ts'
import { pixelsPerMeter } from '../eye.ts'
import type { Pose } from '../poses.ts'
import type { Line3 } from '../scene3d.ts'
import { lineColors } from '../VehicleLayer.tsx'

const RAD = Math.PI / 180
/** TP's setting for how long the vehicle's lines are, in pixels, and what it is until it is changed: by the maintainer 300, where TP has 500 */
export const LENGTH = 'GMapMarkerBase_length', LINES = 300

const away = (from: { lat: number; lng: number }, bearing: number, meters: number) =>
  ({ lat: from.lat + (Math.cos(bearing * RAD) * meters) / 111_320, lng: from.lng + (Math.sin(bearing * RAD) * meters) / (111_320 * Math.cos(from.lat * RAD)) })
/**
 * The selected vehicle's lines at its height: where it points, where it steers, where it goes over the ground and to its
 * target, and the turn it is in, by the 2D map's settings and in its colors and length. TP GMapMarkerBase, and Map3D's
 * Overlays for the same in 3D.
 */
export function vehicleLines(map: GlMap, p: Pose): Line3[] {
  const f = fastRef(p.key).current
  if (!f) return []
  // as long on the screen as the 2D map's, by how far the vehicle is from the camera: not by where points near it are drawn,
  // which are behind a camera that is close
  const reach = Math.min(50_000, Math.max(5, readSetting(LENGTH, LINES) / pixelsPerMeter(map, p)))
  const on = (key: string) => readSetting(`GMapMarkerBase_${key}`, true)
  const line = (deg: number, name: keyof typeof lineColors): Line3 =>
    ({ path: [p, { ...away(p, deg, reach / 2), alt: p.alt }, { ...away(p, deg, reach), alt: p.alt }], color: token(lineColors[name]), width: 2, fade: true })
  const lines: Line3[] = []
  if (on('DisplayHeading')) lines.push(line(p.yaw, 'heading'))
  if (on('DisplayNavBearing')) lines.push(line(f.nav_bearing, 'bearing'))
  if (on('DisplayCOG') && f.groundspeed > 0) lines.push(line(f.groundcourse, 'course'))
  if (on('DisplayTarget')) lines.push(line(f.target_bearing, 'target'))
  // where the present turn leads over the next 100 m
  const r = readField('radius', p.key) ?? 0
  if (on('DisplayRadius') && Math.abs(r) >= 1 && 100 / Math.abs(r) / RAD >= 1) {
    const side = Math.sign(r), center = away(p, f.groundcourse + 90 * side, Math.abs(r)), sweep = Math.min(360, 100 / Math.abs(r) / RAD)
    lines.push({ path: Array.from({ length: 25 }, (_, i) => ({ ...away(center, f.groundcourse - 90 * side + (side * sweep * i) / 24, Math.abs(r)), alt: p.alt })), color: token(lineColors.radius), width: 2 })
  }
  return lines
}
/** How near the vehicle lets others come, where it avoids them: warned of and then flown away from. Rings about it at its height. */
export function avoidRings(map: GlMap, p: Pose): Line3[] {
  const each = pixelsPerMeter(map, p)
  return ([['AVD_W_DIST_XY', 'map.vehicle.avoidWarn'], ['AVD_F_DIST_XY', 'map.vehicle.avoidFail']] as const).flatMap(([name, color]) => {
    const m = readParam(name, p.key)?.value ?? 0
    return m > 0 && m * each >= 20 ? [{ path: Array.from({ length: 49 }, (_, i) => ({ ...away(p, i * 7.5, m), alt: p.alt })), color: token(color), width: 1.5 }] : []
  })
}

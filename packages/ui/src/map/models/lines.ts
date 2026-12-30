/** The vehicles' lines at their height, and the rings of how near they let others come (ModelLayer.tsx). */
import type { Map as GlMap } from 'maplibre-gl'
import { offsetFlat } from '@tgcs/core/mission/geodesy.ts'
import { DEG } from '@tgcs/core/util/math.ts'
import { fastRef, readParam, readSetting } from '../../stores/index.ts'
import { token } from '../../theme/tokens.ts'
import { pixelsPerMeter } from '../eye.ts'
import { posesOf, type Pose } from '../poses.ts'
import type { Clear, Line3 } from '../scene3d.ts'
import { lineColors } from '../VehicleLayer.tsx'
import { leastNow } from './vehicles.ts'

/** TP's setting for how long the vehicle's lines are, in pixels, and what it is until it is changed: by the maintainer 300, where TP has 500 */
export const LENGTH = 'GMapMarkerBase_length', LINES = 300
/** a turn of so many degrees in 100 m is none, one of so many is seen whole; its curve has a piece for each degree, whose corners are not seen, and no fewer than these */
const STRAIGHT = 1, TURNS = 4, PIECES = 48

/**
 * The selected vehicle's lines at its height: where it points, where it steers, where it goes over the ground and to its
 * target, and the turn it is in, by the 2D map's settings and in its colors and length, each eased as the vehicle itself is
 * (poses.ts).
 */
export function vehicleLines(map: GlMap, p: Pose): Line3[] {
  const f = fastRef(p.key).current
  if (!f) return []
  // as long on the screen as the 2D map's, by how far the vehicle is from the camera: not by where points near it are drawn,
  // which are behind a camera that is close
  const reach = Math.min(50_000, Math.max(5, readSetting(LENGTH, LINES) / pixelsPerMeter(map, p)))
  const on = (key: string) => readSetting(`GMapMarkerBase_${key}`, true)
  const line = (deg: number, name: keyof typeof lineColors): Line3 =>
    ({ path: [p, { ...offsetFlat(p, deg, reach / 2), alt: p.alt }, { ...offsetFlat(p, deg, reach), alt: p.alt }], color: token(lineColors[name]), width: 2, fade: true })
  const lines: Line3[] = []
  if (on('DisplayHeading')) lines.push(line(p.yaw, 'heading'))
  if (on('DisplayNavBearing')) lines.push(line(p.bearing, 'bearing'))
  if (on('DisplayCOG') && f.groundspeed > 0) lines.push(line(p.course, 'course'))
  if (on('DisplayTarget')) lines.push(line(p.target, 'target'))
  // where the present turn leads over the next 100 m: it comes as the turn begins and goes as it ends, and not at once
  const sweep = Math.min(360, Math.abs(p.turn))
  if (on('DisplayRadius') && sweep > STRAIGHT) {
    const side = Math.sign(p.turn), r = 100 / (sweep * DEG), center = offsetFlat(p, p.course + 90 * side, r), pieces = Math.max(PIECES, Math.ceil(sweep))
    lines.push({
      path: Array.from({ length: pieces + 1 }, (_, i) => ({ ...offsetFlat(center, p.course - 90 * side + (side * sweep * i) / pieces, r), alt: p.alt })), color: token(lineColors.radius), width: 2,
      opacity: Math.min(1, (sweep - STRAIGHT) / (TURNS - STRAIGHT)),
    })
  }
  return lines
}
/** The lines from a vehicle are not seen up to this many of its lengths from its middle, inside its edge, and whole from so many, a little outside it. */
const EDGE = 0.25, WHOLE = 0.7
/** Where a vehicle's lines fade in as they leave it, by how large it is drawn, which from afar is more than it is. By the maintainer. */
export function linesFade(map: GlMap, key: string): Clear | undefined {
  const poses = posesOf(map), p = poses.get(key), span = poses.spans.get(key)
  if (!p || !span) return undefined
  const long = Math.max(span, leastNow() / pixelsPerMeter(map, p))
  return { at: p, none: long * EDGE, whole: long * WHOLE }
}
/** How near the vehicle lets others come, where it avoids them: warned of and then flown away from. Rings about it at its height. */
export function avoidRings(map: GlMap, p: Pose): Line3[] {
  const each = pixelsPerMeter(map, p)
  return ([['AVD_W_DIST_XY', 'map.vehicle.avoidWarn'], ['AVD_F_DIST_XY', 'map.vehicle.avoidFail']] as const).flatMap(([name, color]) => {
    const m = readParam(name, p.key)?.value ?? 0
    return m > 0 && m * each >= 20 ? [{ path: Array.from({ length: 49 }, (_, i) => ({ ...offsetFlat(p, i * 7.5, m), alt: p.alt })), color: token(color), width: 1.5 }] : []
  })
}

/** The sky over the map, the air between its camera and the ground (fog.ts), and the Haze setting. */
import type { Map as GlMap, SkySpecification } from 'maplibre-gl'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { readSetting } from '../stores/index.ts'
import { rgbOf, type TokenName } from '../theme/tokens.ts'
import { cameraEye } from './eye.ts'
import type { Air } from './fog.ts'
import { glCameraOf } from './internals.ts'
import { lookOf } from './cinema/look.ts'

/**
 * The setting for how much of the way to the horizon is in haze, in percent: 100 has it over the last three tenths of the
 * ground, as TP's 3D map has its own; 0 has none. By the maintainer half of that until it is changed, so that twice as much is
 * clear.
 */
export const HAZE = 'Map_Haze', HAZE_DEFAULT = 50
/** 0 for none to 1 for all of it */
export const haze = (): number => Math.min(1, Math.max(0, readSetting(HAZE, HAZE_DEFAULT) / 100))
/** The HUD's sky, half way to white, as the 3D map had it. TP Map3D.SkyColors. */
const lighter = (name: TokenName): string => `rgb(${rgbOf(name).map((v) => Math.round(v * 0.5 + 127.5)).join(' ')})`
/**
 * The sky. The ground has no haze of MapLibre's (fog-ground-blend 1): its air is fog.ts's, by how far and how high, the same in
 * every view (by the maintainer).
 */
export const sky = (): SkySpecification => ({
  'sky-color': lighter('map.sky3d.top'), 'horizon-color': lighter('map.sky3d.horizon'), 'fog-color': lighter('map.sky3d.horizon'),
  'sky-horizon-blend': 0.6, 'horizon-fog-blend': 0.6, 'fog-ground-blend': 1, 'atmosphere-blend': 0,
})
/** over how many meters up the air thins by e */
const AIR_HEIGHT = 2500
/**
 * The air as it is for the camera now (fog.ts): the horizon's color, as the sky has it, into which the far ground goes; at sea
 * level through about 50 km of it the far ground is dimmed by e with no Haze, 12.5 km with all of it.
 */
export function airOf(map: GlMap): Air {
  const color = rgbOf('map.sky3d.horizon').map((v) => (v * 0.5 + 127.5) / 255) as unknown as Air['color']
  // where MapLibre stops drawing the ground, in its own units (6.22 Camera.projectedCamera.farZ, as camera.ts depthRange reaches its camera)
  const far = glCameraOf(map)?.projectedCamera?.farZ ?? Infinity
  return { color, metersPerUnit: metersPerPixel(map.getCenter().lat, map.getZoom()), invReach: 1 / (50_000 * (1 - 0.75 * haze())), invHeight: 1 / AIR_HEIGHT, eye: cameraEye(map).alt, far, amount: 1 - lookOf(map) }
}

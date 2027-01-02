/** The sky over the map, the clear air between its camera and the ground (fog.ts). */
import type { Map as GlMap, SkySpecification } from 'maplibre-gl'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { rgbOf, type TokenName } from '../theme/tokens.ts'
import { AIR_HEIGHT, airReach } from './air.ts'
import { litOf, tiltOf } from './daylight.ts'
import { cameraEye } from './eye.ts'
import type { Air } from './fog.ts'
import { haze } from './fog-setting.ts'
import { glCameraOf } from './internals.ts'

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
/**
 * The air as it is for the camera now (fog.ts): the horizon's color, as the sky has it, into which the far ground goes, and how
 * thick it is with the Haze there is (air.ts).
 */
export function airOf(map: GlMap): Air {
  const color = rgbOf('map.sky3d.horizon').map((v) => (v * 0.5 + 127.5) / 255) as unknown as Air['color']
  // where MapLibre stops drawing the ground, in its own units (6.22 Camera.projectedCamera.farZ, as camera.ts depthRange reaches its camera)
  const far = glCameraOf(map)?.projectedCamera?.farZ ?? Infinity
  return { color, metersPerUnit: metersPerPixel(map.getCenter().lat, map.getZoom()), invReach: 1 / airReach(haze()), invHeight: 1 / AIR_HEIGHT, eye: cameraEye(map).alt, far, amount: 1 - litOf(map), under: tiltOf(map) }
}

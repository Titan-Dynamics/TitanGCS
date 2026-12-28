/**
 * The fence's exclusions, its polygons and circles, as walls: red at the foot, fading out as they rise. Each stands under the
 * lowest ground along it, so that it comes out of the terrain all the way round. The vehicle stays out of them at any height,
 * so the walls only show where they are. TP Overlays/FenceOverlay.cs.
 */

/** Meters under the lowest ground, the least height, and where a wall is half as strong as at its foot. */
export const UNDER = 5, MIDDLE = 0.3
const LEAST_HEIGHT = 200
export const FOOT_ALPHA = 0.6, MIDDLE_ALPHA = 0.28

/** How high the walls go over their lowest ground: twice the vehicle's height over it, or 200 m. */
export const wallHeight = (lowest: number, vehicleZ: number | undefined): number => Math.max(LEAST_HEIGHT, vehicleZ === undefined ? 0 : 2 * (vehicleZ - lowest))

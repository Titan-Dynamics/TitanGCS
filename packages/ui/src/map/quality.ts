/**
 * How much the maps may cost the computer: Quality in Map Settings, by the maintainer. What a person chose of the weather stays
 * chosen, and is there again with Full.
 */
import { readSetting, useSetting } from '../stores/settings.ts'

/**
 * Limited: a flat map, from above alone and north up. It has no ground with heights, and what is on it lies on it, whatever its
 * height (drawnAlt). The vehicles are flat pictures, turned to where they head and no other way (VehicleSprites.tsx), and so are
 * the aircraft around (models/flat.ts). Of the weather it has the rain, and the wind on a sheet of its own (wind-sheet.ts), but no
 * clouds, and there is no time of day, in a simulated vehicle's camera either. All that is drawn over and over, the HUD with it,
 * is drawn at most thirty times a second, at the same moment (pace.ts), and the map only once something on it has moved as far as
 * can be seen (SEEN_PX).
 */
export const QUALITY = 'Map_Quality', LIMITED = 'Limited', FULL = 'Full'

export const isLimited = (): boolean => readSetting(QUALITY, FULL) === LIMITED
export const useLimited = (): boolean => useSetting(QUALITY, FULL)[0] === LIMITED
/** How high something at `alt` is drawn: with Limited on the map itself. */
export const drawnAlt = (alt: number): number => (isLimited() ? 0 : alt)
/** The most frames in a second with Limited. */
export const FEW_FPS = 30
/** The least a vehicle or an aircraft moves on the map with Limited, in pixels: by less nothing is seen of it, and the map is not drawn for it. */
export const SEEN_PX = 0.5

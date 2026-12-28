/** How far the 3D map looks. */

/** How far the terrain is drawn: to the horizon for a camera this high, within bounds. TP Map3D.ViewRadius. */
export const viewRadius = (heightAboveGround: number): number =>
  Math.max(30000, Math.min(150000, 3570 * Math.sqrt(Math.max(1, heightAboveGround)) * 1.15))
/** The haze is opaque before the terrain ends, so its edge never shows. TP TerrainEngine.FogRange. */
export const fogRange = (radius: number): { start: number; end: number } => ({ start: radius * 0.3, end: radius * 0.9 })

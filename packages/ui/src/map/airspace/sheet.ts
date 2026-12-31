/**
 * The aircraft around as flat pictures, all in one (aircraft.webp): each model of airspace/models seen from right above, its nose
 * up, white and shaded, with its rotors see-through, to be drawn in any color. Eight by four pictures of 128 pixels a side, of
 * which the model has 120: what is left keeps each clear of the next.
 */
import url from './aircraft.webp?url'

const names = [
  'light', 'small', 'twin_piston', 'twin_turboprop', 'business_jet', 'regional_turboprop', 'large', 'high_vortex_large',
  'heavy', 'widebody_twin', 'military_transport', 'highly_manuv', 'rotocraft', 'chinook', 'uav', 'glider',
  'ultralight', 'hang_glider', 'powered_parachute', 'parachute', 'balloon', 'airship', 'space', 'unknown',
  'emergency_surface', 'service_surface', 'point_obstacle', 'cluster_obstacle', 'line_obstacle',
]
export const SHEET = { url, side: 128, columns: 8, rows: 4, /** a picture's side to that of the model in it */ around: 128 / 120 }
/** Where in the sheet an aircraft's picture is, by its model's name (trafficModels.ts): its column and its row. */
export function cellOf(name: string): readonly [number, number] {
  const at = names.indexOf(names.includes(name) ? name : 'unknown')
  return [at % SHEET.columns, Math.floor(at / SHEET.columns)]
}

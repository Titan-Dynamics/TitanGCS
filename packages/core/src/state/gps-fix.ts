/** GPS_FIX_TYPE as words. */

/** By GPS_FIX_TYPE. */
export const GPS_FIX_NAMES = ['No GPS', 'No Fix', '2D Fix', '3D Fix', 'DGPS', 'RTK Float', 'RTK Fixed', 'Static', 'PPP'] as const
const SHORT: Readonly<Record<number, string>> = { 2: '2D', 3: '3D', 6: 'RTK' }

/** 'No GPS', '3D Fix', 'RTK Fixed'; 'short' gives '2D', '3D' and 'RTK' for those three, as a chip has room for. The number for one with no name. */
export function gpsFixText(fix: number, form: 'long' | 'short' = 'long'): string {
  return (form === 'short' ? SHORT[fix] : undefined) ?? GPS_FIX_NAMES[fix] ?? String(fix)
}
/** As a flight's record keeps it: '2D' and '3D' short, the others long; null for one with no name. */
export const gpsFixName = (fix: number): string | null => (fix === 2 || fix === 3 ? gpsFixText(fix, 'short') : GPS_FIX_NAMES[fix] ?? null)

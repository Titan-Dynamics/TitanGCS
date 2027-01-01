import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { driven, useParam, useSelectedVehicle, vehicleIcon } from '../stores/vehicles.ts'
import type { IconName } from '../theme/Icon.tsx'
import type { Screen } from './navigation.ts'

type Named = Exclude<Screen, 'plugin'>
/** What a screen's button says and shows. FLY has the vehicle's own picture, and is DRIVE for one that never flies. */
export function screenButton(s: Named, v?: VehicleInfo, quadEnabled = false): { label: string; icon: IconName } {
  if (s !== 'fly' || !v) return { label: s.toUpperCase(), icon: s === 'settings' ? 'gear' : s }
  return { label: driven(v) ? 'DRIVE' : 'FLY', icon: vehicleIcon(v, quadEnabled) }
}
/** The same for the selected vehicle. */
export function useScreenButton(): (s: Named) => ReturnType<typeof screenButton> {
  const v = useSelectedVehicle(), quad = useParam('Q_ENABLE')?.value === 1
  return (s) => screenButton(s, v, quad)
}

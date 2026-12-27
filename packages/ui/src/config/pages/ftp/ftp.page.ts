import { lazy } from '../../../components/lazy.ts'
import { MAV_PROTOCOL_CAPABILITY } from '@tgcs/core/mavlink/generated/enums.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { useVehicles } from '../../../stores/vehicles.ts'

const hasFtp = (): boolean => {
  const { selected, vehicles } = useVehicles.getState()
  return ((selected === undefined ? 0 : vehicles[selected]?.capabilities ?? 0) & MAV_PROTOCOL_CAPABILITY.FTP) !== 0
}
export const pages: Page[] = [
  // the first under Advanced, by the maintainer, before its own, which start at 610 (setup/pages/advanced): TP has it on its CONFIG tab
  { id: 'mavftp', title: 'MAVFtp', section: 'Advanced', order: 600, needs: 'link', display: 'displayMavFTP', shown: (c) => c.connected && hasFtp(), keywords: 'files SD card logs scripts download upload', View: lazy(() => import('./Ftp.tsx')) },
]

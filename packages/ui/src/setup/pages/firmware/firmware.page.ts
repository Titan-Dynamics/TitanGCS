import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can } from '../../../stores/browser.ts'

/** TP InitialSetup.cs: ConfigFirmwareManifest, or ConfigFirmwareDisabled while connected. */
export const pages: Page[] = [
  { id: 'firmware', title: 'Install Firmware', order: 10, needs: 'none', shown: () => can.ports, View: lazy(() => import('./Firmware.tsx')), keywords: 'flash upload apj px4 hex dfu bootloader beta dev stable copter plane rover' },
]

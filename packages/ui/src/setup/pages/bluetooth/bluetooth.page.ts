import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can } from '../../../stores/browser.ts'

export const pages: Page[] = [
  { id: 'bluetooth', title: 'Bluetooth Setup', section: 'Optional', order: 340, needs: 'none', shown: () => can.ports, View: lazy(() => import('./Bluetooth.tsx')), keywords: 'hc-05 hc-06 module pin baud' },
]

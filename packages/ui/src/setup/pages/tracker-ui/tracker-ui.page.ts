import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can } from '../../../stores/browser.ts'

/** TP InitialSetup.cs: the last of Optional Hardware, connected or not. */
export const pages: Page[] = [
  { id: 'tracker-ui', title: 'Antenna Tracker', section: 'Optional', order: 345, needs: 'none', shown: () => can.ports, View: lazy(() => import('./TrackerUi.tsx')), keywords: 'maestro ardutracker degreetracker pan tilt servo antenna follow' },
]

import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can } from '../../../stores/browser.ts'

/** TP InitialSetup.cs: in Optional Hardware, connected or not. Without ports there is the vehicle's radio alone. */
export const pages: Page[] = [
  { id: 'sik', title: 'Sik Radio', section: 'Optional', order: 298, needs: can.ports ? 'none' : 'link', View: lazy(() => import('./Sik.tsx')), keywords: '3dr rfd900 telemetry radio netid air speed firmware modem' },
]

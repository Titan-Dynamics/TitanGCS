import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can } from '../../../stores/browser.ts'

/** TP InitialSetup.cs: ConfigSecureAP, while nothing is connected. */
export const pages: Page[] = [
  { id: 'security', title: 'Security', section: 'Advanced', order: 630, needs: 'no vehicle', shown: () => can.folders, View: lazy(() => import('./Security.tsx')), keywords: 'secure boot sign key firmware bootloader' },
]

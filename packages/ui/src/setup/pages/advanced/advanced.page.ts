import { lazy } from '../../../components/lazy.ts'
import type { Page } from '../../../shell/PagedScreen.tsx'
import { can } from '../../../stores/browser.ts'

/** TP InitialSetup.cs. Its Tools page (ConfigAdvanced.cs) is not here, by the maintainer: the Tools window has all it opened. */
export const pages: Page[] = [
  { id: 'terminal', title: 'Terminal', section: 'Advanced', order: 610, needs: can.ports ? 'none' : 'link', View: lazy(() => import('./Terminal.tsx')), keywords: 'nsh shell console serial port' },
  { id: 'repl', title: 'Script REPL', section: 'Advanced', order: 620, needs: 'link', View: lazy(() => import('./Repl.tsx')), keywords: 'lua scripting prompt' },
]

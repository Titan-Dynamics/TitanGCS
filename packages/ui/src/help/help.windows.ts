import { createElement, type ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import { inBrowser } from '../stores/browser.ts'
import type { AppWindow } from '../windows/registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
export const windows: AppWindow[] = [
  {
    id: 'help', title: 'Help', icon: 'help', ...(inBrowser ? { width: 560 } : { width: '80vw', height: '80vh' }), keywords: 'guides documentation wiki manual report a problem bug issue',
    View: later(() => import('./index.tsx')), tool: { group: 'TitanGCS', text: 'Guides and docs' },
  },
  { id: 'console', title: 'Console', width: 760, popOut: { width: 820, height: 560 }, keywords: 'debug log errors output', View: later(() => import('./Console.tsx')), tool: { group: 'Developer', text: 'What TitanGCS writes about itself as it runs' } },
  { id: 'licenses', title: 'Open Source Licenses', width: 760, keywords: 'licenses third party packages', View: later(() => import('./Licenses.tsx')) },
]

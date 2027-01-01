import { createElement, type ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
/** Ctrl+P, the button in SETTINGS, the Tools window and Search everything open it. TP Plugin/PluginUI.cs. */
export const windows: AppWindow[] = [
  { id: 'plugins', title: 'Plugin Manager', needs: 'folders', width: 1040, height: 480, popOut: { width: 1080, height: 520 }, keywords: 'plugins extensions add-ons enable disable permissions', View: later(() => import('./Manager.tsx')), tool: { group: 'TitanGCS', text: 'The plugins there are, what each may do, and which run' } },
]

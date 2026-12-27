import { createElement, type ComponentType } from 'react'
import { lazy } from '../../../components/lazy.ts'
import type { AppWindow } from '../../../windows/registry.ts'

const later = (load: () => Promise<{ default: ComponentType }>): ComponentType => {
  const View = lazy(load)
  return () => createElement(View)
}
export const windows: AppWindow[] = [
  { id: 'all-settings', title: 'All Settings', width: 620, keywords: 'advanced config keys values ConfigPlannerAdv', View: later(() => import('./AllSettings.tsx')), tool: { group: 'TitanGCS', text: 'Every setting TitanGCS keeps, by its name' } },
]

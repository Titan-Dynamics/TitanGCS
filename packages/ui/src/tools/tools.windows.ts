import { createElement } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const View = lazy(() => import('./Tools.tsx')), Head = lazy(() => import('./ToolSearch.tsx'))
export const windows: AppWindow[] = [{ id: 'tools', title: 'Tools', width: 'min(1030px, calc(100vw - 48px))', stays: true, View: () => createElement(View), Head, keywords: 'ctrl f utilities' }]

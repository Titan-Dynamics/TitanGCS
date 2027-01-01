import { createElement } from 'react'
import { lazy } from '../components/lazy.ts'
import type { AppWindow } from '../windows/registry.ts'

const View = lazy(() => import('./Tools.tsx'))
// In the page, with a button that moves it to a window of its own, as TP's is (temp.cs)
export const windows: AppWindow[] = [{ id: 'tools', title: 'Tools', width: 'min(1250px, calc(100vw - 48px))', popOut: { width: 1250, height: 800 }, onRail: true, View: () => createElement(View), keywords: 'ctrl f utilities' }]

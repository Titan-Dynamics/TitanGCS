import type { ComponentType } from 'react'
import { can, inBrowser } from '../stores/browser.ts'
import { desktop } from '../stores/clients.ts'
import type { IconName } from '../theme/Icon.tsx'

/** The Tools window's groups, in its order. */
export const toolGroups = ['Vehicle', 'Firmware & Hardware', 'Logs', 'Maps & Terrain', 'Outputs & Links', 'Swarm', 'Video', 'TitanGCS', 'Developer'] as const
export type ToolGroup = (typeof toolGroups)[number]
export const groupIcons: Readonly<Record<ToolGroup, IconName>> = {
  Vehicle: 'compass', 'Firmware & Hardware': 'plug', Logs: 'file', 'Maps & Terrain': 'layers', 'Outputs & Links': 'link', Swarm: 'net', Video: 'video', TitanGCS: 'config', Developer: 'wrench',
}

/**
 * A window of the app that is not modal: an EKF status, a mirror, a log browser. Any file named `*.windows.ts` that exports
 * `windows: AppWindow[]` is found by itself; its View should be lazy.
 */
export interface AppWindow {
  id: string
  title: string
  View: ComponentType
  /** beside its title */
  Head?: ComponentType
  width?: number | string
  /** In the page it is first this high, is made larger and smaller by its corner, and its View fills it. */
  height?: number | string
  /**
   * The size of its own window, which its Pop Out button moves it to; without it the window can't be moved out. It opens in
   * the page, by the maintainer: as windows of their own, which they were for a day, they opened full screen on a Mac whose
   * app is full screen. A website that Help or SETUP shows hides while a window of the page is over it (WebTool.tsx).
   */
  popOut?: { width: number; height: number; /** over every other window, the main one too */ onTop?: boolean }
  /** on the bar at the left while it is minimized; its group's where it says none */
  icon?: IconName
  /** it is not minimized to that bar: what opens it is always at hand */
  stays?: boolean
  /** where the Tools window lists it, and what it says about it there */
  tool?: {
    group: ToolGroup
    text: string
    /** what its button there says; "Open" when left out */
    press?: string
    danger?: boolean
  }
  /** other words Search everything finds it by */
  keywords?: string
  /** it needs the network or the programs of this computer, which a browser doesn't give (stores/browser.ts) */
  desktopOnly?: boolean
  /** it does nothing without them (stores/browser.ts) */
  needs?: 'ports' | 'folders'
  /** it has nothing to show without one */
  needsVehicle?: boolean
  /** a tool that only does something, with no window: it is run instead of opened */
  run?: () => void | Promise<void>
}
const found = import.meta.glob<{ windows: AppWindow[] }>('../**/*.windows.ts', { eager: true })
export const appWindows: readonly AppWindow[] = Object.values(found).flatMap((m) => m.windows).filter((w) => !(inBrowser && w.desktopOnly) && (!w.needs || can[w.needs]))

/** This page is one of the app's windows of its own (`?view=`), and not the app's main window. */
export const inOwnWindow = typeof location !== 'undefined' && new URLSearchParams(location.search).has('view')

export const popOutWindow = (w: AppWindow): void => {
  if (w.popOut) desktop.call('window.popOut', { view: `window:${w.id}`, title: w.title, ...w.popOut }).catch(console.error)
}

import type { ComponentType } from 'react'
import { lazy } from '../components/lazy.ts'
import { EmptyState, type IconName } from '../components/index.ts'
import { inBrowser } from '../stores/browser.ts'

export interface FlyTab {
  /** TP's name, which the kept arrangement uses */
  id: string
  label: string
  View: ComponentType
}
const modules = import.meta.glob<{ default: ComponentType }>('./*/index.tsx')
const view = (folder: string): ComponentType => {
  const load = modules[`./${folder}/index.tsx`]
  return load ? lazy(load) : function Missing() { return <EmptyState icon="clock" title="Not built yet">This tab is still to be ported.</EmptyState> }
}
/** In the screen's order. TP FlightData.cs HudTabDefaults and the rest. */
export const flyTabs: readonly FlyTab[] = ([
  ['tabQuick', 'Dashboard', 'dashboard'], ['tabActions', 'Actions', 'actions'], ['tabVideo', 'Video', 'video'], ['tabTuning', 'Tuning', 'tuning'],
  ['tabStatus', 'Status', 'status'], ['tabInspector', 'Inspector', 'inspector'], ['tabPagePreFlight', 'Checklist', 'preflight'],
  ['tabScripts', 'Scripts', 'scripts'], ['tabTLogs', 'Logs', 'tlogs'], ['tabPagemessages', 'Messages', 'messages'], ['tabParams', 'Params', 'params'],
  ['tabGauges', 'Gauges', 'gauges'], ['tabTransponder', 'Transponder', 'transponder'], ['tabSwarm', 'Swarm', 'swarm'],
  ['tabLiveData', 'Live Data', 'livedata'], ['tabLinkStats', 'Link Stats', 'linkstats'],
] as const).map(([id, label, folder]) => ({ id, label, View: view(folder) }))
export const tabIcons: Partial<Record<string, IconName>> = {
  tabQuick: 'tools', tabActions: 'bolt', tabVideo: 'video', tabTuning: 'chart', tabStatus: 'list', tabInspector: 'search', tabPagePreFlight: 'check', tabScripts: 'file', tabTLogs: 'clock', tab3DMap: 'cube',
  tabPagemessages: 'warn', tabParams: 'config', tabLiveData: 'chart', tabGauges: 'compass', tabTransponder: 'radio', tabSwarm: 'net', tabLinkStats: 'plug',
}
/** other words Search finds a tab by */
export const tabWords: Partial<Record<string, string>> = { tabPagePreFlight: 'preflight sensors' }
/**
 * Every tab is there: TP's layouts (DisplayView.cs, FlightData.cs updateDisplayTabControlActions), which left some out, are not
 * here, by the maintainer. But Scripts in a browser, which can't start Python.
 */
export const isDisplayed = (id: string): boolean => !(inBrowser && id === 'tabScripts')
export const hudDefaults = ['tabQuick', 'tabActions', 'tabVideo', 'tabTuning', 'tabStatus', 'tabInspector', 'tabPagePreFlight', 'tabScripts', 'tabTLogs']
export const mapDefaults = ['tabPagemessages', 'tabParams', 'tabLiveData']
export const removedDefaults = ['tabGauges', 'tabTransponder', 'tabSwarm', 'tabLinkStats']
/** none: the map has the whole of its side until a tab under it is opened (the maintainer's layout) */
export const mapOpenDefault = ''

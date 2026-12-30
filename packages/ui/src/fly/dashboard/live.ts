/** What a tile goes by besides the tile itself: the dashboard's, and one that stands alone on the FLY screen (layout/TileWidget.tsx). */
import { useMemo, useSyncExternalStore } from 'react'
import { useAdded } from '../../plugins/store.ts'
import { useLinks, useSelectedVehicle, useSettingsFrom } from '../../stores/index.ts'
import { token } from '../../theme/tokens.ts'

/** Whether a vehicle's data is coming: its link is open, or a log is playing. TP HasVehicleData. */
export function useLive(): boolean {
  const link = useSelectedVehicle()?.linkId
  const state = useLinks((s) => (link === undefined ? undefined : s.links[link]?.state))
  return state === 'open' || state === 'playback'
}
/** Until the app's font is there, the texts are measured in another one. */
const onFont = (changed: () => void) => {
  document.fonts.addEventListener('loadingdone', changed)
  return () => document.fonts.removeEventListener('loadingdone', changed)
}
const hasFont = () => [getComputedStyle(document.body).fontFamily, token('font.figures')].map((f) => document.fonts.check(`600 12px ${f}`)).join()
export const useFont = (): string => useSyncExternalStore(onFont, hasFont)
/** TP has the names in capitals, since a NAMED_VALUE_FLOAT is looked up that way. */
export function useCustomNames(): ReadonlyMap<string, string> {
  // made anew as the plugins' values come and go, so that what lists the values does too
  const custom = useSettingsFrom('customfield'), plugins = useAdded('value')
  return useMemo(() => new Map(Object.entries(custom).map(([k, v]) => [k, v.toUpperCase()])), [custom, plugins])
}

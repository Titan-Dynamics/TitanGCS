/** The strips of tabs a layout has, with what is in each and which tab is open. */
import { useMemo } from 'react'
import { tabId } from '../../plugins/parts.tsx'
import { useAdded } from '../../plugins/store.ts'
import { usePage } from '../../shell/navigation.ts'
import { useSetting, writeSetting } from '../../stores/index.ts'
import { alone, arranged, keep, keys, NEVER, stripsOf } from '../open-tab.ts'
import { fromOneStrip, joinTabs, oneStrip, type Sides } from '../tab-arrangement.ts'
import { flyTabs, isDisplayed, mapOpenDefault } from '../tabs.tsx'
import { closes, type Layout } from './model.ts'

export interface Groups {
  /** every tab there is, in a strip or not */
  all: readonly string[]
  tabs: Sides
  removed: readonly string[]
  /** the layout has one strip, with all the tabs */
  one: boolean
  /** the tab open in each; none under the map while that is closed to its strip */
  open: { hud: string | undefined; map: string | undefined }
  /** the tabs under the map can close to their strip here */
  closes: boolean
  setOpen(side: keyof Sides, id: string): void
  /** a press on a tab: the open one of those under the map closes */
  press(side: keyof Sides, id: string): void
  keep(side: keyof Sides, mine: string[], others?: string[]): void
}
export function useGroups(l: Layout): Groups {
  const [hudList] = useSetting(keys.hud, NEVER), [mapList] = useSetting(keys.map, NEVER), [removedList] = useSetting(keys.removed, NEVER), [order] = useSetting(keys.one, '')
  const [mapOpen, setMapOpen] = useSetting(keys.open, mapOpenDefault), [hudOpen, setHudOpen] = usePage<string>('fly', 'tabQuick')
  const plugged = useAdded('tab')
  const all = useMemo(() => [...flyTabs.map((t) => t.id).filter(isDisplayed), ...plugged.map(tabId)], [plugged])
  const names = useMemo(() => { const out = alone(l); return all.filter((n) => !out.has(n)) }, [all, l])
  const sides = useMemo(() => arranged(names, hudList, mapList, removedList), [names, hudList, mapList, removedList])
  const strips = stripsOf(l), only = strips.length === 1 ? strips[0] : undefined, shuts = closes(l)
  const tabs = useMemo<Sides>(() => (only ? { hud: [], map: [], [only]: oneStrip(sides, only, order) } : sides), [only, sides, order])
  const setOpen = (side: keyof Sides, id: string) => (side === 'hud' ? setHudOpen(id) : setMapOpen(id))
  return {
    all, tabs, one: only !== undefined, closes: shuts, setOpen,
    removed: names.filter((n) => !sides.hud.includes(n) && !sides.map.includes(n)),
    open: { hud: tabs.hud.includes(hudOpen) ? hudOpen : tabs.hud[0], map: tabs.map.includes(mapOpen) ? mapOpen : shuts ? undefined : tabs.map[0] },
    press: (side, id) => setOpen(side, side === 'map' && shuts && id === mapOpen ? '' : id),
    keep(side, mine, others) {
      if (!only) return keep({ ...sides, [side]: mine, ...(others && { [side === 'hud' ? 'map' : 'hud']: others }) }, names)
      keep(fromOneStrip(mine, sides, only), names)
      writeSetting(keys.one, joinTabs(mine))
    },
  }
}

/** The FLY tabs as they are kept, and opening one from elsewhere (Search everything). */
import { navigate } from '../shell/navigation.ts'
import { desktop } from '../stores/clients.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { isTouch } from '../stores/form.ts'
import { useTouchState } from '../shell/touch/state.ts'
import { has, panelsOf, tabIn, TABS, UNDER, type Layout } from './layout/model.ts'
import { layoutNow } from './layout/store.ts'
import { arrangeTabs, joinTabs, type Sides } from './tab-arrangement.ts'
import { flyTabs, hudDefaults, isDisplayed, mapDefaults, removedDefaults } from './tabs.tsx'

/** `one`: their order in a layout with one strip for all of them */
export const keys = { hud: 'FlightData_HudTabs', map: 'FlightData_MapTabs', removed: 'FlightData_RemovedTabs', open: 'FlightData_MapTabOpen', one: 'FlightData_OneStripTabs' }
/** stands for a list that was never kept, which an empty one is not */
export const NEVER = '\u0000'
const list = (text: string) => (text === NEVER ? undefined : text)
export const arranged = (names: readonly string[], hud: string, map: string, removed: string): Sides =>
  arrangeTabs(names, hudDefaults, mapDefaults, removedDefaults, { hud: list(hud), map: list(map), removed: list(removed) })

/** `names`: the tabs the strips can have. One they can't is in none of the lists, so it comes back where it is by default. */
export function keep(sides: Sides, names: readonly string[]): void {
  writeSetting(keys.hud, joinTabs(sides.hud))
  writeSetting(keys.map, joinTabs(sides.map))
  writeSetting(keys.removed, joinTabs(names.filter((n) => !sides.hud.includes(n) && !sides.map.includes(n))))
}
/** The strips a layout has: with one of them, that has every tab. */
export const stripsOf = (l: Layout): (keyof Sides)[] => [...(has(l, TABS) ? ['hud' as const] : []), ...(has(l, UNDER) ? ['map' as const] : [])]
/** The tabs that are panels of their own in a layout, and so in no strip. */
export const alone = (l: Layout): Set<string> => new Set(panelsOf(l).flatMap((p) => tabIn(p) ?? []))

/** Shows the tab wherever it is; one that was removed is put back under the HUD, as "+" does. */
export function openFlyTab(id: string): void {
  // on touch there is the one strip, with every tab in All
  if (isTouch()) {
    navigate('fly', id)
    return useTouchState.setState({ up: true, all: false })
  }
  const layout = layoutNow(), strips = stripsOf(layout), panels = alone(layout)
  if (panels.has(id)) return navigate('fly')
  // a layout without tabs: in a window of its own
  if (!strips.length) return void desktop.call('window.popOut', { view: `fly:${id}`, title: flyTabs.find((t) => t.id === id)?.label ?? id, width: 620, height: 520 }).catch(console.error)
  const names = flyTabs.map((t) => t.id).filter((n) => isDisplayed(n) && !panels.has(n))
  const sides = arranged(names, readSetting(keys.hud, NEVER), readSetting(keys.map, NEVER), readSetting(keys.removed, NEVER))
  const there = sides.map.includes(id) ? 'map' : 'hud'
  if (there === 'hud' && !sides.hud.includes(id)) keep({ ...sides, hud: [...sides.hud, id] }, names)
  if (strips.includes(there) ? there === 'map' : strips[0] === 'map') {
    writeSetting(keys.open, id)
    return navigate('fly')
  }
  navigate('fly', id)
}

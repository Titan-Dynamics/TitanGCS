/** How the panels at the window's edges behave: the theme's rules for them, by what is so now. */
import { useSyncExternalStore } from 'react'
import { ruled, screenTransition, type Condition, type ScreenTransition } from '@tgcs/core/theme/index.ts'
import { useSetting } from '../stores/settings.ts'
import { useField, useVehicles } from '../stores/vehicles.ts'
import { useLook } from './theme.ts'

/** Auto hide left panel when connected, on or off; none is the theme's */
export const autoHideKey = 'auto_hide_left_panel'
/**
 * Ours, under Theme in Appearance: how one screen gives way to another (Shell.tsx): off, blink, the new one fading in, or swipe,
 * both moving (motion.ts turn). None is Theme setting, the theme's own; one that is chosen stays whichever theme is. `true` and
 * `false` are a tick's, from before there were three.
 */
export const pageTransitionsKey = 'Interface_PageTransitions'

const small = typeof window === 'undefined' ? undefined : window.matchMedia('(max-width: 1199px)')
const watch = (cb: () => void) => {
  small?.addEventListener('change', cb)
  return () => small?.removeEventListener('change', cb)
}
function useConditions(): Record<Condition, boolean> {
  return {
    connected: useVehicles((s) => Object.keys(s.vehicles).length > 0),
    armed: useField('armed', false),
    narrow: useSyncExternalStore(watch, () => small?.matches === true),
  }
}
export interface NavRules { mode: 'push' | 'overlay'; reveal: 'always' | 'hover' }
type NavTheme = Parameters<typeof ruled<Partial<NavRules>>>[0]
/** Whether the theme hides the left panel, always or at times. */
export const themeHides = (nav: NavTheme): boolean => nav?.reveal === 'hover' || Object.values(nav?.when ?? {}).some((w) => w?.reveal === 'hover')
/** The theme's rules under the person's choice. On, where the theme never hides it, is as Titan Dynamics has it: while a vehicle is connected. */
export function navRules(nav: NavTheme, choice: boolean | undefined, now: Readonly<Record<Condition, boolean>>): NavRules {
  const stays: NavRules = { mode: 'push', reveal: 'always' }
  if (choice === false) return stays
  if (choice && !themeHides(nav)) return now.connected ? { mode: 'overlay', reveal: 'hover' } : stays
  return ruled<Partial<NavRules>>(nav, now, stays) as NavRules
}
/** The person's choice, or else the theme's. */
export function useAutoHide(): [on: boolean, set: (on: boolean) => void] {
  const theme = useLook((s) => themeHides(s.panels.nav))
  return useSetting<boolean>(autoHideKey, theme)
}
/** Page transitions as they are: the person's choice, or else the theme's. */
export function usePageTransitions(): ScreenTransition {
  const theme = useLook((s) => screenTransition(s.panels.screens?.transition))
  const [said] = useSetting(pageTransitionsKey, '')
  return screenTransition(said, theme)
}
/** What the person chose of them: `theme` until one is chosen, and again once that is chosen. */
export function usePageTransitionChoice(): [choice: ScreenTransition | 'theme', set: (choice: ScreenTransition | 'theme') => void] {
  const [said, set] = useSetting(pageTransitionsKey, '')
  return [said === '' ? 'theme' : screenTransition(said), (choice) => set(choice === 'theme' ? null : choice)]
}
export function useNavRules(): NavRules {
  const [text] = useSetting(autoHideKey, ''), [on] = useAutoHide()
  return navRules(useLook((s) => s.panels.nav), text === '' ? undefined : on, useConditions())
}
export function useConnectionRules(): { mode: 'push' | 'overlay' } {
  return ruled(useLook((s) => s.panels.connection), useConditions(), { mode: 'push' })
}

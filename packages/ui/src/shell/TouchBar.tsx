import { useEffect } from 'react'
import type { TouchBarAction, TouchBarState } from '@tgcs/core/api/desktop.ts'
import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { t } from '@tgcs/i18n'
import { desktop } from '../stores/clients.ts'
import { rgbOf, useTokens, type TokenName } from '../theme/tokens.ts'
import { readField, useField, useSelectedVehicle, useVehicles } from '../stores/vehicles.ts'
import { useShellActions } from './actions.ts'
import { armOrDisarm, setMode } from './commands.ts'
import { toolbarModes, useConfiguredModes, useModes, usePins } from './modes.ts'
import { listed, navigate, useNavigation } from './navigation.ts'
import { useScreenButton } from './screen-button.ts'
import { touchBarButton, useTouchBar } from './touch-bar.ts'
import { inBrowser } from '../stores/browser.ts'

/** A touch does what the same control of the rail and the top bar does, with its questions. */
export function touchBarAction(action: TouchBarAction): void {
  // as the keys: what a dialog asks is answered first
  if (document.querySelector('dialog:modal')) return
  if (action.do === 'screen') {
    const screen = listed.find((s) => s === action.screen)
    if (screen) navigate(screen)
    return
  }
  if (action.do === 'button') return touchBarButton(action.id)
  if (action.do === 'search') return useShellActions.getState().search?.()
  // the bar can be a moment behind: a touch is for the vehicle, and for the arming, that it showed
  if (action.vehicle !== useVehicles.getState().selected) return
  if (action.do === 'mode') void setMode(action.vehicle, action.mode)
  else if (action.arm !== (readField<boolean>('armed', action.vehicle) ?? false)) void armOrDisarm(action.vehicle)
}

/** What the Touch Bar of a MacBook Pro shows (apps/desktop/src/main/touch-bar.ts). Nothing in the page. */
export function TouchBar() {
  const vehicle = useSelectedVehicle()
  useEffect(() => desktop.on('touchBar', touchBarAction), [])
  return vehicle ? <OfVehicle key={vehicle.key} vehicle={vehicle} /> : <Shows />
}
function OfVehicle({ vehicle }: { vehicle: VehicleInfo }) {
  const armed = useField('armed', false, vehicle.key), mode = useField('mode', '', vehicle.key)
  const modes = useModes(vehicle), { pinned, all } = usePins(), bar = toolbarModes(useConfiguredModes(vehicle, modes), pinned, modes, all)
  return <Shows vehicle={{ key: vehicle.key, armed, armedText: t(armed ? 'Armed' : 'Disarmed'), armText: t(armed ? 'Disarm' : 'Arm'), mode, modes: [...bar.configured, ...bar.own] }} />
}
const hex = (name: TokenName) => `#${rgbOf(name).map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`
/** `vehicle` is on FLY's alone; its modes are asked for on the others too, so that they are there with FLY. */
function Shows({ vehicle }: Pick<TouchBarState, 'vehicle'>) {
  const screen = useNavigation((s) => s.screen), { buttons } = useTouchBar(), button = useScreenButton()
  useTokens((s) => s.all)
  const state: TouchBarState = {
    screens: listed.filter((s) => s !== 'sitl' || !inBrowser).map((s) => ({ id: s, label: t(button(s).label) })), screen, vehicle: screen === 'fly' ? vehicle : undefined,
    buttons: buttons.map(({ id, label, enabled = true, tone }) => ({ id, label: t(label), enabled, ...(tone && { color: hex(`touchBar.${tone}`) }) })),
    colors: { arm: hex('touchBar.danger'), separator: hex('touchBar.separator') },
    texts: { mode: t('Mode'), cancel: t('Cancel'), search: t('Search everything') },
  }
  // sent when something in it changed, not with every render
  const text = JSON.stringify(state)
  useEffect(() => { desktop.call('window.touchBar', JSON.parse(text) as TouchBarState).catch(console.error) }, [text])
  return null
}

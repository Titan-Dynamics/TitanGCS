import { TouchBar, type BrowserWindow } from 'electron'
import type { TouchBarAction, TouchBarState } from '@tgcs/core/api/desktop.ts'

const { TouchBarButton, TouchBarLabel, TouchBarPopover, TouchBarSegmentedControl, TouchBarSpacer } = TouchBar

/**
 * The Touch Bar of a MacBook Pro that has one: the screens, and the vehicle's arming and modes. A finger on its way to the number
 * keys brushes it, so what commands the vehicle is inside a popover: it takes two touches.
 *
 * It is made anew for each state, and after each touch: a segment lights up by itself when it is touched, and the vehicle, or the
 * password of SETUP, may refuse.
 */
export function showTouchBar(win: BrowserWindow, state: TouchBarState, act: (action: TouchBarAction) => void): void {
  if (process.platform !== 'darwin' || win.isDestroyed()) return
  const { screens, screen, vehicle } = state
  const touched = (action: TouchBarAction) => {
    showTouchBar(win, state, act)
    act(action)
  }
  const segments = <T>(names: readonly string[], values: readonly T[], selected: T, pick: (value: T) => void) => new TouchBarSegmentedControl({
    segments: names.map((label) => ({ label })), selectedIndex: values.indexOf(selected), mode: 'single',
    change: (i) => {
      const value = values[i]
      if (value !== undefined) pick(value)
    },
  })
  const ids = screens.map((s) => s.id)
  win.setTouchBar(new TouchBar({
    items: [
      segments(screens.map((s) => s.label), ids, screen, (id) => touched({ do: 'screen', screen: id })),
      ...(vehicle ? [
        new TouchBarSpacer({ size: 'flexible' }),
        new TouchBarPopover({
          label: vehicle.armedText,
          items: new TouchBar({ items: [new TouchBarButton({ label: vehicle.armText, click: () => touched({ do: 'arm', vehicle: vehicle.key, arm: !vehicle.armed }) })] }),
        }),
        vehicle.modes.length > 0
          ? new TouchBarPopover({
            label: vehicle.mode || '---',
            items: new TouchBar({ items: [segments(vehicle.modes, vehicle.modes, vehicle.mode, (mode) => touched({ do: 'mode', vehicle: vehicle.key, mode }))] }),
          })
          : new TouchBarLabel({ label: vehicle.mode || '---' }),
      ] : []),
    ],
  }))
}

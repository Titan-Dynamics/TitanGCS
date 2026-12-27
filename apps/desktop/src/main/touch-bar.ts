import { nativeImage, TouchBar, type BrowserWindow } from 'electron'
import type { TouchBarAction, TouchBarState } from '@tgcs/core/api/desktop.ts'

const { TouchBarButton, TouchBarLabel, TouchBarScrubber, TouchBarSegmentedControl, TouchBarSpacer } = TouchBar

type Vehicle = NonNullable<TouchBarState['vehicle']>
/** What is over the screens: the arming's question or the modes, of the vehicle that was there when it was opened. */
interface Open { menu: 'arm' | 'modes'; vehicle: string; armed: boolean; at: number }
const opened = new WeakMap<BrowserWindow, Open>()

/*
 * An item can't be given a width: it is as wide as its text, so spaces round a short one give a finger its room. What doesn't fit
 * is left out by the system without a word, so all of it is counted, in the bar's own pixels, as `screencapture -b` shows them.
 */
/** what a MacBook Pro's bar has for an app beside the system's controls, a little less than it is */
const ROOM = 1370
/** between two items, and what a button has round its text, and a segment */
const GAP = 16, BUTTON = 44, SEGMENT = 24
/** what each screen and each button has at least; no button is under 144, the search's icon neither */
const SCREEN = 130, WIDE = 172, SEARCH = 144
const width = (text: string) => [...text].reduce((sum, c) => sum + (c > '\u2e80' ? 32 : c !== c.toLowerCase() ? 17 : 13), 0)
/** Spaces at the end don't count when a text is centered. What ends it is no space: here a joiner, which has no width. */
const segment = (text: string, least: number) => {
  const side = '\u2005'.repeat(Math.max(0, Math.round((least - SEGMENT - width(text)) / 15)))
  return side ? `${side}${text}${side}\u2060` : text
}
/** A button centers its text by other rules: a blank of Braille is no space to them, and has 26. */
const button = (text: string, least = WIDE) => {
  const side = '\u2800'.repeat(Math.max(0, Math.round((least - BUTTON - width(text)) / 52)))
  return `${side}${text}${side}`
}
const searchIcon = () => {
  const icon = nativeImage.createFromNamedImage('NSTouchBarSearchTemplate')
  // in the bar's own white
  icon.setTemplateImage(true)
  return icon
}
/** a second touch this soon is still the one that opened the menu */
const DOUBLE_MS = 400

/**
 * The Touch Bar of a MacBook Pro that has one: the screens, what the one in sight has for it, and the search. A finger on its way
 * to the number keys brushes it, so what commands the vehicle in flight takes two touches: the first opens a menu in the bar's
 * place, with a Cancel. They are no popovers of the system's: those have no color, and close with each change of what is shown.
 *
 * It is made anew for each state, and after each touch: a segment lights up by itself when it is touched, and the vehicle, or the
 * password of SETUP, may refuse.
 */
export function showTouchBar(win: BrowserWindow, state: TouchBarState, act: (action: TouchBarAction) => void): void {
  if (process.platform !== 'darwin' || win.isDestroyed()) return
  const { screens, screen, vehicle, buttons, colors, texts } = state
  const was = opened.get(win)
  // another vehicle or screen closes it, and so does the arming of one whose question was open: its button would say the opposite under the finger
  const open = was && vehicle?.key === was.vehicle && (was.menu === 'modes' ? vehicle.modes.length > 0 : vehicle.armed === was.armed) ? was : undefined
  const show = (next?: Open) => {
    if (next) opened.set(win, next)
    else opened.delete(win)
    showTouchBar(win, state, act)
  }
  if (was && !open) opened.delete(win)
  const touched = (action: TouchBarAction) => {
    show()
    act(action)
  }
  /** From a menu: not with the double touch that opened it, as a mode can be where that was. */
  const command = (action: TouchBarAction) => (open && Date.now() - open.at < DOUBLE_MS ? show(open) : touched(action))
  const segments = <T>(names: readonly string[], values: readonly T[], selected: T, pick: (value: T) => void) => new TouchBarSegmentedControl({
    segments: names.map((label) => ({ label })), selectedIndex: values.indexOf(selected), mode: 'single',
    change: (i) => {
      const value = values[i]
      if (value !== undefined) pick(value)
    },
  })
  const plain = (label: string, click: () => void, o: { color?: string | undefined; enabled?: boolean; least?: number } = {}) =>
    new TouchBarButton({ label: button(label, o.least), accessibilityLabel: label, enabled: o.enabled ?? true, ...(o.color !== undefined && { backgroundColor: o.color }), click })
  const main = () => [
    // the same on every screen, so that each stays where it is
    segments(screens.map((s) => segment(s.label, SCREEN)), screens.map((s) => s.id), screen, (id) => touched({ do: 'screen', screen: id })),
    ...(vehicle || buttons.length > 0 ? [new TouchBarLabel({ label: '|', textColor: colors.separator })] : []),
    ...(vehicle ? ofVehicle(vehicle) : []),
    ...buttons.map((b) => plain(b.label, () => touched({ do: 'button', id: b.id }), b)),
  ]
  const ofVehicle = ({ key, armed, armedText, mode, modes }: Vehicle) => {
    const now = `${mode || '---'}\u2002▾`, named = `${texts.mode}: ${now}`
    // the screens, the line, the arming, the space and the search are beside it
    const left = ROOM - screens.reduce((sum, s) => sum + Math.max(SCREEN, SEGMENT + width(s.label)), 0) - 10 - Math.max(WIDE + 15, BUTTON + width(armedText)) - SEARCH - 5 * GAP
    return [
      plain(armedText, () => show({ menu: 'arm', vehicle: key, armed, at: Date.now() }), { color: colors.arm }),
      modes.length > 0
        ? plain(BUTTON + width(named) <= left ? named : now, () => show({ menu: 'modes', vehicle: key, armed, at: Date.now() }))
        : new TouchBarLabel({ label: mode || '---' }),
    ]
  }
  // where the system has its own way out of a menu
  const cancel = () => plain(`✕\u2002${texts.cancel}`, () => show())
  const arm = ({ key, armed, armText }: Vehicle) => [cancel(), plain(armText, () => command({ do: 'arm', vehicle: key, arm: !armed }), { color: colors.arm, least: 2 * WIDE })]
  const modesOf = ({ key, mode, modes }: Vehicle) => {
    const pick = (m: string) => command({ do: 'mode', vehicle: key, mode: m })
    const left = ROOM - Math.max(WIDE, BUTTON + width(`✕ ${texts.cancel}`)) - SEARCH - 3 * GAP
    const least = [170, 150, 130, 110, 0].find((n) => modes.reduce((sum, m) => sum + Math.max(n, SEGMENT + width(m)), 0) <= left)
    // more than fit are a strip that scrolls, which has no mark of its own for the one it is in
    return [cancel(), least !== undefined
      ? segments(modes.map((m) => segment(m, least)), modes, mode, pick)
      : new TouchBarScrubber({
        items: modes.map((m) => ({ label: segment(m === mode ? `✓ ${m}` : m, 130) })), mode: 'free', continuous: false, showArrowButtons: true, selectedStyle: 'background', overlayStyle: 'none',
        highlight: () => undefined,
        select: (i) => {
          const m = modes[i]
          if (m !== undefined) pick(m)
        },
      })]
  }
  win.setTouchBar(new TouchBar({
    items: [
      ...(open && vehicle ? (open.menu === 'arm' ? arm(vehicle) : modesOf(vehicle)) : main()),
      new TouchBarSpacer({ size: 'flexible' }),
      new TouchBarButton({ icon: searchIcon(), accessibilityLabel: texts.search, click: () => touched({ do: 'search' }) }),
    ],
  }))
}

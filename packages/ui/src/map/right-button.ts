/**
 * Where it is turned on, a drag with the right button of a mouse is one with its middle button, whatever that does where it begins
 * (camera.ts blenderControls, fly/map/chase.ts). Let go without one, the button opens the menu. Not a trackpad's, whose corner is
 * that button, while two fingers turn the map: a drag from there is not meant to.
 */
import { readSetting, writeSetting } from '../stores/settings.ts'
import { fromWheel, TRACKPAD } from './camera.ts'

/** the setting: off until turned on */
export const RIGHT_DRAG = 'Map_RightDrag'
/** how far a press goes that is still a click, in pixels, as MapLibre has it (clickTolerance) */
const CLICK = 3
/** The setting that keeps whether a trackpad was the last to scroll, and for how long after it, in ms, a scroll by a whole notch is still its own. */
const LAST = 'Map_OnTrackpad', SAME = 500
const byTrackpad = (): boolean => readSetting(TRACKPAD, true) && readSetting(LAST, false)

/** `el`: what the map is drawn in, with its markers. */
export function rightAsMiddle(el: HTMLElement): () => void {
  /** the press, until it has gone further than a click does */
  let press: PointerEvent | undefined
  let held = false, begins = false, dragged = false, asked = false
  const down = (e: PointerEvent) => {
    // the middle button's, from below
    if (begins) return
    dragged = asked = false
    held = e.button === 2 && e.pointerType === 'mouse' && el.contains(e.target as Node) && readSetting(RIGHT_DRAG, false) && !byTrackpad()
    press = held ? e : undefined
    // MapLibre drags a marker by any button: it hears nothing of this one
    if (held && (e.target as Element).closest('.maplibregl-marker')) e.preventDefault()
  }
  const move = (e: PointerEvent) => {
    if (!press || Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < CLICK) return
    const { target, pointerId, pointerType, isPrimary, clientX, clientY } = press
    press = undefined
    begins = true
    // who takes it cancels it. In FPV nobody does, and the menu opens as ever
    dragged = !target!.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, button: 1, buttons: 4, pointerId, pointerType, isPrimary, clientX, clientY }))
    begins = false
  }
  const up = (e: PointerEvent) => {
    if (!held) return
    held = false
    press = undefined
    if (asked && !dragged && e.type === 'pointerup') e.target!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2, clientX: e.clientX, clientY: e.clientY }))
    // Windows asks for the menu right after this
    setTimeout(() => { dragged = false })
  }
  // macOS and Linux ask for it as the button is pressed: there it waits for the button to be let go
  const menu = (e: MouseEvent) => {
    if (!held && !dragged) return
    e.preventDefault()
    e.stopPropagation()
    asked = true
  }
  // A press doesn't say what it comes from. A scroll does: a wheel goes by notches, and two fingers by anything
  let fingers = -Infinity
  const wheel = (e: WheelEvent) => {
    if (!e.deltaX && !e.deltaY) return
    if (!fromWheel(e)) fingers = e.timeStamp
    const now = e.timeStamp - fingers < SAME
    if (now !== readSetting(LAST, false)) writeSetting(LAST, now)
  }
  // on the window, and before all others: a press may go off the map, and the menu be asked for where it ends
  const capture = { capture: true, passive: false }
  window.addEventListener('pointerdown', down, capture)
  window.addEventListener('pointermove', move, capture)
  window.addEventListener('pointerup', up, capture)
  window.addEventListener('pointercancel', up, capture)
  window.addEventListener('contextmenu', menu, capture)
  window.addEventListener('wheel', wheel, { capture: true, passive: true })
  return () => {
    window.removeEventListener('pointerdown', down, capture)
    window.removeEventListener('pointermove', move, capture)
    window.removeEventListener('pointerup', up, capture)
    window.removeEventListener('pointercancel', up, capture)
    window.removeEventListener('contextmenu', menu, capture)
    window.removeEventListener('wheel', wheel, capture)
  }
}

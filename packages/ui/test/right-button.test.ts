/**
 * A drag with the right button of a mouse begins as one with its middle button, and opens no menu. Without a drag the menu opens as
 * the button is let go: where the system asks for it then, as Windows does, and where it does as the button is pressed, as macOS
 * and Linux do. A trackpad's right button only opens the menu.
 */
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { TRACKPAD } from '../src/map/camera.ts'
import { RIGHT_DRAG, rightAsMiddle } from '../src/map/right-button.ts'
import { writeSetting } from '../src/stores/settings.ts'

vi.mock('../src/stores/clients.ts', async (real) => ({ ...(await real<object>()), desktop: { call: () => Promise.resolve() } }))
class Press extends Event {
  constructor(type: string, { bubbles = true, cancelable = true, ...rest }: EventInit & Record<string, unknown> = {}) {
    super(type, { bubbles, cancelable })
    Object.assign(this, rest)
  }
}
/** the window and the map in one: what the one stops the other is not to hear of */
let page: EventTarget, turns: boolean
/** the middle presses the map took, and the menus that opened */
const middle: { x: number; y: number }[] = [], menus: number[] = []
beforeEach(() => {
  page = Object.assign(new EventTarget(), { closest: () => null })
  for (const [name, is] of [['window', page], ['PointerEvent', Press], ['MouseEvent', Press]] as const) vi.stubGlobal(name, is)
  vi.useFakeTimers()
  writeSetting(RIGHT_DRAG, true)
  writeSetting(TRACKPAD, null)
  rightAsMiddle({ contains: () => true } as unknown as HTMLElement)
  middle.length = menus.length = 0
  turns = true
  page.addEventListener('pointerdown', (e) => {
    const { button, clientX: x, clientY: y } = e as PointerEvent
    if (button !== 1 || !turns) return
    e.preventDefault()
    middle.push({ x, y })
  })
  page.addEventListener('contextmenu', (e) => { if (!e.cancelBubble) menus.push((e as MouseEvent).clientX) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const send = (type: string, x: number) => page.dispatchEvent(new Press(type, { button: 2, pointerType: 'mouse', clientX: x, clientY: 50 }))
/** Pressed at 100, moved there and let go; `first`: the system asks for the menu as the button is pressed. */
function press(to: number, first = false): void {
  send('pointerdown', 100)
  if (first) send('contextmenu', 100)
  for (let x = 100; x <= to; x++) send('pointermove', x)
  send('pointerup', to)
  if (!first) send('contextmenu', to)
  vi.runAllTimers()
}
/** So many pixels scrolled at that time: a wheel's notch is 120 of the browser's own. */
function scroll(by: number, at: number): void {
  const e = new Press('wheel', { deltaX: 0, deltaY: by, deltaMode: 0, wheelDeltaX: 0, wheelDeltaY: -by })
  Object.defineProperty(e, 'timeStamp', { value: at })
  page.dispatchEvent(e)
}

for (const [system, first] of [['Windows', false], ['macOS and Linux', true]] as const) {
  test(`${system}: a drag is the middle button's, from where it was pressed, and opens no menu`, () => {
    press(140, first)
    expect(middle).toEqual([{ x: 100, y: 50 }])
    expect(menus).toEqual([])
    // and it is over with that
    press(100, first)
    expect(menus).toEqual([100])
  })
  test(`${system}: a press that hardly moves opens the menu, once`, () => {
    press(102, first)
    expect(middle).toEqual([])
    expect(menus).toEqual([102])
  })
  test(`${system}: where the middle button does nothing, as in FPV, the menu opens after a drag too`, () => {
    turns = false
    press(140, first)
    expect(menus).toEqual([140])
  })
  test(`${system}: until it is turned on, the menu opens as soon as the system asks for it`, () => {
    writeSetting(RIGHT_DRAG, null)
    press(140, first)
    expect(middle).toEqual([])
    expect(menus).toEqual([first ? 100 : 140])
  })
}
test('a trackpad has none of it, from its first scroll until a wheel turns', () => {
  scroll(7, 1000)
  press(140)
  expect(middle).toEqual([])
  expect(menus).toEqual([140])
  // as far as a notch, in the middle of a swipe
  scroll(120, 1016)
  press(140)
  expect(middle).toEqual([])
  scroll(120, 5000)
  press(140)
  expect(middle).toHaveLength(1)
})
test('a wheel without notches looks like a trackpad: its mouse has it once two fingers turn nothing', () => {
  writeSetting(TRACKPAD, false)
  scroll(7, 1000)
  press(140)
  expect(middle).toHaveLength(1)
})

import { expect, it } from 'vitest'
import { advance, AIRBORNE, skip, steps, type Seen } from '../src/sitl/tour.ts'

const on = (more: Partial<Seen> = {}): Seen => ({ ready: true, armed: false, mode: 'Auto', height: 0, view: '2d', ...more })
const at = (step: number, mode = 'Auto') => ({ step, mode })
const id = (step: number) => steps[step]?.id

it('the demo’s tour goes on as each thing is done, and past what was done before it was pointed at', () => {
  // nothing until it is armed, whatever else is done meanwhile
  expect(advance(at(0), on({ view: 'chase' }))).toEqual(at(0))
  // armed, in Chase already: on to the view from the plane
  expect(id(advance(at(0), on({ armed: true, view: 'chase', height: 60 })).step)).toBe('fpv')
  // one by one otherwise
  expect(id(advance(at(0), on({ armed: true })).step)).toBe('chase')
  expect(id(advance(at(1), on({ armed: true, view: 'fpv' })).step)).toBe('go')
  expect(id(advance(at(3), on({ armed: true, mode: 'Guided' })).step)).toBe('mode')
})
it('a mode is changed once it is another than as that step began, and the tour ends when its last word is closed', () => {
  const modes = steps.findIndex((s) => s.id === 'mode')
  expect(advance(at(modes, 'Guided'), on({ mode: 'Guided' }))).toEqual(at(modes, 'Guided'))
  expect(id(advance(at(modes, 'Guided'), on({ mode: 'RTL' })).step)).toBe('end')
  // passed over without going there: from the mode it has by then
  expect(skip(at(modes - 1), on({ mode: 'Auto' }))).toEqual(at(modes, 'Auto'))
  expect(advance(at(steps.length - 1), on({ mode: 'RTL', armed: true }))).toEqual(at(steps.length - 1))
  expect(skip(at(steps.length - 1), on()).step).toBe(steps.length)
})
it('says that the plane is getting ready until it may be armed, and points at its views once it is up', () => {
  expect(steps[0]!.text(on({ ready: false }))).toBe('Getting ready')
  expect(steps[0]!.text(on())).toBe('Click to arm and take off')
  // in another mode it would not take off
  expect([steps[0]!.waits?.(on({ mode: 'Manual' })), steps[0]!.waits?.(on())]).toEqual([true, false])
  expect([steps[1]!.waits?.(on({ height: AIRBORNE - 1 })), steps[1]!.waits?.(on({ height: AIRBORNE }))]).toEqual([true, false])
  // only the first can't be passed over
  expect(steps.filter((s) => s.must).map((s) => s.id)).toEqual(['arm'])
})

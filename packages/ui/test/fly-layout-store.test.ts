import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { HUD, remove, sameShape, writeLayout } from '../src/fly/layout/model.ts'
import { classic } from '../src/fly/layout/presets.ts'
import { edit, keepLayout, LAYOUT, layoutNow, redo, undo } from '../src/fly/layout/store.ts'
import { desktop } from '../src/stores/clients.ts'
import { writeSetting } from '../src/stores/settings.ts'

const less = remove(classic, HUD)
beforeEach(() => {
  vi.spyOn(desktop, 'call').mockResolvedValue(undefined as never)
  writeSetting(LAYOUT, writeLayout(classic))
  edit(true)
})
afterEach(() => {
  edit(false)
  writeSetting(LAYOUT, null)
  vi.restoreAllMocks()
})

it('Undo and Redo go back and forth through the changes', () => {
  keepLayout(less)
  undo()
  expect(sameShape(layoutNow(), classic)).toBe(true)
  undo()
  redo()
  expect(sameShape(layoutNow(), less)).toBe(true)
  redo()
  expect(sameShape(layoutNow(), less)).toBe(true)
})
it('also where main says an earlier change back after a later one', () => {
  keepLayout(less)
  undo()
  redo()
  writeSetting(LAYOUT, writeLayout(classic)) // what the Undo wrote, come back late
  undo()
  redo()
  expect(sameShape(layoutNow(), less)).toBe(true)
})

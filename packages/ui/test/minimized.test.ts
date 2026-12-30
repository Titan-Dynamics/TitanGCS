import { expect, it } from 'vitest'
import { moved, placeAt, readBar, writeBar, type OnBar } from '../src/windows/bar.ts'

const bar: readonly OnBar[] = [{ id: 'ekf', title: 'EKF Status', icon: 'compass' }, { id: 'logbrowse 1', title: 'a.bin', icon: 'file', data: 'C:\\logs\\a.bin' }]

it('the bar is kept as it is, and what can’t be read is left out', () => {
  expect(readBar(writeBar(bar)!)).toEqual(bar)
  expect(writeBar([])).toBeNull()
  for (const text of ['', '{', '{}', 'null', '[null, 1, {"id":"a"}]']) expect(readBar(text)).toEqual([])
  // twice the same, and an icon there is no more
  expect(readBar('[{"id":"a","title":"A","icon":"gone"},{"id":"a","title":"A"}]')).toEqual([{ id: 'a', title: 'A', icon: 'tools' }])
})
it('one is dragged to another place among them', () => {
  expect(moved(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
  expect(moved(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  expect(moved(['a', 'b', 'c'], 3, 0)).toEqual(['a', 'b', 'c'])
  // past the half of the next one, and no further than the ends
  expect([19, 21, 61, 900, -900].map((by) => placeAt(0, by, 40, 3))).toEqual([0, 1, 2, 2, 0])
})

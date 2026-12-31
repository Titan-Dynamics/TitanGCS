import { expect, it } from 'vitest'
import { FrameStats } from '../src/map/frame-stats.ts'

it('has the rate of the latest frames, of all of them and of the slowest, and forgets the oldest', () => {
  const s = new FrameStats(100)
  expect([s.current(), s.average(), s.low(), s.count]).toEqual([0, 0, 0, 0])
  for (let i = 0; i < 70; i++) s.add(20, 5)
  for (let i = 0; i < 29; i++) s.add(10, 3)
  s.add(50, 40)
  expect(s.current(1)).toBeCloseTo(20)
  expect(s.current(30)).toBeCloseTo(1000 / ((29 * 10 + 50) / 30))
  expect(s.average()).toBeCloseTo(1000 / ((70 * 20 + 29 * 10 + 50) / 100))
  expect(s.low()).toBeCloseTo(20)
  // the oldest first
  expect([s.interval(0), s.cpu(0), s.interval(99), s.cpu(99)]).toEqual([20, 5, 50, 40])
  for (let i = 0; i < 100; i++) s.add(8, 1)
  expect([s.count, s.interval(0), s.low()]).toEqual([100, 8, 125])
})

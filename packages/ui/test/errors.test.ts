import { afterEach, expect, it, vi } from 'vitest'
import { errorText, onceAMinute } from '@tgcs/core/util/errors.ts'
import { catchErrors } from '../src/shell/errors.ts'

afterEach(() => vi.restoreAllMocks())

it('lets each text through once a minute', () => {
  let now = 0
  const once = onceAMinute(() => now)
  expect([once('a'), once('a'), once('b')]).toEqual([true, false, true])
  now = 59_999
  expect(once('a')).toBe(false)
  now = 60_000
  expect([once('a'), once('a'), once('b')]).toEqual([true, false, true])
})

it('writes the message and the stack, also where the stack has no message', () => {
  expect(errorText(new Error('boom'))).toMatch(/^Error: boom\n\s+at /)
  const firefox = Object.assign(new Error('boom'), { stack: 'f@a.js:1:2' })
  expect(errorText(firefox)).toBe('Error: boom\nf@a.js:1:2')
  expect([errorText('no'), errorText({ code: 1 }), errorText(undefined)]).toEqual(['no', '{"code":1}', 'undefined'])
})

it('writes an error nobody caught once a minute, and keeps the browser from writing it again meanwhile', () => {
  const clock = vi.spyOn(Date, 'now').mockReturnValue(1_000_000)
  const written = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  const win = new EventTarget()
  catchErrors(win as unknown as Window)
  const error = new Error('boom')
  /** whether the browser's own line was kept back */
  const thrown = (fields: object) => {
    const e = Object.assign(new Event('error', { cancelable: true }), fields)
    win.dispatchEvent(e)
    return e.defaultPrevented
  }
  expect([thrown({ error }), thrown({ error })]).toEqual([false, true])
  expect(written).toHaveBeenCalledOnce()
  expect(written.mock.calls[0]![0]).toMatch(/^Uncaught exception: Error: boom\n\s+at /)
  clock.mockReturnValue(1_060_000)
  expect(thrown({ error })).toBe(false)
  expect(written).toHaveBeenCalledTimes(2)
  // what has no stack says where it was thrown
  thrown({ error: 'no', message: 'Uncaught no', filename: 'a.js', lineno: 1, colno: 2 })
  expect(written).toHaveBeenLastCalledWith('Uncaught exception: no (a.js:1:2)')
  // the browser's notices, where nothing was thrown, are left to it
  const notice = { error: null, message: 'ResizeObserver loop completed with undelivered notifications.' }
  expect([thrown(notice), thrown(notice)]).toEqual([false, false])
  expect(written).toHaveBeenCalledTimes(3)
  const rejected = Object.assign(new Event('unhandledrejection', { cancelable: true }), { reason: error })
  win.dispatchEvent(rejected)
  expect(written.mock.lastCall![0]).toMatch(/^Unhandled rejection: Error: boom\n/)
})

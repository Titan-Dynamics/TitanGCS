import { afterEach, describe, expect, it, vi } from 'vitest'
import { clockText, dateTimeText, fileStamp, freeName, idle, shortDateText, sleep, stampTime, timeOfDay, untilAborted, within } from '../../src/util/time.ts'

const two = (n: number) => String(n).padStart(2, '0')
// a spread of values, whole and part seconds, up to a few days
const samples = (n: number): number[] => {
  let seed = 7
  const next = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
  return [0, 0.4, 0.5, 0.999, 1, 59.5, 59.999, 60, 3599.4, 3599.5, 3600, 86_399.9, 359_999, ...Array.from({ length: n }, () => next() * 400_000)]
}

describe('clockText', () => {
  it('shows minutes and seconds, then hours from an hour on, whole seconds gone by', () => {
    expect(clockText(0)).toBe('0:00')
    expect(clockText(245.9)).toBe('4:05')
    expect(clockText(3845)).toBe('1:04:05')
    expect(clockText(-245)).toBe('-4:05')
    expect(clockText(-0.5)).toBe('0:00')
    expect([clockText(NaN), clockText(Infinity), clockText(NaN, { none: '' })]).toEqual(['--', '--', ''])
  })
  it('rounds, and shows the hours and pads as asked', () => {
    expect(clockText(245.5, { round: 'round' })).toBe('4:06')
    expect(clockText(245.1, { round: 'ceil' })).toBe('4:06')
    expect(clockText(245, { hours: 'always' })).toBe('0:04:05')
    expect(clockText(3700, { hours: 'never' })).toBe('61:40')
    expect(clockText(245, { pad: 'minutes' })).toBe('04:05')
    expect(clockText(3845, { pad: 'minutes' })).toBe('1:04:05')
    expect(clockText(3845, { pad: 'all' })).toBe('01:04:05')
    expect(clockText(245, { hours: 'always', pad: 'all' })).toBe('00:04:05')
    expect(clockText(3700, { hours: 'never', pad: 'minutes' })).toBe('61:40')
  })
  it('shows milliseconds always, or where there are some', () => {
    expect(clockText(721.25, { millis: 'always' })).toBe('12:01.250')
    expect(clockText(721, { millis: 'always' })).toBe('12:01.000')
    expect(clockText(721, { millis: 'auto' })).toBe('12:01')
    expect(clockText(721.2504, { millis: 'auto' })).toBe('12:01.250')
    expect(clockText(59.9996, { millis: 'auto' })).toBe('1:00')
    expect(clockText(-0.0004, { millis: 'always' })).toBe('0:00.000')
    expect(clockText(-0.25, { millis: 'auto' })).toBe('-0:00.250')
  })
  it('writes what each clock it replaces wrote', () => {
    for (const v of samples(2000)) {
      const ms = v * 1000
      // the log list's: rounded, every field two digits
      const whole = Math.floor(v + 0.5)
      expect(clockText(v, { round: 'round', hours: 'always', pad: 'all' })).toBe([Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60].map(two).join(':'))
      // the log analysis': from ms, the hours always
      expect(clockText(ms / 1000, { hours: 'always' })).toBe(`${Math.trunc(ms / 3_600_000)}:${two(Math.trunc((ms / 60_000) % 60))}:${two(Math.trunc((ms / 1000) % 60))}`)
      // the HUD's time in the air
      expect(clockText(v, { hours: 'always', pad: 'all' })).toBe([v / 3600, (v / 60) % 60, v % 60].map((x) => two(Math.trunc(x))).join(':'))
      // a script's time: minutes two digits
      const s = Math.floor(v)
      expect(clockText(v, { pad: 'minutes' })).toBe(`${s >= 3600 ? `${Math.floor(s / 3600)}:` : ''}${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`)
      // the flight summary's: rounded, the minutes past 60
      expect(clockText(v, { round: 'round', hours: 'never' })).toBe(`${Math.floor(Math.round(v) / 60)}:${two(Math.round(v) % 60)}`)
      // the plan transfer's and the video's
      expect(clockText(v, { hours: 'never' })).toBe(`${Math.floor(v / 60)}:${two(Math.floor(v % 60))}`)
      // the RTK survey's
      expect(clockText(v, { hours: 'never', pad: 'minutes' })).toBe(`${two(Math.floor(v / 60))}:${two(Math.floor(v % 60))}`)
      // telemetry logs, by floor or ceil
      for (const ceil of [false, true]) {
        const t = ceil ? Math.ceil(ms / 1000) : Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60
        expect(clockText(ms / 1000, { round: ceil ? 'ceil' : 'floor' })).toBe(h > 0 ? `${h}:${two(m)}:${two(t % 60)}` : `${m}:${two(t % 60)}`)
      }
      // the log browser's time since the start
      for (const exact of [false, true]) {
        const n = Math.round(v * 1000), w = Math.floor(n / 1000)
        const since = `${w >= 3600 ? `${Math.floor(w / 3600)}:${two(Math.floor(w / 60) % 60)}` : Math.floor(w / 60)}:${two(w % 60)}${exact || n % 1000 ? `.${String(n % 1000).padStart(3, '0')}` : ''}`
        expect(clockText(v, { millis: exact ? 'always' : 'auto' })).toBe(since)
      }
    }
  })
})

describe('time and date text', () => {
  const at = Date.UTC(2026, 11, 17, 15, 58, 1, 250)
  it('writes the time of day', () => {
    expect(timeOfDay(at, { utc: true })).toBe('15:58:01')
    expect(timeOfDay(at, { utc: true, seconds: false })).toBe('15:58')
    expect(timeOfDay(at, { utc: true, millis: true })).toBe('15:58:01.250')
    expect(timeOfDay(at, { utc: true, seconds: false, millis: true })).toBe('15:58:01.250')
    const d = new Date(at)
    expect(timeOfDay(at)).toBe(`${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`)
    expect(timeOfDay(d)).toBe(timeOfDay(at))
  })
  it('writes the date and time', () => {
    expect(dateTimeText(at, { utc: true })).toBe('2026-12-17 15:58:01')
    expect(dateTimeText(at, { utc: true, time: 'none' })).toBe('2026-12-17')
    expect(dateTimeText(at, { utc: true, time: 'minutes', between: '  ' })).toBe('2026-12-17  15:58')
    expect(dateTimeText(at, { utc: true, time: 'millis', between: 'T' })).toBe('2026-12-17T15:58:01.250')
    const early = new Date(0)
    early.setUTCFullYear(5, 0, 2)
    expect(dateTimeText(early.getTime(), { utc: true, time: 'none' })).toBe('0005-01-02')
    const d = new Date(at)
    expect(dateTimeText(at)).toBe(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`)
  })
  it('writes the short date of the locale, and nothing for none', () => {
    expect(shortDateText(at, 'en-US')).toBe(new Date(at).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' }))
    expect([shortDateText(null), shortDateText(undefined)]).toEqual(['', ''])
  })
})

describe('log file names', () => {
  it('stamps a name and reads the time back', () => {
    const at = new Date(2026, 11, 14, 0, 55, 1)
    expect(fileStamp(at)).toBe('2026-12-14 00-55-01')
    expect(fileStamp(at.getTime())).toBe('2026-12-14 00-55-01')
    expect(stampTime('2026-12-14 00-55-01-2.tlog')).toBe(at.getTime())
    expect(stampTime(fileStamp(at))).toBe(at.getTime())
  })
  it('reads no time from another name, or a date that does not exist', () => {
    expect(stampTime('flight.tlog')).toBeUndefined()
    expect(stampTime('2026-02-30 10-00-00.tlog')).toBeUndefined()
    expect(stampTime('2026-12-14 24-00-00.tlog')).toBeUndefined()
    expect(stampTime('0099-12-14 10-00-00.tlog')).toBeUndefined()
  })
  it('numbers a name that is taken', () => {
    const taken = new Set(['a', 'a-1', 'a-2'])
    expect(freeName('a', (n) => taken.has(n))).toBe('a-3')
    expect(freeName('b', (n) => taken.has(n))).toBe('b')
  })
})

describe('waits', () => {
  afterEach(() => { vi.useRealTimers() })
  it('sleeps, and rejects with the reason once aborted', async () => {
    vi.useFakeTimers()
    let done = false
    void sleep(100).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(99)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)

    const stop = new AbortController()
    const slept = sleep(100, stop.signal)
    stop.abort(new Error('stopped'))
    await expect(slept).rejects.toThrow('stopped')
    await expect(sleep(100, stop.signal)).rejects.toThrow('stopped')
    expect(vi.getTimerCount()).toBe(0)
  })
  it('idles until the time is up or the signal is aborted, without an error', async () => {
    vi.useFakeTimers()
    const stop = new AbortController()
    let done = false
    void idle(1000, stop.signal).then(() => { done = true })
    await vi.advanceTimersByTimeAsync(10)
    expect(done).toBe(false)
    stop.abort()
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
    await expect(idle(1000, stop.signal)).resolves.toBeUndefined()
    const timed = idle(50)
    await vi.advanceTimersByTimeAsync(50)
    await expect(timed).resolves.toBeUndefined()
  })
  it('waits until a signal is aborted', async () => {
    const stop = new AbortController()
    let done = false
    void untilAborted(stop.signal).then(() => { done = true })
    await Promise.resolve()
    expect(done).toBe(false)
    stop.abort()
    await Promise.resolve()
    expect(done).toBe(true)
    await expect(untilAborted(stop.signal)).resolves.toBeUndefined()
  })
  it('gives the answer, or the fallback once the time is up', async () => {
    vi.useFakeTimers()
    await expect(within(Promise.resolve(1), 100, 'late')).resolves.toBe(1)
    expect(vi.getTimerCount()).toBe(0)
    const never = new Promise<number>(() => {})
    const late = within(never, 100, false)
    await vi.advanceTimersByTimeAsync(100)
    await expect(late).resolves.toBe(false)
    const nothing = within(never, 10)
    await vi.advanceTimersByTimeAsync(10)
    await expect(nothing).resolves.toBeUndefined()
    await expect(within(Promise.reject(new Error('no')), 100)).rejects.toThrow('no')
    expect(vi.getTimerCount()).toBe(0)
  })
})

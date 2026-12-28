/** Times as text, and waits. Only the timers and AbortSignal of globals.d.ts are used, so it runs in Node, browsers and workers. */

const pad = (n: number, width = 2) => String(n).padStart(width, '0')
/** what a clock shows for a value that is not a number */
const NONE = '--'

export interface ClockOptions {
  /** how a part of a second goes: 'floor' (the default), 'round' or 'ceil' */
  round?: 'floor' | 'round' | 'ceil'
  /** 'auto' shows them from an hour on (the default), 'always' gives '0:04:05', 'never' lets the minutes pass 60 ('61:40') */
  hours?: 'auto' | 'always' | 'never'
  /** two digits for the minutes ('04:05'), or for the hours too ('01:04:05'); 'none' is the default */
  pad?: 'none' | 'minutes' | 'all'
  /** to the millisecond, '.250': 'always', or 'auto' only where it isn't .000. It rounds to the millisecond, not by `round`. */
  millis?: 'auto' | 'always'
  /** for a value that is not finite: '--' */
  none?: string
}
/**
 * Seconds as a clock shows them: '4:05', and '1:04:05' from an hour on, with '-' before a negative that isn't 0 as
 * shown. The options give the other clocks of the app.
 */
export function clockText(seconds: number, o: ClockOptions = {}): string {
  if (!Number.isFinite(seconds)) return o.none ?? NONE
  const abs = Math.abs(seconds)
  const ms = o.millis ? Math.round(abs * 1000) : 0
  const whole = o.millis ? Math.floor(ms / 1000) : Math[o.round ?? 'floor'](abs)
  const hours = Math.floor(whole / 3600)
  const withHours = o.hours === 'always' || (o.hours !== 'never' && hours > 0)
  const minutes = withHours ? Math.floor(whole / 60) % 60 : Math.floor(whole / 60)
  const style = o.pad ?? 'none'
  const text = withHours
    ? `${style === 'all' ? pad(hours) : hours}:${pad(minutes)}:${pad(whole % 60)}`
    : `${style === 'none' ? minutes : pad(minutes)}:${pad(whole % 60)}`
  const fraction = o.millis === 'always' || (o.millis === 'auto' && ms % 1000 !== 0) ? `.${pad(ms % 1000, 3)}` : ''
  return `${seconds < 0 && (o.millis ? ms : whole) > 0 ? '-' : ''}${text}${fraction}`
}

interface Parts { year: number; month: number; day: number; hours: number; minutes: number; seconds: number; millis: number }
function partsOf(at: number | Date, utc: boolean): Parts {
  const d = new Date(at)
  return utc
    ? { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hours: d.getUTCHours(), minutes: d.getUTCMinutes(), seconds: d.getUTCSeconds(), millis: d.getUTCMilliseconds() }
    : { year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate(), hours: d.getHours(), minutes: d.getMinutes(), seconds: d.getSeconds(), millis: d.getMilliseconds() }
}

export interface TimeOfDayOptions {
  /** ':SS' after the minutes; true by default */
  seconds?: boolean
  /** '.mmm' after the seconds, which it shows even where `seconds` is false */
  millis?: boolean
  /** in UTC rather than where the computer is */
  utc?: boolean
}
/** The time of day of a time in ms since 1970: '14:05:09', on 24 hours, where the computer is. */
export function timeOfDay(ms: number | Date, o: TimeOfDayOptions = {}): string {
  const p = partsOf(ms, o.utc === true)
  const seconds = o.seconds !== false || o.millis === true
  return `${pad(p.hours)}:${pad(p.minutes)}${seconds ? `:${pad(p.seconds)}` : ''}${o.millis ? `.${pad(p.millis, 3)}` : ''}`
}

export interface DateTimeOptions {
  /** how much of the time follows the date: 'seconds' by default; 'none' leaves it out */
  time?: 'none' | 'minutes' | 'seconds' | 'millis'
  /** what is between the date and the time: one space by default */
  between?: string
  /** in UTC rather than where the computer is */
  utc?: boolean
}
/** '2026-12-17 15:58:01': the year in 4 digits, the time on 24 hours, where the computer is. */
export function dateTimeText(ms: number | Date, o: DateTimeOptions = {}): string {
  const time = o.time ?? 'seconds'
  const date = dateOf(partsOf(ms, o.utc === true))
  if (time === 'none') return date
  return `${date}${o.between ?? ' '}${timeOfDay(ms, { seconds: time !== 'minutes', millis: time === 'millis', utc: o.utc === true })}`
}
const dateOf = (p: Parts): string => `${pad(p.year, 4)}-${pad(p.month)}-${pad(p.day)}`

/** The locale's short date and time ('12/17/26, 3:58 PM' in en-US); '' for none. */
export const shortDateText = (ms: number | null | undefined, locale?: string): string =>
  ms === null || ms === undefined ? '' : new Date(ms).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })

/** The time in a log's file name: '2026-12-14 00-55-01' (yyyy-MM-dd HH-mm-ss), where the computer is. */
export function fileStamp(at: number | Date): string {
  const p = partsOf(at, false)
  return `${dateOf(p)} ${pad(p.hours)}-${pad(p.minutes)}-${pad(p.seconds)}`
}
/** The time a name starting with a `fileStamp` gives, where the computer is; undefined for another name, or a date that doesn't exist. */
export function stampTime(name: string): number | undefined {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d)-(\d\d)-(\d\d)/.exec(name)
  if (!m) return undefined
  const [y, mo, d, h, mi, s] = m.slice(1).map(Number) as [number, number, number, number, number, number]
  const t = new Date(y, mo - 1, d, h, mi, s)
  return t.getFullYear() === y && t.getMonth() === mo - 1 && t.getDate() === d && h < 24 && mi < 60 && s < 60 ? t.getTime() : undefined
}
/** `base`, or where `taken` says it is, base-1, base-2 and so on: the first that isn't. The caller adds its extensions in `taken`. */
export function freeName(base: string, taken: (name: string) => boolean): string {
  let name = base
  for (let n = 1; taken(name); n++) name = `${base}-${n}`
  return name
}

/** Resolves after `ms`. With a signal, it rejects with the signal's reason once it is aborted, at once if it already is. */
export function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const stop = () => {
      clearTimeout(timer)
      reject(signal!.reason as Error)
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop)
      resolve()
    }, ms)
    signal?.addEventListener('abort', stop, { once: true })
  })
}
/** Resolves after `ms`, or as soon as the signal is aborted. It never rejects: the caller looks at `signal.aborted`. */
export function idle(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve()
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
      resolve()
    }
    signal?.addEventListener('abort', done)
  })
}
/** Resolves once the signal is aborted, at once if it already is. It sets no timer. */
export const untilAborted = (signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) resolve()
    else signal.addEventListener('abort', () => { resolve() }, { once: true })
  })
/**
 * What `p` settles with, or `otherwise` once `ms` have passed without it. A rejection of `p` passes through; the timer
 * is cleared either way.
 */
export function within<T, F = undefined>(p: Promise<T>, ms: number, otherwise?: F): Promise<T | F> {
  let timer: TimerHandle | undefined
  const late = new Promise<F>((resolve) => { timer = setTimeout(() => { resolve(otherwise as F) }, ms) })
  return Promise.race([p, late]).finally(() => { clearTimeout(timer) })
}

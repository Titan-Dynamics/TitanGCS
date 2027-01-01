/**
 * How a rate controller follows what it is asked for, from its messages in a log, as ArduPilot's PID Review works it out
 * (github.com/ArduPilot/WebTools, PIDReview/PIDReview.js, GPL v3): the spectra of its parts, and its answer to a step.
 */
import type { PidAxis, PidKey, PidResult, PidSet, PidSetResult, SpectrogramResult, StepStats } from '../api/services-logs.ts'
import { Transform } from './fft.ts'
import type { DataLog } from './format.ts'
import { logParams } from './query.ts'
import { binFrequencies, binsOf, WindowFft, windowRange, windowsIn } from './windows.ts'

const DEG = 180 / Math.PI
interface Source { type: string; field?: 'R' | 'P' | 'Y'; name: string; prefix: string; scale: number; unit: 'deg/s' | 'm/s' }
const axes = (types: readonly [string, string, string], prefixes: readonly [string, string, string], scale: number): Source[] =>
  ['Roll', 'Pitch', 'Yaw'].map((name, i) => ({ type: types[i]!, name, prefix: prefixes[i]!, scale, unit: 'deg/s' }))
// RATE has degrees a second already, and what was asked for before its filter
const rates = (prefixes: readonly [string, string, string]): Source[] =>
  ['Roll', 'Pitch', 'Yaw'].map((name, i) => ({ type: 'RATE', field: (['R', 'P', 'Y'] as const)[i]!, name, prefix: prefixes[i]!, scale: 1, unit: 'deg/s' }))
const COPTER = ['ATC_RAT_RLL_', 'ATC_RAT_PIT_', 'ATC_RAT_YAW_'] as const, VTOL = ['Q_A_RAT_RLL_', 'Q_A_RAT_PIT_', 'Q_A_RAT_YAW_'] as const
const SOURCES: Partial<Record<NonNullable<DataLog['firmware']>, Source[]>> = {
  ArduRover: [
    { type: 'PIDS', name: 'Steering', prefix: 'ATC_STR_RAT_', scale: DEG, unit: 'deg/s' },
    { type: 'PIDA', name: 'Speed', prefix: 'ATC_SPEED_', scale: 1, unit: 'm/s' },
  ],
  ArduCopter2: [...axes(['PIDR', 'PIDP', 'PIDY'], COPTER, DEG), ...rates(COPTER)],
  ArduPlane: [...axes(['PIDR', 'PIDP', 'PIDY'], ['RLL_RATE_', 'PTCH_RATE_', 'YAW_RATE_'], 1), ...axes(['PIQR', 'PIQP', 'PIQY'], VTOL, DEG), ...rates(VTOL)],
}
const idOf = (s: Source): string => s.type + (s.field ?? '')
/** the parameters of a controller, without what they begin with */
export const PID_PARAMS = ['P', 'I', 'D', 'FF', 'D_FF', 'IMAX', 'FLTT', 'NTF', 'FLTE', 'NEF', 'FLTD', 'SMAX'] as const

/** what changes within so long, in ms, is one set of values */
const TOGETHER = 1000
/** The values a controller's parameters had, one set after the other; nothing where the log has none. In ms. */
function setsOf(log: DataLog, prefix: string): PidSet[] {
  const changes = logParams(log).filter((p) => p.name.startsWith(prefix) && (PID_PARAMS as readonly string[]).includes(p.name.slice(prefix.length)))
    .flatMap((p) => p.changes.map((c, i) => ({ ...c, name: p.name.slice(prefix.length), first: i === 0 }))).sort((a, b) => a.line - b.line)
  if (!changes.length) return []
  const sets: PidSet[] = []
  let now: PidSet = { from: -Infinity, to: Infinity, values: {} }, ended = -Infinity
  for (const c of changes) {
    if (!c.first) {
      if (c.timeMs - ended > TOGETHER) {
        sets.push({ ...now, to: ended = c.timeMs })
        now = { ...now, values: { ...now.values } }
      }
      now.from = c.timeMs
    }
    now.values[c.name] = c.value
  }
  return [...sets, now]
}

/** Samples without a hole, all of them under one set of values: from `start` up to `end`. */
export interface Batch { set: number; start: number; end: number; rate: number }
/** no fewer samples than this in a batch */
const FEWEST = 64
/** Splits samples where some are missing, and where the values change. Two that are missing are a hole. */
export function batchesOf(times: ArrayLike<number>, sets: readonly { from: number; to: number }[]): Batch[] {
  const out: Batch[] = [], last = times.length - 1
  let set = 0, start = 0, count = 0
  for (let j = 1; j <= last; j++) {
    const t = times[j]!
    if (t < sets[set]!.from) { start = j + 1; continue }
    count++
    const over = t > sets[set]!.to
    if ((t - times[j - 1]!) * count > (t - times[start]!) * 5 || j === last || over) {
      if (count >= FEWEST) out.push({ set, start, end: j, rate: ((j - 1 - start) * 1000) / (times[j - 1]! - times[start]!) })
      while (t > sets[set]!.to && set < sets.length - 1) set++
      start = j
      count = 0
    }
  }
  return out
}

/** A controller's samples, as they are in the log: `times` in ms. */
export interface PidData { axis: PidAxis; times: Float64Array; values: Partial<Record<PidKey, Float64Array>>; batches: Batch[] }

/** The controllers a log has the messages and the parameters of. */
export function pidSources(log: DataLog): { id: string; type: string; name: string }[] {
  const sources = (log.firmware && SOURCES[log.firmware]) ?? [], names = sources.length ? logParams(log).map((p) => p.name) : []
  return sources.filter((s) => (log.counts.get(s.type) ?? 0) > FEWEST && names.some((n) => n.startsWith(s.prefix))).map((s) => ({ id: idOf(s), type: s.type, name: s.name }))
}
/** Reads a controller's messages. */
export function* pidData(log: DataLog, id: string): Generator<number, PidData> {
  const source = ((log.firmware && SOURCES[log.firmware]) ?? []).find((s) => idOf(s) === id), sets = source ? setsOf(log, source.prefix) : []
  if (!source || !sets.length) throw new Error('The log has no such controller')
  const total = log.counts.get(source.type) ?? 0, times = new Float64Array(total), { field, scale } = source
  const columns: { key: PidKey; field: string; scale: number; to: Float64Array }[] = []
  const column = (key: PidKey, name: string, by = 1) => columns.push({ key, field: name, scale: by, to: new Float64Array(total) })
  let n = 0
  for (const r of log.of(source.type)) {
    if (n === 0) {
      if (field) { column('Tar', `${field}Des`); column('Act', field); column('Out', `${field}Out`) } else {
        for (const key of ['Tar', 'Act', 'Err'] as const) column(key, key, scale)
        for (const key of ['P', 'I', 'D', 'FF', 'DFF'] as const) if (r.has(key)) column(key, key)
      }
    }
    times[n] = r.timeMs
    for (const c of columns) c.to[n] = r.number(c.field) * c.scale
    if (++n % 4096 === 0) yield n / total
  }
  const values: PidData['values'] = Object.fromEntries(columns.map((c) => [c.key, c.to.subarray(0, n)]))
  if (!field) values.Out = Float64Array.from({ length: n }, (_, i) => (['P', 'I', 'D', 'FF', 'DFF'] as const).reduce((sum, k) => sum + (values[k]?.[i] ?? 0), 0))
  const batches = batchesOf(times.subarray(0, n), sets)
  return {
    axis: {
      id, type: source.type, name: source.name, unit: source.unit, ...(scale !== 1 && { radians: true }), prefix: source.prefix, from: times[0]!, to: times[n - 1]!, keys: Object.keys(values) as PidKey[],
      sets: sets.map((s, i) => ({ ...s, longest: Math.max(0, ...batches.filter((b) => b.set === i).map((b) => b.end - b.start)) })),
    },
    times: times.subarray(0, n), values, batches,
  }
}

/** the step's answer is worked out for so long, in s */
const STEP = 0.5
/** and from no target under this, in its unit */
const LEAST_TARGET = 20
/** up to this frequency, in Hz, the target is taken to be one and not noise */
const CUTOFF = 25
/** no more single answers than this go to the screen */
const MOST_STEPS = 80

/** What a Wiener filter adds to the target's power at each frequency: little up to the cutoff, and much past it. */
function noiseOf(size: number, rate: number): Float64Array {
  const bins = binsOf(size)
  let low = 0
  while (low < bins && (low * rate) / size <= CUTOFF) low++
  const length = Math.min(bins, 2 * low - 2), middle = Math.ceil(length / 2), wide = length / 6
  const sum = new Float64Array(length)
  for (let i = 0, all = 0; i < length; i++) sum[i] = all += Math.exp((-0.5 / wide ** 2) * (i - middle) ** 2)
  return Float64Array.from({ length: bins }, (_, i) => 1 / ((1 + 1e-9 - (i < length ? sum[i]! / sum[length - 1]! : 1)) * 10))
}
/** The answer to a step, by how the actual rate follows the target in one window after the other (PID-Analyzer's way). */
class Steps {
  readonly length: number
  readonly #target: WindowFft
  readonly #actual: WindowFft
  readonly #inverse: Transform
  readonly #noise: Float64Array
  readonly #re: Float64Array
  readonly #im: Float64Array
  readonly #sum: Float64Array
  #each: Float64Array[] = []
  #every = 1
  #count = 0
  constructor(size: number, rate: number) {
    this.#target = new WindowFft(size)
    this.#actual = new WindowFft(size)
    this.#inverse = new Transform(size)
    this.#noise = noiseOf(size, rate)
    this.#re = new Float64Array(size)
    this.#im = new Float64Array(size)
    this.length = Math.min(Math.ceil(STEP * rate), size)
    this.#sum = new Float64Array(this.length)
  }
  add(target: Float64Array, actual: Float64Array, at: number): void {
    const x = this.#target, y = this.#actual, { size } = x, { order } = this.#inverse, re = this.#re, im = this.#im
    x.run(target, at)
    if (x.largest < LEAST_TARGET) return
    y.run(actual, at)
    for (let i = 0; i <= size / 2; i++) {
      // both halves of the spectrum have half of what WindowFft gives one
      const k = i === 0 || i === size / 2 ? 1 : 0.5, xr = x.re[i]! * k, xi = x.im[i]! * k, yr = y.re[i]! * k, yi = y.im[i]! * k
      const power = xr * xr + xi * xi + this.#noise[i]!, hr = (yr * xr + yi * xi) / power, hi = (yi * xr - yr * xi) / power
      // turned round, for a transform that goes the other way
      re[order[i]!] = hr
      im[order[i]!] = -hi
      if (k === 0.5) {
        re[order[size - i]!] = hr
        im[order[size - i]!] = hi
      }
    }
    this.#inverse.run(re, im)
    const one = new Float64Array(this.length)
    for (let i = 0, all = 0; i < this.length; i++) {
      one[i] = all += re[i]! / size
      this.#sum[i]! += all
    }
    if (this.#count++ % this.#every !== 0) return
    this.#each.push(one)
    if (this.#each.length <= MOST_STEPS) return
    this.#each = this.#each.filter((_, i) => i % 2 === 0)
    this.#every *= 2
  }
  result(rate: number): PidSetResult['step'] {
    if (!this.#count) return undefined
    const mean = this.#sum.map((v) => v / this.#count), stats = stepStats(mean, rate)
    return { mean, each: this.#each, count: this.#count, ...(stats && { stats }) }
  }
}

// of the answer to a step, in s: up to where it is looked at, as it turns up or down at its end, and from where it is taken to have settled
const END = 0.4, SETTLED = 0.2, RISING = 0.05, BAND = 0.05
/** What the answer to a step says; nothing where it is too short. */
export function stepStats(step: Float64Array, rate: number): StepStats | undefined {
  // the first sample at or after a time, whatever the last digit of the rate is
  const index = (t: number) => Math.ceil(t * rate - 1e-6)
  const end = index(END), settled = index(SETTLED)
  if (end > step.length || end < 20 || settled >= end - 1) return undefined
  const final = step.subarray(settled, end).reduce((a, b) => a + b, 0) / (end - settled)
  if (!(final >= 0.5 && final <= 1.5)) return { final }
  const low = step.findIndex((y) => y >= 0.1 * final), high = step.findIndex((y) => y >= 0.9 * final)
  let top = 0
  for (let i = 1; i < end; i++) if (step[i]! > step[top]!) top = i
  const peak = step[top]!, from = Math.max(0, index((end - 1) / rate - RISING)), last = step[end - 1]!
  // one that still rises at the end has no overshoot, by where it is going there and not by its last sample, which is noise
  const rising = top >= from && last > step[from]! && peak - last <= BAND * final
  let calm = 0
  for (let i = end - 1; i >= 0 && !calm; i--) if (Math.abs(step[i]! - final) > BAND * final) calm = i + 1
  return {
    final, peak, peakTime: top / rate, overshoot: rising ? 0 : Math.max(0, (peak - final) / final) * 100,
    ...(low >= 0 && high >= 0 && high < end && { rise: (high - low) / rate }), ...(calm < end && { settling: calm / rate }),
  }
}

/** The mean of the batches' rates, of those a window fits in. */
function rateOf(data: PidData, size: number): number {
  const fit = data.batches.filter((b) => b.end - b.start >= size)
  return fit.length ? fit.reduce((n, b) => n + b.rate, 0) / fit.length : 0
}
/** When the middles of a batch's windows were, in ms. */
const middles = (data: PidData, b: Batch, size: number, step: number): Float64Array =>
  Float64Array.from({ length: windowsIn(b.end - b.start, size, step) }, (_, i) => data.times[b.start]! + ((i * step + size / 2) * 1000) / b.rate)

/** The spectra and the answer to a step of each set of values, from `from` to `to`, in ms. One without enough samples in a row has none. */
export function* pidReview(data: PidData, size: number, from = -Infinity, to = Infinity): Generator<number, PidResult> {
  const rate = rateOf(data, size), bins = binsOf(size), fft = new WindowFft(size), keys = data.axis.keys
  const half = size / 2, often = Math.round(size / 16), density = fft.hann.density(rate / size)
  const sets: (PidSetResult | null)[] = []
  for (const [s] of data.axis.sets.entries()) {
    const batches = data.batches.filter((b) => b.set === s && b.end - b.start >= size)
    const sums = keys.map(() => ({ amplitude: new Float64Array(bins), power: new Float64Array(bins) })), steps = batches.length ? new Steps(size, rate) : undefined
    let windows = 0, done = 0
    for (const [n, b] of batches.entries()) {
      const part = (d: number) => (s + (n + d) / batches.length) / data.axis.sets.length
      const [first, end] = windowRange(middles(data, b, size, half), from, to)
      for (let w = first; w < end; w++) {
        for (const [k, key] of keys.entries()) {
          fft.run(data.values[key]!, b.start + w * half)
          for (let i = 0; i < bins; i++) {
            const square = fft.re[i]! ** 2 + fft.im[i]! ** 2
            sums[k]!.amplitude[i]! += Math.sqrt(square)
            sums[k]!.power[i]! += square
          }
        }
        windows++
        if (++done % 16 === 0) yield part((0.3 * (w - first)) / (end - first))
      }
      // the step's windows lie closer, as no amplitude is read from them
      const [one, all] = windowRange(middles(data, b, size, often), from, to)
      for (let w = one; w < all; w++) {
        steps!.add(data.values.Tar!, data.values.Act!, b.start + w * often)
        if (++done % 16 === 0) yield part(0.3 + (0.7 * (w - one)) / (all - one))
      }
    }
    const of = (i: 'amplitude' | 'power', by: number) => Object.fromEntries(keys.map((key, k) => [key, sums[k]![i].map((v) => (v * by) / windows)]))
    const step = steps?.result(rate)
    sets.push(windows ? { windows, amplitude: of('amplitude', fft.hann.amplitude), power: of('power', density), ...(step && { step }) } : null)
  }
  return { freq: binFrequencies(size, rate), rate, size, sets }
}

const MOST_COLUMNS = 2000
/** One of the signals over time: a column for each window, in dB. */
export function* pidSpectrogram(data: PidData, key: PidKey, size: number): Generator<number, SpectrogramResult> {
  const x = data.values[key]
  if (!x) throw new Error('The log has no such signal')
  const fft = new WindowFft(size), bins = binsOf(size), step = size / 2, rate = rateOf(data, size), batches = data.batches.filter((b) => b.end - b.start >= size)
  const every = Math.ceil(batches.reduce((n, b) => n + windowsIn(b.end - b.start, size, step), 0) / MOST_COLUMNS), times: number[] = [], rows: Float32Array[] = []
  let n = 0
  for (const [k, b] of batches.entries()) {
    for (const [w, t] of middles(data, b, size, step).entries()) {
      if (n++ % every !== 0) continue
      fft.run(x, b.start + w * step)
      times.push(t)
      rows.push(Float32Array.from({ length: bins }, (_, i) => 20 * Math.log10(Math.hypot(fft.re[i]!, fft.im[i]!) * fft.hann.amplitude + Number.MIN_VALUE)))
      if (rows.length % 32 === 0) yield k / batches.length
    }
  }
  const db = new Float32Array(rows.length * bins)
  for (const [i, r] of rows.entries()) db.set(r, i * bins)
  return { times: Float64Array.from(times), freq: binFrequencies(size, rate), db, rate }
}

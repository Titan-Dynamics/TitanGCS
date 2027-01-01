/**
 * What the gyro filters of a flight did, and what others would have done, as ArduPilot's Filter Review works it out
 * (github.com/ArduPilot/WebTools, FilterReview/FilterReview.js, GPL v3): the vibration before and after them, and how far they set it back.
 */
import type { FilterReview, FilterSettings, GyroInfo, GyroSpectrum, NotchReview, SpectrogramResult } from '../api/services-logs.ts'
import { lowPass, notch, notchDepth, NOTCH_MODE, NOTCH_OPTION, type Biquad } from './filters.ts'
import { fftSources, samplesOf } from './fft.ts'
import type { DataLog } from './format.ts'
import { followed, valueAt, type Followed, type ReviewNotch, type Track, type Tracking } from './notch-tracking.ts'
import { paramValues } from './query.ts'
import { binFrequencies, binsOf, WindowFft, windowRange, windowsIn } from './windows.ts'

export const HARMONICS = 16
const MOST_GYROS = 3
/** What batches are rounded to: 16 bits, as white noise. Raw samples are floats, and have next to none. */
const BATCH_NOISE = 1 / (Math.sqrt(3) * 2 ** 15.5)

/** The gyros a log has fast samples of, before and after their filters. */
export function gyroInfo(log: DataLog): GyroInfo {
  const params = paramValues(log), ids = ['INS_GYR_ID', 'INS_GYR2_ID', 'INS_GYR3_ID'], gyros = ids.filter((n) => (params.get(n) ?? 0) > 0).length
  const all = fftSources(log).filter((s) => s.sensor === 'GYR' && s.kind !== 'imu')
  const batch = params.get('INS_LOG_BAT_OPT') ?? 0, raw = params.get('INS_RAW_LOG_OPT') ?? 0
  const sources = all.flatMap((s) => {
    const most = Math.max(...all.filter((o) => o.kind === s.kind).map((o) => o.instance))
    // with both, those after the filters follow the gyros' own
    const both = gyros > 0 && (s.kind === 'batch' ? (batch & 4) !== 0 || ((batch & 2) !== 0 && (batch & 1) !== 0) || most >= gyros : (raw & 8) !== 0)
    const second = both && s.instance >= gyros, sensor = second ? s.instance - gyros : s.instance
    return sensor < MOST_GYROS ? [{ id: s.id, kind: s.kind as 'batch' | 'raw', sensor, after: second || (!both && (s.kind === 'batch' ? (batch & 2) !== 0 : (raw & 4) !== 0)), rate: s.rate }] : []
  })
  const version = log.formats.get('VER')?.fields.includes('FV') ? [...log.of('VER')][0]?.number('FV') ?? 1 : 1
  const ekf = params.get('EK3_PRIMARY'), flown = flightOf(log), flight = flown && sampledIn(log, flown) ? flown : undefined
  return { sources, version, ids: ids.map((n) => params.get(n) ?? 0), primary: params.get('AHRS_EKF_TYPE') === 3 && ekf !== undefined ? ekf : 0, ...(flight && { flight }) }
}
/** From a second after the throttle first rises until one before it last falls, in ms. */
function flightOf(log: DataLog): [from: number, to: number] | undefined {
  let first: number | undefined, last = 0
  if (!log.formats.get('RATE')?.fields.includes('AOut')) return undefined
  for (const r of log.of('RATE')) if (r.number('AOut') > 0) last = (first ??= r.timeMs, r.timeMs)
  return first !== undefined && last - first > 4000 ? [first + 1000, last - 1000] : undefined
}
/** Whether it has fast samples of a gyro: batches can end before the takeoff. */
function sampledIn(log: DataLog, [from, to]: [from: number, to: number]): boolean {
  for (const type of ['ISBH', 'GYR']) {
    if (log.counts.has(type)) for (const r of log.of(type)) if (r.timeMs >= from && r.timeMs <= to && (type === 'GYR' || r.number('type') !== 0)) return true
  }
  return false
}

/** The magnitude of every frequency in every window of a gyro's samples: `axes` has window after window. Times in ms, of their middles. */
export interface GyroWindows { kind: 'batch' | 'raw'; rate: number; size: number; times: Float64Array; axes: Float32Array[]; from: number; to: number; correction: WindowFft['hann'] }
export function* gyroWindows(log: DataLog, source: GyroInfo['sources'][number], wanted: number): Generator<number, GyroWindows> {
  const read = samplesOf(log, source.id)
  let step = read.next()
  for (; !step.done; step = read.next()) yield step.value * 0.5
  const { runs } = step.value, longest = Math.max(0, ...runs.map((r) => r.axes[0]!.length))
  let size = wanted
  while (size > longest) size /= 2
  if (size < 64) throw new Error('There are too few samples for a spectrum')
  const bins = binsOf(size), count = runs.reduce((n, r) => n + windowsIn(r.axes[0]!.length, size, size / 2), 0), fft = new WindowFft(size)
  const times = new Float64Array(count), axes = [0, 1, 2].map(() => new Float32Array(count * bins))
  let n = 0
  for (const r of runs) for (let w = 0; w < windowsIn(r.axes[0]!.length, size, size / 2); w++) {
    times[n] = r.time + ((w * (size / 2) + size / 2) * 1000) / r.rate
    for (const [a, x] of r.axes.entries()) {
      fft.run(x, w * (size / 2))
      for (let i = 0; i < bins; i++) axes[a]![n * bins + i] = Math.hypot(fft.re[i]!, fft.im[i]!)
    }
    if (++n % 32 === 0) yield 0.5 + (0.5 * n) / count
  }
  const last = runs.at(-1)!
  return { kind: source.kind, rate: runs.reduce((n, r) => n + r.rate, 0) / runs.length, size, times, axes, from: runs[0]!.time, to: last.time + (last.axes[0]!.length * 1000) / last.rate, correction: fft.hann }
}
/** How much of the time is in a window. It is lost where samples are missing, and where too few are left at an end. */
function usable(w: GyroWindows, from: number, to: number): number | undefined {
  const start = Math.max(from, w.from), end = Math.min(to, w.to), half = (w.size * 500) / w.rate
  if (!(end > start)) return undefined
  let covered = 0, until = start
  for (const t of w.times) {
    const a = Math.max(t - half, until), b = Math.min(t + half, end)
    if (b <= a) continue
    covered += b - a
    until = b
  }
  return covered / (end - start)
}

/** The lowest a harmonic is held at or fades out under. */
export const leastOf = (p: ReviewNotch, harmonic: number, version: number): number =>
  version < 2 ? 0 : p.freq * p.minRatio * (p.options & NOTCH_OPTION.lowestFreq ? harmonic : 1)
/** The notches there are for one place of the first harmonic. */
export function notchesAt(rate: number, p: ReviewNotch, first: number, version: number): Biquad[] {
  const out: Biquad[] = [], depth = notchDepth(p.attenuation)
  const parts = p.options & NOTCH_OPTION.double ? 2 : p.options & NOTCH_OPTION.triple ? 3 : p.options & NOTCH_OPTION.quintuple && version >= 4 ? 5 : 1
  const spread = p.bandwidth / (32 * p.freq), places = [...(parts === 2 ? [] : [1]), ...(parts > 1 ? [1 - spread, 1 + spread] : []), ...(parts === 5 ? [1 - 2 * spread, 1 + 2 * spread] : [])]
  for (let n = 1; n <= HARMONICS; n++) {
    if (!(p.harmonics & (1 << (n - 1)))) continue
    const center = first * n, bandwidth = (p.bandwidth * n) / parts, least = leastOf(p, n, version), off = least / 4
    if (center <= bandwidth / 2 || center >= rate / 2 || center < off) continue
    const faded = center < least ? 1 + (depth - 1) * ((center - off) / (least - off)) : depth
    for (const place of places) {
      const q = notch(rate, Math.max(center, least) * place, bandwidth, faded)
      if (q) out.push(q)
    }
  }
  return out
}

/** The filters of a flight: those that stay as they are, and those that follow something. */
class Filters {
  readonly still: Biquad[]
  readonly #rate: number
  readonly #version: number
  readonly #moving: { p: ReviewNotch; by: Followed }[] = []
  constructor(rate: number, s: FilterSettings, t: Tracking) {
    const low = lowPass(rate, s.lowPass)
    this.#rate = rate
    this.#version = s.version
    this.still = low ? [low] : []
    for (const p of s.notches) {
      const by = p.enable > 0 ? followed(p, t, s.version) : undefined
      if (!by) continue
      if (p.mode === NOTCH_MODE.fixed || p.ref === 0) this.still.push(...notchesAt(rate, p, by.place(0), s.version))
      else this.#moving.push({ p, by })
    }
  }
  /** Those that follow something, at a time in ms. */
  at(time: number): Biquad[] {
    return this.#moving.flatMap(({ p, by }) => by.tracks.flatMap((t) => notchesAt(this.#rate, p, by.place(valueAt(t, time)), this.#version)))
  }
}
/** How filters change the strength of each of some frequencies, and when: both of them without any jump, for filters whose zeros and poles are in the circle. */
class Response {
  readonly #cos: Float64Array
  readonly #sin: Float64Array
  readonly #cos2: Float64Array
  readonly #sin2: Float64Array
  constructor(freq: ArrayLike<number>, rate: number) {
    const w = Float64Array.from(freq, (f) => (2 * Math.PI * f) / rate)
    this.#cos = w.map(Math.cos)
    this.#sin = w.map(Math.sin)
    this.#cos2 = w.map((x) => Math.cos(2 * x))
    this.#sin2 = w.map((x) => Math.sin(2 * x))
  }
  /** Multiplies `gain` by the squares of theirs. */
  power(filters: readonly Biquad[], gain: Float64Array): void {
    for (const q of filters) {
      const n0 = q.b0 * q.b0 + q.b1 * q.b1 + q.b2 * q.b2, n1 = 2 * q.b1 * (q.b0 + q.b2), n2 = 2 * q.b0 * q.b2
      const d0 = q.a0 * q.a0 + q.a1 * q.a1 + q.a2 * q.a2, d1 = 2 * q.a1 * (q.a0 + q.a2), d2 = 2 * q.a0 * q.a2
      for (let i = 0; i < gain.length; i++) gain[i]! *= Math.max(0, n0 + n1 * this.#cos[i]! + n2 * this.#cos2[i]!) / (d0 + d1 * this.#cos[i]! + d2 * this.#cos2[i]!)
    }
  }
  /** Adds theirs to `phase`, in radians. */
  phase(filters: readonly Biquad[], phase: Float64Array): void {
    for (const q of filters) for (let i = 0; i < phase.length; i++) {
      const c = this.#cos[i]!, s = this.#sin[i]!, c2 = this.#cos2[i]!, s2 = this.#sin2[i]!
      phase[i]! += Math.atan2(-q.b1 * s - q.b2 * s2, q.b0 + q.b1 * c + q.b2 * c2) - Math.atan2(-q.a1 * s - q.a2 * s2, q.a0 + q.a1 * c + q.a2 * c2)
    }
  }
}

/** The mean of the windows from `first` up to `end`, as it is, and as it would be after `filters`. */
function* spectrumOf(w: GyroWindows, first: number, end: number, filters?: Filters): Generator<number, { all: GyroSpectrum; filtered?: GyroSpectrum }> {
  const bins = binsOf(w.size), sums = () => ({ amplitude: w.axes.map(() => new Float64Array(bins)), power: w.axes.map(() => new Float64Array(bins)) })
  const all = sums(), after = filters && sums(), by = w.correction.amplitude, density = w.correction.density(w.rate / w.size), count = Math.max(1, end - first)
  const noise = w.kind === 'batch' ? BATCH_NOISE : 0, noiseA = noise / by, noiseP = noise / Math.sqrt(density)
  const response = filters && new Response(binFrequencies(w.size, w.rate), w.rate), still = new Float64Array(bins).fill(1), gain = new Float64Array(bins)
  if (filters) response!.power(filters.still, still)
  for (let n = first; n < end; n++) {
    if (filters) {
      gain.set(still)
      response!.power(filters.at(w.times[n]!), gain)
    }
    for (const [a, x] of w.axes.entries()) for (let i = 0; i < bins; i++) {
      const v = x[n * bins + i]!
      all.amplitude[a]![i]! += v
      all.power[a]![i]! += v * v
      if (!after) continue
      const g = Math.sqrt(gain[i]!)
      after.amplitude[a]![i]! += (v - noiseA) * g + noiseA
      after.power[a]![i]! += ((v - noiseP) * g + noiseP) ** 2
    }
    if ((n - first) % 32 === 31) yield (n - first) / count
  }
  const mean = (s: ReturnType<typeof sums>): GyroSpectrum => ({ amplitude: s.amplitude.map((x) => x.map((v) => (v * by) / count)), power: s.power.map((x) => x.map((v) => (v * density) / count)) })
  return { all: mean(all), ...(after && { filtered: mean(after) }) }
}

/** frequencies up to half the rate, without it: there is no phase there */
const STEPS = 1999, MOST_WINDOWS = 80
/** What the filters let through and how late, from window `first` up to `end`: the mean, the least and the most. */
function* bodeOf(w: GyroWindows, first: number, end: number, filters: Filters): Generator<number, FilterReview['bode']> {
  const freq = Float64Array.from({ length: STEPS }, (_, i) => ((i + 1) * w.rate) / 2 / (STEPS + 1)), response = new Response(freq, w.rate)
  const line = () => ({ mean: new Float64Array(STEPS), least: new Float64Array(STEPS).fill(Infinity), most: new Float64Array(STEPS).fill(-Infinity) })
  const gain = line(), phase = line(), stillGain = new Float64Array(STEPS).fill(1), stillPhase = new Float64Array(STEPS), one = new Float64Array(STEPS)
  response.power(filters.still, stillGain)
  response.phase(filters.still, stillPhase)
  const every = Math.max(1, Math.ceil((end - first) / MOST_WINDOWS)), count = Math.ceil((end - first) / every)
  const add = (to: ReturnType<typeof line>, of: (x: number) => number) => {
    for (let i = 0; i < STEPS; i++) {
      const v = of(one[i]!)
      to.mean[i]! += v / count
      to.least[i] = Math.min(to.least[i]!, v)
      to.most[i] = Math.max(to.most[i]!, v)
    }
  }
  for (let n = first; n < end; n += every) {
    const now = filters.at(w.times[n]!)
    one.set(stillGain)
    response.power(now, one)
    add(gain, Math.sqrt)
    one.set(stillPhase)
    response.phase(now, one)
    add(phase, (x) => (x * 180) / Math.PI)
    yield (n - first) / (end - first)
  }
  return { freq, gain, phase }
}

const MOST_POINTS = 1500
const thin = (t: Track, place: (v: number) => number): { x: Float64Array; y: Float64Array } => {
  const every = Math.ceil(t.times.length / MOST_POINTS), count = Math.ceil(t.times.length / every)
  return { x: Float64Array.from({ length: count }, (_, i) => t.times[i * every]!), y: Float64Array.from({ length: count }, (_, i) => place(t.values[i * every]!)) }
}
/** Where a notch was: its first harmonic over time, and the places of each from `from` to `to`. */
function notchReview(p: ReviewNotch, t: Tracking, version: number, all: readonly [number, number], from: number, to: number): NotchReview | null {
  const by = p.enable > 0 ? followed(p, t, version) : undefined
  if (!(p.enable > 0)) return null
  if (!by) return { missing: true, lines: [], harmonics: [] }
  const lines = by.tracks.map((x) => (x.times.length > 1 ? thin(x, by.place) : { x: Float64Array.from(all), y: Float64Array.of(by.place(0), by.place(0)) }))
  const harmonics = Array.from({ length: HARMONICS }, (_, i) => i + 1).filter((n) => p.harmonics & (1 << (n - 1))).map((n) => {
    const least = leastOf(p, n, version), places = lines.map((l) => {
      const [a, b] = windowRange(l.x, from, to), v = Array.from(l.y.subarray(a, b), (f) => Math.max(f * n, least))
      return { mean: v.reduce((x, y) => x + y, 0) / v.length, from: Math.min(...v), to: Math.max(...v) }
    })
    return { harmonic: n, least, mean: places.reduce((x, y) => x + y.mean, 0) / places.length, from: Math.min(...places.map((x) => x.from)), to: Math.max(...places.map((x) => x.to)) }
  })
  return { lines, harmonics }
}

/** One gyro's vibration before and after its filters as logged, and after those of `settings`, from `from` to `to` in ms. */
export function* filterReview(before: GyroWindows | undefined, after: GyroWindows | undefined, settings: FilterSettings, t: Tracking, from = -Infinity, to = Infinity): Generator<number, FilterReview> {
  const main = (before ?? after)!, filters = new Filters(main.rate, settings, t), range = (w: GyroWindows) => windowRange(w.times, from, to)
  const part = function* <T>(steps: Generator<number, T>, at: number, share: number): Generator<number, T> {
    let s = steps.next()
    for (; !s.done; s = steps.next()) yield at + s.value * share
    return s.value
  }
  const first = before && (yield* part(spectrumOf(before, ...range(before), filters), 0, 0.6)), second = after && (yield* part(spectrumOf(after, ...range(after)), 0.6, 0.1))
  const bode = yield* part(bodeOf(main, ...range(main), filters), 0.7, 0.3), share = main.kind === 'raw' ? usable(main, from, to) : undefined
  // the windows beside what is looked at are taken too, however far off
  const half = (main.size / main.rate) * 500, empty = !main.times.some((x) => x >= from - half && x <= to + half), logged = t.logged.map((l) => l.map((x) => thin(x, (v) => v)))
  return {
    rate: main.rate, size: main.size, freq: binFrequencies(main.size, main.rate), bode, ...(empty && { empty }), ...(share !== undefined && { usable: share }),
    ...(first && { before: first.all, estimate: first.filtered! }), ...(second && { after: second.all }),
    notches: settings.notches.map((p) => notchReview(p, t, settings.version, [main.from, main.to], from, to)), logged,
    // what ArduPilot's Filter Tool starts at
    mean: { ...meanIn('throttle', t.throttle), ...meanIn('rpm1', t.rpm[0]), ...meanIn('rpm2', t.rpm[1]), ...escMean(t) },
  }
  function meanIn(name: string, x: Track | undefined): Record<string, number> {
    if (!x) return {}
    const [a, b] = windowRange(x.times, from, to)
    return { [name]: x.values.subarray(a, b).reduce((n, v) => n + v, 0) / Math.max(1, b - a) }
  }
  function escMean({ escs }: Tracking): Record<string, number> {
    const there = escs.filter((x) => x !== undefined), means = there.map((x) => meanIn('m', x)['m']!)
    return there.length ? { escRpm: (means.reduce((n, v) => n + v, 0) / means.length) * 60, motors: there.length } : {}
  }
}

const MOST_COLUMNS = 2000
/** One axis over time, in dB: as it is, or after `settings`. */
export function* gyroSpectrogram(w: GyroWindows, axis: number, settings?: FilterSettings, t?: Tracking): Generator<number, SpectrogramResult> {
  const bins = binsOf(w.size), every = Math.ceil(w.times.length / MOST_COLUMNS), columns = Math.ceil(w.times.length / Math.max(1, every)), x = w.axes[axis]!, freq = binFrequencies(w.size, w.rate)
  const filters = settings && t && new Filters(w.rate, settings, t), response = filters && new Response(freq, w.rate), still = new Float64Array(bins).fill(1), gain = new Float64Array(bins)
  if (filters) response!.power(filters.still, still)
  const db = new Float32Array(columns * bins), times = new Float64Array(columns), by = w.correction.amplitude, noise = w.kind === 'batch' ? BATCH_NOISE : 0
  for (let c = 0; c < columns; c++) {
    const n = c * every
    times[c] = w.times[n]!
    if (filters) {
      gain.set(still)
      response!.power(filters.at(times[c]!), gain)
    }
    for (let i = 0; i < bins; i++) {
      const v = x[n * bins + i]! * by
      db[c * bins + i] = 20 * Math.log10((filters ? (v - noise) * Math.sqrt(gain[i]!) + noise : v) + Number.MIN_VALUE)
    }
    if (c % 32 === 31) yield c / columns
  }
  return { times, freq, db, rate: w.rate }
}

/** What the control loop makes of a spectrum: it takes samples less often, so that what is over half its rate comes out mirrored under it. `only`: that part alone. */
export function foldDown(freq: Float64Array, x: Float64Array, loopRate: number, only: boolean): { freq: Float64Array; x: Float64Array } {
  const half = loopRate / 2, bin = freq[1]! - freq[0]!, length = Math.ceil(half / (0.1 * bin)) + 1, step = half / (length - 1), total = Math.floor(freq.at(-1)! / step), around = (length - 1) * 2
  const out = new Float64Array(length)
  for (let i = only ? length : 0; i < total; i++) {
    const at = (i * step) / bin, k = Math.min(x.length - 2, Math.floor(at))
    out[Math.abs(i - around * Math.round(i / around))]! += x[k]! + (x[k + 1]! - x[k]!) * (at - k)
  }
  return { freq: Float64Array.from({ length }, (_, i) => i * step), x: out }
}

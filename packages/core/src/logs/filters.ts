/**
 * What a vehicle's gyro filters and rate controllers make of each frequency: how much of it they let through, and how far they set
 * it back. From ArduPilot's Filter Tool (github.com/ArduPilot/WebTools, FilterTool/filters.js, GPL v3).
 */
export interface Complex { re: number; im: number }
/** What a filter does to a signal at z = e^(jw). */
export type Transfer = (z: Complex) => Complex

const ONE: Complex = { re: 1, im: 0 }
const times = (a: Complex, b: Complex): Complex => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re })
const over = (a: Complex, b: Complex): Complex => {
  const d = 1 / (b.re * b.re + b.im * b.im)
  return { re: (a.re * b.re + a.im * b.im) * d, im: (a.im * b.re - a.re * b.im) * d }
}
const scaled = (a: Complex, k: number): Complex => ({ re: a.re * k, im: a.im * k })

/** (b0 + b1/z + b2/z^2) / (a0 + a1/z + a2/z^2) */
export interface Biquad { b0: number; b1: number; b2: number; a0: number; a1: number; a2: number }
export const through = (q: Biquad): Transfer => (z) => {
  // on the unit circle 1/z is z mirrored
  const r1 = z.re, i1 = -z.im, r2 = r1 * r1 - i1 * i1, i2 = 2 * r1 * i1
  return over({ re: q.b0 + q.b1 * r1 + q.b2 * r2, im: q.b1 * i1 + q.b2 * i2 }, { re: q.a0 + q.a1 * r1 + q.a2 * r2, im: q.a1 * i1 + q.a2 * i2 })
}
export const chained = (filters: readonly Transfer[]): Transfer => (z) => filters.reduce((h, f) => times(h, f(z)), ONE)

/** ArduPilot's LowPassFilter2p; undefined where it is off. */
export function lowPass(rate: number, cutoff: number): Biquad | undefined {
  if (!(cutoff > 0)) return undefined
  const ohm = Math.tan((Math.PI * cutoff) / rate), turn = 2 * Math.cos(Math.PI / 4) * ohm, c = 1 + turn + ohm * ohm
  const b0 = (ohm * ohm) / c
  return { b0, b1: 2 * b0, b2: b0, a0: 1, a1: (2 * (ohm * ohm - 1)) / c, a2: (1 - turn + ohm * ohm) / c }
}
/** How deep a notch is, as ArduPilot has it: 1 is no notch. */
export const notchDepth = (attenuation: number): number => 10 ** (-attenuation / 40)
/** ArduPilot's NotchFilter; undefined where its middle is not one it can have. */
export function notch(rate: number, center: number, bandwidth: number, depth: number): Biquad | undefined {
  if (!(center > 0.5 * bandwidth) || !(center < 0.5 * rate)) return undefined
  const octaves = Math.log2(center / (center - bandwidth / 2)) * 2
  const q = Math.sqrt(2 ** octaves) / (2 ** octaves - 1)
  if (!(q > 0)) return undefined
  const omega = (2 * Math.PI * center) / rate, alpha = Math.sin(omega) / (2 * q), a = alpha * depth * depth, turn = -2 * Math.cos(omega)
  return { b0: 1 + a, b1: turn, b2: 1 - a, a0: 1 + alpha, a1: turn, a2: 1 - alpha }
}

/** INS_HNTCH_MODE and the bits of INS_HNTCH_OPTS. */
export const NOTCH_MODE = { fixed: 0, throttle: 1, rpm1: 2, esc: 3, fft: 4, rpm2: 5 } as const
export const NOTCH_OPTION = { double: 1, multiSource: 2, loopRate: 4, allImus: 8, triple: 16, lowestFreq: 32, quintuple: 64 } as const
export interface NotchParams { enable: number; mode: number; freq: number; bandwidth: number; attenuation: number; ref: number; minRatio: number; harmonics: number; options: number }
/** What a notch that follows something is worked out at. */
export interface Tracked { throttle: number; rpm1: number; rpm2: number; escRpm: number; motors: number }

/** Where the first harmonic sits. */
export function notchFrequency(p: NotchParams, now: Tracked): number {
  // with no reference it stays where it is set, whatever the mode
  if (p.ref === 0) return p.freq
  const turning = (rpm: number) => Math.max(rpm / 60, p.freq) * p.ref
  switch (p.mode) {
    case NOTCH_MODE.throttle: return p.freq * Math.max(p.minRatio, Math.sqrt(Math.max(0, now.throttle) / p.ref))
    case NOTCH_MODE.rpm1: return turning(now.rpm1)
    case NOTCH_MODE.rpm2: return turning(now.rpm2)
    case NOTCH_MODE.esc: return turning(now.escRpm)
    default: return p.freq
  }
}
/** Every notch of one of the vehicle's harmonic notches. None where it is off. */
export function harmonicNotch(rate: number, p: NotchParams, now: Tracked): Biquad[] {
  if (!(p.enable > 0)) return []
  const out: Biquad[] = []
  const first = notchFrequency(p, now), depth = notchDepth(p.attenuation)
  const parts = p.options & NOTCH_OPTION.double ? 2 : p.options & NOTCH_OPTION.triple ? 3 : p.options & NOTCH_OPTION.quintuple ? 5 : 1
  const copies = p.mode === NOTCH_MODE.esc && p.options & NOTCH_OPTION.multiSource ? Math.max(0, Math.floor(now.motors)) : 1
  const most = rate * 0.48
  for (let n = 1; n <= 16; n++) {
    if (!(p.harmonics & (1 << (n - 1)))) continue
    const bandwidth = p.bandwidth * n, spread = bandwidth / (32 * first * n)
    const center = Math.min(Math.max(first * n, bandwidth * 0.52), most)
    const places = [...(parts === 2 ? [] : [1]), ...(parts > 1 ? [1 - spread, 1 + spread] : []), ...(parts === 5 ? [1 - 2 * spread, 1 + 2 * spread] : [])]
    for (let copy = 0; copy < copies; copy++) for (const place of places) {
      if (!(center * place < most)) continue
      const q = notch(rate, center * place, bandwidth / parts, depth)
      if (q) out.push(q)
    }
  }
  return out
}

/** ArduPilot's one-pole low pass: what is off lets all through. */
const onePole = (rate: number, cutoff: number): Transfer => {
  if (!(cutoff > 0)) return () => ONE
  const dt = 1 / rate, a = dt / (dt + 1 / (2 * Math.PI * cutoff))
  return (z) => over({ re: a, im: 0 }, { re: 1 + (a - 1) * z.re, im: (1 - a) * z.im })
}
export interface PidParams { p: number; i: number; d: number; errorFilter: number; dFilter: number }
/** A rate controller, and its parts. */
export function pidTransfer(rate: number, g: PidParams): { all: Transfer; p: Transfer; i: Transfer; d: Transfer } {
  const error = onePole(rate, g.errorFilter), slope = onePole(rate, g.dFilter)
  const p: Transfer = (z) => scaled(error(z), g.p)
  const i: Transfer = (z) => scaled(times(over(z, { re: z.re - 1, im: z.im }), error(z)), g.i / rate)
  const d: Transfer = (z) => scaled(times({ re: 1 - z.re, im: z.im }, times(error(z), slope(z))), g.d * rate)
  return {
    p, i, d, all: (z) => {
      const [a, b, c] = [p(z), i(z), d(z)]
      return { re: a.re + b.re + c.re, im: a.im + b.im + c.im }
    },
  }
}

/** Filters that run at one rate. The gyro's run faster than the rate controllers. */
export interface Stage { rate: number; transfer: Transfer }
/** `phase` in degrees, from -180 to 180 */
export interface Response { gain: number[]; phase: number[] }
export function respond(freq: readonly number[], stages: readonly Stage[]): Response {
  const gain: number[] = [], phase: number[] = []
  for (const f of freq) {
    let h = ONE
    for (const { rate, transfer } of stages) {
      const w = (2 * Math.PI * f) / rate
      h = times(h, transfer({ re: Math.cos(w), im: Math.sin(w) }))
    }
    gain.push(Math.hypot(h.re, h.im))
    phase.push((Math.atan2(h.im, h.re) * 180) / Math.PI)
  }
  return { gain, phase }
}
/** Phase without its jumps from one end to the other. A notch turns it forward fast, so a step up is taken for one later than a step down. */
export function unwrapPhase(phase: readonly number[]): number[] {
  const out: number[] = []
  for (const [i, now] of phase.entries()) {
    let step = now - (phase[i - 1] ?? 0)
    if (i > 0 && step > 315) step -= 360
    else if (i > 0 && step < -45) step += 360
    out.push((out[i - 1] ?? 0) + step)
  }
  return out
}
/** From `step` to `to`, both with it. */
export const frequencySteps = (step: number, to: number): number[] => Array.from({ length: Math.max(0, Math.floor((to - step) / step + 1e-9) + 1) }, (_, i) => step * (i + 1))
export const decibels = (gain: number): number => 20 * Math.log10(gain)

/**
 * Spectra of a log's samples as ArduPilot's web tools work them out (github.com/ArduPilot/WebTools, Libraries/fft.js, GPL v3): windows that
 * overlap by half under a Hann window, and the means of them.
 */
import { Transform } from './fft.ts'

/** How many of the frequencies of `size` samples are of their own: 0 to half the rate, both with it. */
export const binsOf = (size: number): number => size / 2 + 1
export const binFrequencies = (size: number, rate: number): Float64Array => Float64Array.from({ length: binsOf(size) }, (_, i) => (i * rate) / size)

/** Hann's window, and what a mean of amplitudes or of their squares under it is put right with. */
export class Hann {
  readonly weights: Float64Array
  /** for amplitudes */
  readonly amplitude: number
  /** for squares of them, as power for each Hz of a bin */
  readonly #square: number
  constructor(size: number) {
    this.weights = Float64Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (size - 1)))
    this.amplitude = size / this.weights.reduce((n, w) => n + w, 0)
    this.#square = size / this.weights.reduce((n, w) => n + w * w, 0)
  }
  /** `resolution`: Hz between two bins */
  density(resolution: number): number {
    return (this.#square * 0.5) / resolution
  }
}
/** One side of the spectrum of windows of a signal: `re` and `im` are of the last window asked for. */
export class WindowFft {
  readonly size: number
  readonly hann: Hann
  readonly re: Float64Array
  readonly im: Float64Array
  /** the largest sample of it under the window, without its sign */
  largest = 0
  readonly #transform: Transform
  constructor(size: number) {
    this.size = size
    this.hann = new Hann(size)
    this.#transform = new Transform(size)
    this.re = new Float64Array(size)
    this.im = new Float64Array(size)
  }
  /** Scaled so that a sine's amplitude comes out, but for what the window takes: what is on the other side is counted here. */
  run(x: ArrayLike<number>, at: number): void {
    const { size, re, im, hann: { weights } } = this, { order } = this.#transform
    this.largest = 0
    for (let i = 0; i < size; i++) {
      const v = x[at + i]! * weights[i]!
      this.largest = Math.max(this.largest, Math.abs(v))
      re[order[i]!] = v
    }
    im.fill(0)
    this.#transform.run(re, im)
    for (let i = 0; i <= size / 2; i++) {
      const k = (i === 0 || i === size / 2 ? 1 : 2) / size
      re[i]! *= k
      im[i]! *= k
    }
  }
}
/** How many windows of `size` there are in `length` samples, each `step` after the one before. */
export const windowsIn = (length: number, size: number, step: number): number => (length < size ? 0 : Math.floor((length - size) / step) + 1)
/** Which of the windows are looked at: those from `from` to `to`, and the one before and after. `times` go up. */
export function windowRange(times: ArrayLike<number>, from: number, to: number): [first: number, end: number] {
  let first = 0, end = 0
  for (let i = 0; i < times.length; i++) {
    if (times[i]! < from) first = i
    if (i < times.length - 1 && times[i]! <= to) end = i + 1
  }
  return [first, Math.min(times.length, end + 1)]
}

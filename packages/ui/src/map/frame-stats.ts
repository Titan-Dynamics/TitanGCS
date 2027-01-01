/** The latest frame times, for Stats for nerds: from one frame to the next, and what the processor took for each. In milliseconds. */
export class FrameStats {
  readonly #intervals: Float64Array
  readonly #cpu: Float64Array
  #next = 0
  /** how many there are, up to its size */
  count = 0
  constructor(size: number) {
    this.#intervals = new Float64Array(size)
    this.#cpu = new Float64Array(size)
  }
  add(interval: number, cpu: number): void {
    this.#intervals[this.#next] = interval
    this.#cpu[this.#next] = cpu
    this.#next = (this.#next + 1) % this.#intervals.length
    this.count = Math.min(this.count + 1, this.#intervals.length)
  }
  #at(i: number): number {
    const size = this.#intervals.length
    return (this.#next - this.count + i + size) % size
  }
  /** of the i-th there is, the oldest first */
  interval(i: number): number { return this.#intervals[this.#at(i)]! }
  cpu(i: number): number { return this.#cpu[this.#at(i)]! }
  #mean(last: number): number {
    const n = Math.min(last, this.count)
    let sum = 0
    for (let i = this.count - n; i < this.count; i++) sum += this.interval(i)
    return n ? sum / n : 0
  }
  /** frames a second over the latest, over all of them, and as the slowest of them would make */
  current(last = 30): number { return rate(this.#mean(last)) }
  average(): number { return rate(this.#mean(this.count)) }
  low(): number {
    let worst = 0
    for (let i = 0; i < this.count; i++) worst = Math.max(worst, this.interval(i))
    return rate(worst)
  }
}
const rate = (ms: number): number => (ms > 0 ? 1000 / ms : 0)

/**
 * Which waypoints of its mission a vehicle has been to, by what it says itself: each as it is reached (MISSION_ITEM_REACHED), and
 * the one it was on its way to as it goes on to the next, as that one message can be lost. They stay once the mission is over, and
 * as it goes round again. One that is chosen starts it over: only what is flown from then on counts, and not the ones before it.
 */
export class Visited {
  readonly #been = new Set<number>()
  readonly #changed: () => void
  /** the one it is on its way to; 0 before it has said */
  #at = 0
  #chosen: number | undefined

  constructor(changed: () => void) { this.#changed = changed }

  /** By their numbers, the first waypoint's 1. */
  get list(): number[] { return [...this.#been].sort((a, b) => a - b) }
  /** The vehicle was at one. */
  reached(seq: number): void {
    if (seq <= 0 || this.#been.has(seq)) return
    this.#been.add(seq)
    this.#changed()
  }
  /** The one it is on its way to, which it says all the time. */
  current(seq: number): void {
    if (seq === this.#chosen) {
      this.#chosen = undefined
      this.#at = seq
      return this.clear()
    }
    const was = this.#at
    if (seq === 0 || seq === was) return
    this.#at = seq
    if (was && seq === was + 1) this.reached(was)
  }
  /** One was asked for: it starts again once the vehicle says it is on its way there. `undefined`: it did not take it. */
  choose(seq: number | undefined): void { this.#chosen = seq }
  /** Another mission, or another flight. */
  clear(): void {
    if (!this.#been.size) return
    this.#been.clear()
    this.#changed()
  }
}

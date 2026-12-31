import { cancelFrame, nextFrame } from '../map/pace.ts'

/**
 * What draws a picture once a frame at most, when it is asked to: the HUD's canvas. It rests while nobody can see it, asking
 * for no frame, and draws at once when it is in sight again, so that it is current before the next paint.
 */
export class Frames {
  #frame = 0
  #resting = false
  readonly #draw: () => void
  readonly #ask: (draw: () => void) => number
  readonly #cancel: (frame: number) => void

  constructor(draw: () => void, ask: (draw: () => void) => number = nextFrame, cancel = cancelFrame) {
    this.#draw = draw
    this.#ask = ask
    this.#cancel = cancel
  }
  get resting(): boolean {
    return this.#resting
  }
  /** Draws with the next frame, once however often it is asked; nothing while it rests. */
  request(): void {
    if (this.#resting || this.#frame) return
    this.#frame = this.#ask(() => {
      this.#frame = 0
      this.#draw()
    })
  }
  /** Draws now, as for a new size, where waiting a frame would show the old picture stretched; nothing while it rests. */
  now(): void {
    this.#stop()
    if (!this.#resting) this.#draw()
  }
  /** Out of sight it asks for no frame; back in sight it draws at once. */
  rest(resting: boolean): void {
    if (resting === this.#resting) return
    this.#resting = resting
    if (resting) this.#stop()
    else this.now()
  }
  /** For good: it was taken away. */
  stop(): void {
    this.#stop()
    this.#resting = true
  }
  #stop(): void {
    if (this.#frame) this.#cancel(this.#frame)
    this.#frame = 0
  }
}

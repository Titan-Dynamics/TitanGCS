import { Component, type ReactNode } from 'react'

export interface FailsafeProps {
  children: ReactNode
  /** what is there instead; nothing without it */
  instead?(error: Error, again: () => void): ReactNode
  /** told of an error; not of each that follows as it is tried again */
  onFail?(error: Error): void
  /** It tries again by itself: one bad number of a vehicle's is gone with the next. */
  retries?: boolean
}
/** ms until it tries again: each time twice as long, up to a minute, so that what fails for good costs nothing */
const FIRST = 2000, LONGEST = 60_000

/** Where an error in what is in it ends. With none of these over it, React takes away all there is, and the window is empty. */
export class Failsafe extends Component<FailsafeProps, { error: Error | undefined }> {
  override state = { error: undefined as Error | undefined }
  #wait = FIRST
  #failed = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) }
  }
  override componentDidCatch(e: unknown) {
    const now = Date.now()
    if (now - this.#failed > 2 * LONGEST) this.#wait = FIRST
    this.#failed = now
    if (this.#wait === FIRST) this.props.onFail?.(e instanceof Error ? e : new Error(String(e)))
    if (!this.props.retries) return
    clearTimeout(this.#timer)
    this.#timer = setTimeout(this.#again, this.#wait)
    this.#wait = Math.min(LONGEST, 2 * this.#wait)
  }
  override componentWillUnmount() { clearTimeout(this.#timer) }
  #again = () => { this.setState({ error: undefined }) }
  override render() {
    const { error } = this.state
    return error ? this.props.instead?.(error, this.#again) : this.props.children
  }
}

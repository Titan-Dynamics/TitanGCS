/**
 * What the renderer keeps of a host's state: asked for once and then followed by its event, or asked for again every so often.
 * The host is the link host, the services or main, through their clients in clients.ts.
 */
import { useEffect, useState, type DependencyList } from 'react'

export interface Follow<T> {
  /** the state as it is now */
  ask(): Promise<T>
  /** follows its event; gives back what stops it */
  listen(take: (value: T) => void): () => void
  take(value: T): void
  /** asks again each time the host's process is attached, which a restarted one is again: now if it already is */
  channel?: { onAttach(cb: (restarted: boolean) => void): () => void }
  /** an ask that failed; nothing is done about it unless said */
  failed?(error: unknown): void
}
/**
 * Listens to the host's event first, then asks for its state, so that no change between the two is missed. What arrives after
 * the returned stop is dropped.
 */
export function followHost<T>({ ask, listen, take, channel, failed }: Follow<T>): () => void {
  let on = true
  const keep = (value: T) => { if (on) take(value) }
  const off = listen(keep)
  const look = () => {
    void attempt(ask).then(keep, (e: unknown) => { if (on) failed?.(e) })
  }
  const detach = channel ? channel.onAttach(look) : (look(), undefined)
  return () => {
    on = false
    off()
    detach?.()
  }
}

/**
 * Asks now, then again `every` ms after each answer, so that asks never overlap where the host is slow; `every` 0 asks once. A
 * failed ask gives nothing: an ask that wants another value then catches its own error. What arrives after the returned stop is
 * dropped.
 */
export function poll<T>(ask: () => Promise<T>, every: number, take: (value: T) => void): () => void {
  let on = true
  let timer: ReturnType<typeof setTimeout> | undefined
  const look = () => {
    void attempt(ask).then((value) => { if (on) take(value) }, () => undefined).finally(() => {
      if (on && every > 0) timer = setTimeout(look, every)
    })
  }
  look()
  return () => {
    on = false
    clearTimeout(timer)
  }
}

/**
 * A host's state in a component: `initial` until the first answer, then the answer and each event after it. A change of `deps`
 * starts again from `initial` on that same render, so nothing of the one before is shown.
 */
export function useHostState<T>(ask: () => Promise<T>, listen: (take: (value: T) => void) => () => void, initial: T, deps: DependencyList = []): T {
  const [got, setGot] = useState<{ of: DependencyList; value: T }>()
  useEffect(() => followHost({ ask, listen, take: (value) => setGot({ of: deps, value }) }), deps)
  return got && sameDeps(got.of, deps) ? got.value : initial
}
/**
 * Asks the host while the component is there, as `poll` does: `initial` until the first answer, and again on a change of `deps`.
 * `same`: an answer that is the same as the one shown keeps the one shown, so that nothing under it draws again.
 */
export function usePoll<T>(ask: () => Promise<T>, every: number, initial: T, deps: DependencyList = [], same?: (shown: T, answer: T) => boolean): T {
  const [got, setGot] = useState<{ of: DependencyList; value: T }>()
  useEffect(() => poll(ask, every, (value) => setGot((old) => (old && same && sameDeps(old.of, deps) && same(old.value, value) ? old : { of: deps, value }))), [...deps, every])
  return got && sameDeps(got.of, deps) ? got.value : initial
}

/** The ask's promise, also where it throws before it has one. */
function attempt<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return ask()
  } catch (e) {
    return Promise.reject(e as Error)
  }
}
const sameDeps = (a: DependencyList, b: DependencyList): boolean => a.length === b.length && a.every((x, i) => Object.is(x, b[i]))

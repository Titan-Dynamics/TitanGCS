/** The shared hooks' timing: useStay and useLinger (theme/motion.ts), useHostState and usePoll (stores/follow.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * A stand-in for React's hooks, enough to run one hook in node, where there is no page to render into: state that renders again
 * at once when it is set, as `act` does, and effects that run after each render and are cleaned up when their deps change.
 */
const hooks = vi.hoisted(() => {
  interface Slot { value?: unknown; set?: (v: unknown) => void; deps?: readonly unknown[] | undefined; cleanup?: (() => void) | undefined; run?: (() => unknown) | undefined }
  const changed = (a: readonly unknown[] | undefined, b: readonly unknown[] | undefined) => !a || !b || a.length !== b.length || a.some((x, i) => !Object.is(x, b[i]))
  let at: Host<never, unknown> | undefined
  class Host<P, R> {
    slots: Slot[] = []
    i = 0
    result!: R
    again = false
    rendering = false
    live = true
    renders = 0
    /** how often a state was set, to the value it had too */
    sets = 0
    constructor(public hook: (p: P) => R, public props: P) { this.render() }
    render(): void {
      let n = 0
      do {
        this.again = false
        this.i = 0
        at = this as unknown as Host<never, unknown>
        this.rendering = true
        try { this.result = this.hook(this.props) } finally { this.rendering = false; at = undefined }
        this.renders++
        if (++n > 25) throw new Error('It renders again and again')
      } while (this.again)
      for (const s of this.slots) {
        if (!s.run || !this.live) continue
        const run = s.run
        s.run = undefined
        s.cleanup?.()
        const c = run()
        s.cleanup = typeof c === 'function' ? (c as () => void) : undefined
      }
    }
    rerender(props: P): void {
      this.props = props
      this.render()
    }
    unmount(): void {
      this.live = false
      for (const s of this.slots) s.cleanup?.()
    }
    slot(): Slot {
      const s = this.slots[this.i] ?? (this.slots[this.i] = {})
      this.i++
      return s
    }
  }
  const host = () => {
    if (!at) throw new Error('A hook outside a render')
    return at
  }
  const effect = (run: () => unknown, deps?: readonly unknown[]) => {
    const s = host().slot()
    if (s.deps === undefined || deps === undefined || changed(s.deps, deps)) {
      s.deps = deps
      s.run = run
    }
  }
  return {
    mount: <P, R>(hook: (p: P) => R, props: P): Host<P, R> => new Host(hook, props),
    useState(first: unknown) {
      const h = host(), s = h.slot()
      if (!s.set) {
        s.value = typeof first === 'function' ? (first as () => unknown)() : first
        s.set = (v: unknown) => {
          h.sets++
          const next = typeof v === 'function' ? (v as (old: unknown) => unknown)(s.value) : v
          if (Object.is(next, s.value) || !h.live) return
          s.value = next
          if (h.rendering) h.again = true
          else h.render()
        }
      }
      return [s.value, s.set]
    },
    useEffect: effect,
    useLayoutEffect: effect,
    useRef(first: unknown) {
      const s = host().slot()
      if (!('value' in s)) s.value = { current: first }
      return s.value
    },
    useCallback(fn: unknown, deps: readonly unknown[]) {
      const s = host().slot()
      if (s.deps === undefined || changed(s.deps, deps)) {
        s.deps = deps
        s.value = fn
      }
      return s.value
    },
  }
})
vi.mock('react', async (real) => ({
  ...(await real<object>()),
  useState: hooks.useState, useEffect: hooks.useEffect, useLayoutEffect: hooks.useLayoutEffect, useRef: hooks.useRef, useCallback: hooks.useCallback,
}))
const { useLinger, useStay } = await import('../src/theme/motion.ts')
const { useHostState, usePoll } = await import('../src/stores/follow.ts')
const { useSteady } = await import('../src/stores/steady.ts')

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => { vi.useRealTimers() })

describe('useSteady', () => {
  it('gives React a change alone: it keeps what it is given, the same value too, until the component is drawn again', () => {
    const h = hooks.mount(() => useSteady(() => 1), undefined), [, set] = h.result
    for (let i = 0; i < 1000; i++) set(1)
    expect([h.result[0], h.sets]).toEqual([1, 0])
    set(2)
    for (let i = 0; i < 1000; i++) set(2)
    expect([h.result[0], h.sets]).toEqual([2, 1])
    set(1)
    expect([h.result[0], h.sets]).toEqual([1, 2])
    expect(h.result[1]).toBe(set)
  })
  it('has what the same is said by `same`, against what was last shown and not what was last given', () => {
    const h = hooks.mount(() => useSteady(() => ({ at: 0 }), (was, now) => Math.abs(now.at - was.at) < 10), undefined), [, set] = h.result
    for (let at = 1; at < 10; at++) set({ at })
    expect(h.result[0]).toEqual({ at: 0 })
    set({ at: 10 })
    expect(h.result[0]).toEqual({ at: 10 })
  })
})

describe('useStay', () => {
  it('is there as soon as it opens, and after it closes until it is gone', () => {
    const h = hooks.mount((open: boolean) => useStay(open), false)
    expect(h.result[0]).toBe(false)
    h.rerender(true)
    expect(h.result[0]).toBe(true)
    h.rerender(false)
    expect(h.result[0]).toBe(true)
    const gone = h.result[1]
    gone()
    expect(h.result[0]).toBe(false)
    // the same function each time, for the effects that are given it
    h.rerender(true)
    expect(h.result[1]).toBe(gone)
  })
})

describe('useLinger', () => {
  it('stays for its time after it goes off', () => {
    const h = hooks.mount(({ on, ms }: { on: boolean; ms: number }) => useLinger(on, ms), { on: true, ms: 1000 })
    expect(h.result).toBe(true)
    h.rerender({ on: false, ms: 1000 })
    expect(h.result).toBe(true)
    vi.advanceTimersByTime(999)
    expect(h.result).toBe(true)
    vi.advanceTimersByTime(1)
    expect(h.result).toBe(false)
  })
  it('starts its time again when it comes back on before it is gone', () => {
    const h = hooks.mount(({ on }: { on: boolean }) => useLinger(on, 1000), { on: true })
    h.rerender({ on: false })
    vi.advanceTimersByTime(600)
    h.rerender({ on: true })
    vi.advanceTimersByTime(600)
    h.rerender({ on: false })
    vi.advanceTimersByTime(999)
    expect(h.result).toBe(true)
    vi.advanceTimersByTime(1)
    expect(h.result).toBe(false)
  })
  it('with no time to stay is gone on the render it goes off', () => {
    const h = hooks.mount(({ on }: { on: boolean }) => useLinger(on, 0), { on: true })
    h.rerender({ on: false })
    expect(h.result).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
  it('is not there while it was never on', () => {
    const h = hooks.mount(() => useLinger(false, 1000), undefined)
    expect(h.result).toBe(false)
  })
  it('leaves no timer once it is unmounted', () => {
    const h = hooks.mount(({ on }: { on: boolean }) => useLinger(on, 1000), { on: true })
    h.rerender({ on: false })
    h.unmount()
    expect(vi.getTimerCount()).toBe(0)
  })
})

/** A host to ask and to hear from: each ask waits until it is answered. */
function fakeHost<T>() {
  const asks: { answer(v: T): void; fail(e: Error): void; of: unknown }[] = []
  const heard = new Set<(v: T) => void>()
  return {
    asks, heard,
    ask: (of?: unknown) => new Promise<T>((answer, fail) => { asks.push({ answer, fail, of }) }),
    listen: (take: (v: T) => void) => {
      heard.add(take)
      return () => { heard.delete(take) }
    },
    send: (v: T) => { for (const take of heard) take(v) },
  }
}

describe('useHostState', () => {
  it('is the first value until the host answers, then follows its event', async () => {
    const host = fakeHost<string>()
    const h = hooks.mount(() => useHostState(() => host.ask(), host.listen, 'none'), undefined)
    expect([h.result, host.asks.length, host.heard.size]).toEqual(['none', 1, 1])
    host.asks[0]!.answer('ready')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toBe('ready')
    host.send('running')
    expect(h.result).toBe('running')
    h.unmount()
    expect(host.heard.size).toBe(0)
  })
  it('starts again from the first value when its deps change, on that same render, and drops the answer about the one before', async () => {
    const host = fakeHost<string>()
    const h = hooks.mount(({ key }: { key: string }) => useHostState(() => host.ask(key), host.listen, 'none', [key]), { key: 'a' })
    host.asks[0]!.answer('a ready')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toBe('a ready')
    const asked = h.renders
    h.rerender({ key: 'b' })
    expect(h.renders).toBe(asked + 1)
    expect(h.result).toBe('none')
    expect([host.asks.length, host.asks[1]!.of, host.heard.size]).toEqual([2, 'b', 1])
    host.asks[1]!.answer('b ready')
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toBe('b ready')
  })
  it('keeps what it has when an ask fails', async () => {
    const host = fakeHost<string>()
    const h = hooks.mount(() => useHostState(() => host.ask(), host.listen, 'none'), undefined)
    host.send('heard')
    host.asks[0]!.fail(new Error('No host'))
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toBe('heard')
  })
})

describe('usePoll', () => {
  it('asks at once, then again its time after each answer, never two at a time', async () => {
    const host = fakeHost<number>()
    const h = hooks.mount(() => usePoll(() => host.ask(), 1000, -1), undefined)
    expect([h.result, host.asks.length]).toEqual([-1, 1])
    // a slow host: nothing more is asked while it thinks
    await vi.advanceTimersByTimeAsync(5000)
    expect(host.asks.length).toBe(1)
    host.asks[0]!.answer(1)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toBe(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(host.asks.length).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(host.asks.length).toBe(2)
    // a failure keeps the value and goes on asking
    host.asks[1]!.fail(new Error('Busy'))
    await vi.advanceTimersByTimeAsync(1000)
    expect([h.result, host.asks.length]).toEqual([1, 3])
    h.unmount()
    host.asks[2]!.answer(3)
    await vi.advanceTimersByTimeAsync(5000)
    expect([h.result, host.asks.length, vi.getTimerCount()]).toEqual([1, 3, 0])
  })
  it('asks once where its time is 0', async () => {
    const host = fakeHost<number>()
    const h = hooks.mount(() => usePoll(() => host.ask(), 0, -1), undefined)
    host.asks[0]!.answer(7)
    await vi.advanceTimersByTimeAsync(10_000)
    expect([h.result, host.asks.length]).toEqual([7, 1])
  })
  it('keeps what it shows where `same` says an answer is the same', async () => {
    const host = fakeHost<{ n: number }>()
    const h = hooks.mount(() => usePoll(() => host.ask(), 100, { n: 0 }, [], (a, b) => a.n === b.n), undefined)
    host.asks[0]!.answer({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    const shown = h.result
    await vi.advanceTimersByTimeAsync(100)
    host.asks[1]!.answer({ n: 1 })
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toBe(shown)
    await vi.advanceTimersByTimeAsync(100)
    host.asks[2]!.answer({ n: 2 })
    await vi.advanceTimersByTimeAsync(0)
    expect(h.result).toEqual({ n: 2 })
  })
  it('starts again from the first value when its deps change', async () => {
    const host = fakeHost<string>()
    const h = hooks.mount(({ key }: { key: string }) => usePoll(() => host.ask(key), 1000, '', [key]), { key: 'a' })
    host.asks[0]!.answer('a')
    await vi.advanceTimersByTimeAsync(0)
    h.rerender({ key: 'b' })
    expect([h.result, host.asks.at(-1)!.of]).toEqual(['', 'b'])
    // the first one's timer is gone with it: one ask goes on, about b
    await vi.advanceTimersByTimeAsync(5000)
    expect(host.asks.filter((a) => a.of === 'a').length).toBe(1)
  })
})

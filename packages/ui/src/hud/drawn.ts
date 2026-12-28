import { useMemo, useState, useSyncExternalStore } from 'react'
import type { HudData } from './data.ts'

/** Tells of each change that may be seen, and returns what stops it. */
export type Listen = (changed: () => void) => () => void
const quiet: Listen = () => () => undefined

/**
 * The reading last drawn. A new one takes its place only where it would be drawn otherwise: for one that would look the same,
 * the last is given again, so that nothing renders or draws for it. `key` says what is drawn of a reading, at the precision it
 * is drawn at; both are keyed by the same `key`, so that what it depends on besides the reading (the units, the size) counts.
 */
export class LastDrawn<T> {
  #value: T | undefined
  #has = false
  #key = ''
  #by: ((value: T) => string) | undefined

  take(value: T, key: (value: T) => string): T {
    if (!this.#has || !Object.is(value, this.#value)) {
      if (this.#has && key !== this.#by) this.#key = key(this.#value as T)
      this.#by = key
      const next = key(value)
      if (this.#has && next === this.#key) return this.#value as T
      this.#has = true
      this.#value = value
      this.#key = next
    }
    return value
  }
}

/**
 * A reading from outside React, as `read` takes it now, that renders again only when what is drawn of it changes (`key`). While
 * `shown`, `listen` says when to look again; out of sight nothing listens and nothing renders, and the render that brings it
 * back reads it then, so that it is current at once. `listen` is kept: give the same one until what it listens to changes.
 */
export function useDrawn<T>(read: () => T, key: (value: T) => string, listen: Listen, shown: boolean): T {
  const [last] = useState(() => new LastDrawn<T>())
  const subscribe = useMemo(() => (shown ? listen : quiet), [shown, listen])
  const get = (): T => last.take(read(), key)
  return useSyncExternalStore(subscribe, get, get)
}

/** Asks again every `ms`. */
export const every = (ms: number): Listen => (changed) => {
  const timer = setInterval(changed, ms)
  return () => { clearInterval(timer) }
}

/**
 * The HUD's angles are compared to a hundredth of a degree: the largest HUD has some 38 pixels to a degree (Titan's 1.75 a
 * hundredth of its height, 2160 high), so that is under half a pixel, and the horizon, the ladder and the tapes still move
 * smoothly. All else to a thousandth of its unit, well under what any readout writes or any tape moves a pixel for.
 */
const ANGLES: ReadonlySet<string> = new Set<keyof HudData>(['roll', 'pitch', 'heading', 'groundcourse', 'targetHeading', 'azToMav', 'targetBearing', 'windDir', 'aoa', 'ssa', 'critAoa', 'slip', 'turnRate'])
const rounded = (name: string, v: number): number | string => {
  if (!Number.isFinite(v)) return String(v)
  const by = ANGLES.has(name) ? 100 : 1000
  return Math.round(v * by) / by
}
/** What the HUD draws of its data, at the precision that moves a pixel or changes a figure. */
export const hudKey = (d: HudData): string => JSON.stringify(d, (name, v: unknown) => (typeof v === 'number' ? rounded(name, v) : v))

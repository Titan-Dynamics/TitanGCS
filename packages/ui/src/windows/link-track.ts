// The Link Stats' counters, one for each link, for its window and FLY's tab alike: both show the same counts. TP's count from
// when its window is opened (ConnectionStats.cs), as these do; "Persist data", by the maintainer, has them go on while
// nothing shows them, from when the link was opened or the tick was put, so that a view opened later does not start from 0.
import type { LinkInfo } from '@tgcs/core/api/link.ts'
import { link as rpc } from '../stores/index.ts'
import { onSettings, readSetting } from '../stores/settings.ts'
import { LinkCounter } from './link-stats.ts'

export const PERSIST = 'LinkStats_Persist'
/** TP ConnectionStats.cs: five times a second; the links' own news comes once a second */
const EVERY_MS = 200

const counters = new Map<string, LinkCounter>()
const views = new Set<() => void>()
let timer: ReturnType<typeof setInterval> | undefined
/** this window is the app's, which counts with none of its views open */
let whole = false

/** What the links have counted by now, into each one's counter; one that is closed is forgotten. */
export function take(all: readonly LinkInfo[], now = performance.now()): void {
  const open = new Set(all.map((l) => l.id))
  for (const id of [...counters.keys()]) if (!open.has(id)) counters.delete(id)
  for (const l of all) {
    let counter = counters.get(l.id)
    if (!counter) counters.set(l.id, (counter = new LinkCounter()))
    counter.add(now, l)
  }
  for (const view of views) view()
}
const ask = (): void => { rpc.call('link.list', {}).then((all) => { if (timer !== undefined) take(all) }, () => undefined) }
/** It counts while a view is open, and with "Persist data" all the time; with neither it forgets, and the next view starts from 0. */
function settle(): void {
  const on = views.size > 0 || (whole && readSetting(PERSIST, false))
  if (on && timer === undefined) {
    timer = setInterval(ask, EVERY_MS)
    ask()
  } else if (!on && timer !== undefined) {
    clearInterval(timer)
    timer = undefined
    counters.clear()
  }
}
/** A link's counter, which is empty until it was first counted. */
export const counterOf = (id: string): LinkCounter => counters.get(id) ?? new LinkCounter()
/** Told each time the counters have more, while it is watched. */
export function watchLinks(view: () => void): () => void {
  views.add(view)
  settle()
  return () => {
    views.delete(view)
    settle()
  }
}
/** In the app's own window: "Persist data" is followed from the start. */
export function followLinkStats(): void {
  whole = true
  onSettings(settle)
  settle()
}

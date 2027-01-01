/**
 * The frames of what is drawn over and over: the maps with what moves on them, the HUD and the radar. The screen's own; with
 * Limited (quality.ts) at most thirty a second, and the same ones for all. For anything that is drawn the computer puts the
 * whole window together again, and for two things that take turns it does so twice.
 */
import { FEW_FPS, isLimited } from './quality.ts'

type Each = (now: number) => void
/** the least from one to the next, in ms: a little under a thirtieth of a second, as each waits for the screen's next one too */
const APART = 1000 / FEW_FPS - 4
const waiting = new Map<number, Each>(), closing = new Set<Each>()
let count = 0, last = -Infinity, asked = false

/** What goes wrong in one is its own, and the others go on, as with the browser's. */
function safely(each: Each, now: number): void {
  try { each(now) } catch (e) { queueMicrotask(() => { throw e }) }
}
function run(now: number): void {
  last = performance.now()
  // what is asked for meanwhile is for the next one, and what is called off meanwhile is not done
  for (const id of [...waiting.keys()]) {
    const each = waiting.get(id)
    waiting.delete(id)
    if (each) safely(each, now)
  }
  const maps = [...closing]
  closing.clear()
  for (const each of maps) safely(each, now)
  asked = false
  if (waiting.size || closing.size) ask()
}
function ask(): void {
  if (asked) return
  asked = true
  const wait = last + APART - performance.now()
  if (wait > 0) setTimeout(() => requestAnimationFrame(run), wait)
  else requestAnimationFrame(run)
}

/** As the browser's requestAnimationFrame and cancelAnimationFrame. */
export function nextFrame(each: Each): number {
  if (!isLimited()) return requestAnimationFrame(each)
  waiting.set(--count, each)
  ask()
  return count
}
export function cancelFrame(id: number): void {
  // those of this file are less than 0
  if (id < 0) waiting.delete(id)
  else cancelAnimationFrame(id)
}
/** At the end of the frame that is on, or else of the next: a map's picture, once all that the others move on it has moved. For Limited. */
export function endOfFrame(each: Each): void {
  closing.add(each)
  ask()
}

/**
 * Whether the aircraft around are seen as models or as marks: as marks in Chase and FPV, unless Map Settings always shows
 * the models, and nowhere else. By the maintainer.
 */
export interface Swap { /** in Chase or FPV, and since when */ with: boolean; since: number; /** how much of the marks is seen, 0 to 1; of the models, the rest */ marks: number; at: number }

/** The one fades into the other in this time, in ms; going into Chase or FPV only once the camera is there (fly/map/flight.ts), so that it is seen. */
export const SWAP = 900, SWAP_AFTER = 1500

/** At `now`, from what it `was` at the last look. `always`: the models are seen in Chase and FPV too. */
export function swapped(was: Swap | undefined, rig: boolean, always: boolean, now: number): Swap {
  const to = rig && !always ? 1 : 0
  if (!was) return { with: rig, since: -Infinity, marks: to, at: now }
  const since = rig === was.with ? was.since : now, by = rig && now - since < SWAP_AFTER ? 0 : (now - was.at) / SWAP
  return { with: rig, since, marks: to > was.marks ? Math.min(to, was.marks + by) : Math.max(to, was.marks - by), at: now }
}

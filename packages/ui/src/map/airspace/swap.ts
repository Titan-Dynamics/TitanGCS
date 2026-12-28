/**
 * Whether the aircraft around are seen as models or as lights. In 2D and 3D they are models. In Chase and FPV they are lights,
 * and models too where Map Settings always shows those. By the maintainer.
 */
export interface Swap { /** in Chase or FPV, and since when */ with: boolean; since: number; /** how much of the lights and of the models is seen, 0 to 1 */ lights: number; models: number; at: number }

/** The one fades into the other in this time, in ms; going into Chase or FPV only once the camera is there (fly/map/flight.ts), so that it is seen. */
export const SWAP = 900, SWAP_AFTER = 1500

/** At `now`, from what it `was` at the last look. `always`: the models are seen in Chase and FPV too. */
export function swapped(was: Swap | undefined, rig: boolean, always: boolean, now: number): Swap {
  const lights = rig ? 1 : 0, models = rig && !always ? 0 : 1
  if (!was) return { with: rig, since: -Infinity, lights, models, at: now }
  const since = rig === was.with ? was.since : now, by = rig && now - since < SWAP_AFTER ? 0 : (now - was.at) / SWAP
  const toward = (from: number, to: number) => (to > from ? Math.min(to, from + by) : Math.max(to, from - by))
  return { with: rig, since, lights: toward(was.lights, lights), models: toward(was.models, models), at: now }
}

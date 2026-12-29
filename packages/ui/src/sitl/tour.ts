/**
 * The demo flight's tour, by the maintainer: what it points at, in turn, and when each of those is done. Nothing here knows
 * of the screen (DemoFlight.tsx).
 */
export interface Seen {
  /** the plane has its mission, is in Auto, may be armed, and runs at the speed of a clock */
  ready: boolean
  armed: boolean
  mode: string
  /** meters above home */
  height: number
  /** the map's view: 2d, 3d, chase or fpv; none where it can't be told */
  view: string
}
export interface Step {
  id: 'arm' | 'chase' | 'fpv' | 'go' | 'mode' | 'end'
  text(s: Seen): string
  /** not said yet */
  waits?(s: Seen): boolean
  /** `mode`: the vehicle's as the step began */
  done(s: Seen, mode: string): boolean
  /** without it the rest can't be done: it is not passed over */
  must?: boolean
}
const guided = (mode: string): boolean => mode.toLowerCase() === 'guided'
/** how high the plane is before its views are pointed at: its takeoff is seen first */
export const AIRBORNE = 20
export const steps: readonly Step[] = [
  // in another mode it would not take off
  { id: 'arm', must: true, text: (s) => (s.ready ? 'Click to arm and take off' : 'Getting ready'), waits: (s) => s.ready && s.mode.toLowerCase() !== 'auto', done: (s) => s.armed },
  { id: 'chase', text: () => 'Follow it in Chase', waits: (s) => s.height < AIRBORNE, done: (s) => s.view === 'chase' || s.view === 'fpv' },
  { id: 'fpv', text: () => 'See what it sees in FPV', done: (s) => s.view === 'fpv' },
  { id: 'go', text: () => 'Click the map, then Go here', done: (s) => guided(s.mode) },
  { id: 'mode', text: () => 'Switch modes here. RTL brings it home.', done: (s, mode) => s.mode.toLowerCase() !== mode.toLowerCase() },
  // until it is closed
  { id: 'end', text: () => 'Disconnect here to stop the simulator', done: () => false },
]

/** Where the tour is: the step, and the vehicle's mode as that one began. Past the last step it is over. */
export interface Tour { step: number; mode: string }
/** Past every step that is done, also one that was before it was pointed at. */
export function advance(t: Tour, s: Seen): Tour {
  let { step, mode } = t
  while (steps[step]?.done(s, mode)) {
    step++
    mode = s.mode
  }
  return step === t.step ? t : { step, mode }
}
/** Past the one it is at, which the person leaves out. */
export const skip = (t: Tour, s: Seen): Tour => advance({ step: t.step + 1, mode: s.mode }, s)

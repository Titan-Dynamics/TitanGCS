/** Telling several vehicles the same, and what each of them answered. */
import { create } from 'zustand'
import type { CommandResult, VehicleInfo, VehicleKey } from '@tgcs/core/api/link.ts'
import { MAV_CMD } from '@tgcs/core/mavlink/generated/enums.ts'
import { isQuadPlane } from '@tgcs/core/state/modes.ts'
import { link, readAboveHome, readField, readParam, readSetting, vehicleName } from '../../stores/index.ts'

export interface Said { text: string; state: 'sending' | 'ok' | 'bad' }
export const useSaid = create<{ said: Readonly<Record<VehicleKey, Said>> }>(() => ({ said: {} }))
const say = (key: VehicleKey, text: string, state: Said['state']) => useSaid.setState(({ said }) => ({ said: { ...said, [key]: { text, state } } }))

/** the autopilots, as TP SwarmControl lists them */
export const inSwarm = (v: VehicleInfo): boolean => v.compid === 1 && !v.canNode
export const nameWithId = (v: VehicleInfo): string => `${vehicleName(v)} ${v.sysid}`
export const answer = (r: CommandResult): string | undefined => (r.outcome === 'accepted' || r.outcome === 'sent' ? undefined : r.outcome === 'timeout' ? 'No answer' : r.text || 'Refused')

/**
 * How a vehicle takes off and lands: a plane on its wings, a quadplane (Q_ENABLE, or a VTOL type before its parameters come)
 * and a copter straight up and down, and nothing else at all. A plane in Guided refuses a takeoff, and has no LAND.
 */
export type Kind = 'plane' | 'quadplane' | 'copter' | 'ground'
export function kindOf(v: VehicleInfo): Kind {
  if (v.firmware === 'ArduPlane') return isQuadPlane({ firmware: v.firmware, aptype: v.type, params: { value: (name: string) => readParam(name, v.key)?.value } } as Parameters<typeof isQuadPlane>[0]) ? 'quadplane' : 'plane'
  return v.firmware === 'ArduCopter2' ? 'copter' : 'ground'
}
/** Planes and the rest can't fly together: one is too fast for the other, or too slow. Quadplanes fly as planes. */
export const mixed = (vehicles: readonly VehicleInfo[]): boolean => new Set(vehicles.map((v) => v.firmware === 'ArduPlane')).size > 1
/** the fixed-wing planes of a list */
export const planes = (vehicles: readonly VehicleInfo[]): VehicleInfo[] => vehicles.filter((v) => kindOf(v) === 'plane')

export type Step = (v: VehicleInfo) => Promise<CommandResult>
/** Seconds from one aircraft to the next (Delay), here and in the swarm's windows. By the maintainer: TP has none */
export const SWARM_DELAY = 'swarm_delay'
/** what a step did instead of what was asked, said after its name */
const notes = new Map<VehicleKey, string>()
/** the last command of each vehicle: one that waits gives way to a newer one */
const latest = new Map<VehicleKey, number>()
let rounds = 0
/** those waiting their turn, and how to end the wait of each */
export const useWaiting = create<{ waiting: ReadonlyMap<VehicleKey, () => void> }>(() => ({ waiting: new Map() }))
const waits = (key: VehicleKey, end: (() => void) | undefined) => useWaiting.setState(({ waiting }) => {
  const next = new Map(waiting)
  if (end) next.set(key, end)
  else next.delete(key)
  return { waiting: next }
})
/** Those still waiting are sent nothing. */
export function cancelWaiting(): void {
  for (const [key, end] of useWaiting.getState().waiting) {
    latest.set(key, ++rounds)
    say(key, 'Cancelled', 'bad')
    end()
  }
}

/**
 * One step for each vehicle; gives those that did it. Each goes the Delay after the one before, but with `now` (Disarm); a
 * newer command to it, or Cancel, ends its wait. `started` is called once those that don't wait have done it. Steps of a list
 * run one after the other, and end at the first one refused; `steps` may be the vehicle's own.
 */
export async function each(vehicles: readonly VehicleInfo[], name: string, steps: readonly Step[] | ((v: VehicleInfo) => readonly Step[]), { now = false, started }: { now?: boolean; started?: () => void } = {}): Promise<VehicleKey[]> {
  const round = ++rounds, gap = now ? 0 : Math.max(0, Number(readSetting(SWARM_DELAY, 0)) || 0)
  for (const v of vehicles) {
    latest.set(v.key, round)
    // what it waited to do, it does no more
    useWaiting.getState().waiting.get(v.key)?.()
  }
  const first: Promise<unknown>[] = []
  const done = Promise.all(vehicles.map(async (v, i) => {
    if (gap > 0 && i > 0) {
      say(v.key, `${name} in ${Math.round(gap * i)} s`, 'sending')
      let mine: () => void = () => undefined
      await new Promise<void>((end) => {
        const timer = setTimeout(end, gap * i * 1000)
        mine = () => {
          clearTimeout(timer)
          end()
        }
        waits(v.key, mine)
      })
      if (useWaiting.getState().waiting.get(v.key) === mine) waits(v.key, undefined)
      if (latest.get(v.key) !== round) return undefined
    }
    const run = (async () => {
      say(v.key, `${name}…`, 'sending')
      for (const step of typeof steps === 'function' ? steps(v) : steps) {
        const refused = await step(v).then(answer, (e: unknown) => (e instanceof Error ? e.message : String(e)))
        if (refused === undefined) continue
        say(v.key, `${name}: ${refused}`, 'bad')
        return undefined
      }
      const note = notes.get(v.key)
      notes.delete(v.key)
      say(v.key, note ? `${name}: ${note}` : name, 'ok')
      return v.key
    })()
    if (gap === 0 || i === 0) first.push(run)
    return run
  }))
  void Promise.all(first).then(() => started?.())
  return (await done).filter((k) => k !== undefined)
}
export const mode = (name: string) => (v: VehicleInfo): Promise<CommandResult> => link.call('vehicle.setMode', { vehicle: v.key, mode: name })
export const arm = (on: boolean) => (v: VehicleInfo): Promise<CommandResult> => link.call('vehicle.arm', { vehicle: v.key, arm: on, force: false })
export const takeoff = (alt: number) => (v: VehicleInfo): Promise<CommandResult> => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, alt], requireAck: true })
const refuse = (text: string): Step => () => Promise.resolve({ outcome: 'rejected', text })
/** Into AUTOLAND, ArduPlane 4.6's, and RTL where the plane hasn't it or refuses it, which is said */
const autoland: Step = async (v) => {
  const r = await mode('AUTOLAND')(v).catch((e: unknown): CommandResult => ({ outcome: 'rejected', text: e instanceof Error ? e.message : String(e) }))
  if (answer(r) === undefined) return r
  const rtl = await mode('RTL')(v)
  if (answer(rtl) === undefined) notes.set(v.key, 'RTL, no AUTOLAND')
  return rtl
}
/**
 * Taking off, armed by it: a plane in its TAKEOFF mode, up to its TKOFF_ALT; a copter or a quadplane in Guided, up to `alt`.
 * By the maintainer: TP takes off in Guided only, and doesn't arm
 */
export const takeoffOf = (alt: number) => (v: VehicleInfo): readonly Step[] => {
  const kind = kindOf(v)
  return kind === 'plane' ? [mode('TAKEOFF'), arm(true)] : kind === 'ground' ? [refuse('Doesn’t fly')] : [mode('GUIDED'), arm(true), takeoff(alt)]
}
/** Landing: a copter in LAND, as TP; a quadplane in QLAND, where it is; a plane in AUTOLAND, or RTL */
export const landOf = (v: VehicleInfo): readonly Step[] => {
  const kind = kindOf(v)
  return [kind === 'plane' ? autoland : kind === 'quadplane' ? mode('QLAND') : kind === 'ground' ? refuse('Doesn’t fly') : mode('LAND')]
}
/** What Takeoff and Land do, for those there are, in a word or two each */
export function howOf(name: 'Takeoff' | 'Land', vehicles: readonly VehicleInfo[], alt: number): string {
  const kinds = new Set(vehicles.map(kindOf))
  const of: Record<Kind, string> = name === 'Takeoff'
    ? { copter: `Copters: Guided, arm, up ${alt} m`, quadplane: `Quadplanes: Guided, arm, up ${alt} m`, plane: 'Planes: TAKEOFF, arm', ground: '' }
    : { copter: 'Copters: LAND', quadplane: 'Quadplanes: QLAND', plane: 'Planes: AUTOLAND or RTL', ground: '' }
  return (['copter', 'quadplane', 'plane'] as const).filter((k) => kinds.has(k)).map((k) => of[k]).join('. ')
}
/** Those that fly, for the questions before something that ends that. */
export const flying = (vehicles: readonly VehicleInfo[]): VehicleInfo[] => vehicles.filter((v) => readField<boolean>('armed', v.key) && readAboveHome(v.key) > 2)

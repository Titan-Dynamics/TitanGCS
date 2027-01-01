/** The parameters filters are worked out from: what they start as, and where they come from. */
import { create } from 'zustand'
import type { NotchParams, PidParams, Tracked } from '@tgcs/core/logs/filters.ts'
import { readParamFile, writeParamFile } from '@tgcs/core/params/files.ts'
import { showError } from '../../components/index.ts'
import { desktop } from '../../stores/index.ts'
import { usualLook, type Look } from './Response.tsx'

export type Values = Readonly<Record<string, number>>
const FILES = [{ name: 'Parameter File', extensions: ['param', 'parm'] }, { name: 'All Files', extensions: ['*'] }]
/** The notches' names, and the end of each of their parameters with what it starts as: as ArduPilot has them, and off. */
export const NOTCHES = ['INS_HNTCH_', 'INS_HNTC2_'] as const
export const NOTCH_START = { ENABLE: 0, MODE: 1, FREQ: 80, BW: 40, ATT: 40, REF: 0, FM_RAT: 1, HMNCS: 3, OPTS: 0 } as const
export const AXES = { Roll: 'RLL', Pitch: 'PIT', Yaw: 'YAW' } as const
export type Axis = keyof typeof AXES
const PID_START = { RLL: { P: 0.135, I: 0.135, D: 0.0036, FLTE: 0, FLTD: 20 }, PIT: { P: 0.135, I: 0.135, D: 0.0036, FLTE: 0, FLTD: 20 }, YAW: { P: 0.09, I: 0.009, D: 0, FLTE: 2.5, FLTD: 0 } } as const
export const PID_ENDS = ['P', 'I', 'D', 'FLTE', 'FLTD'] as const
/** A quadplane's rate controllers have names of their own. */
const COPTER = 'ATC_RAT_', QUADPLANE = 'Q_A_RAT_'

const start: Values = {
  INS_GYRO_FILTER: 20, SCHED_LOOP_RATE: 400,
  ...Object.fromEntries(NOTCHES.flatMap((n) => Object.entries(NOTCH_START).map(([end, value]) => [n + end, value]))),
  ...Object.fromEntries(Object.entries(PID_START).flatMap(([axis, ends]) => Object.entries(ends).map(([end, value]) => [`${COPTER}${axis}_${end}`, value]))),
}
export const notchOf = (v: Values, prefix: string): NotchParams => {
  const get = (end: keyof typeof NOTCH_START) => v[prefix + end] ?? NOTCH_START[end]
  return { enable: get('ENABLE'), mode: get('MODE'), freq: get('FREQ'), bandwidth: get('BW'), attenuation: get('ATT'), ref: get('REF'), minRatio: get('FM_RAT'), harmonics: get('HMNCS'), options: get('OPTS') }
}
export const pidOf = (v: Values, pids: string, axis: Axis): PidParams => {
  const get = (end: (typeof PID_ENDS)[number]) => v[`${pids}${AXES[axis]}_${end}`] ?? 0
  return { p: get('P'), i: get('I'), d: get('D'), errorFilter: get('FLTE'), dFilter: get('FLTD') }
}

interface FilterTool { values: Values; /** the start of the rate controllers' names */ pids: string; /** Hz */ gyroRate: number; now: Tracked; look: Look; parts: boolean }
/** Kept as the window closes, so that it opens where it was left. */
export const useFilterTool = create<FilterTool>(() => ({ values: start, pids: COPTER, gyroRate: 2000, now: { throttle: 0.3, rpm1: 2500, rpm2: 2500, escRpm: 2500, motors: 1 }, look: usualLook, parts: false }))
/** Takes what it has use for from a vehicle's parameters, a file's or a log's. False when that is nothing. */
export function takeParams(from: ReadonlyMap<string, number>, more: Partial<Pick<FilterTool, 'gyroRate' | 'now'>> = {}): boolean {
  const pids = from.has(`${QUADPLANE}RLL_P`) ? QUADPLANE : COPTER
  const names = Object.keys(start).map((n) => n.replace(COPTER, pids))
  const found = names.filter((n) => from.has(n))
  if (found.length === 0) return false
  const { values } = useFilterTool.getState()
  useFilterTool.setState({ pids, values: { ...start, ...values, ...Object.fromEntries(found.map((n) => [n, from.get(n)!])) }, ...rateOf(from), ...more })
  return true
}
/** With fast sampling the gyro is read as often as INS_GYRO_RATE says, 1 kHz for 0 and twice as often for each more. */
function rateOf(from: ReadonlyMap<string, number>): { gyroRate?: number } {
  const rate = from.get('INS_GYRO_RATE'), fast = from.get('INS_FAST_SAMPLE')
  return rate === undefined || !fast ? {} : { gyroRate: 1000 * 2 ** rate }
}
export const setValue = (name: string, value: number): void => useFilterTool.setState((s) => ({ values: { ...s.values, [name]: value } }))

/** Asks for a parameter file; undefined when none was chosen or it can't be read. */
export async function openParams(): Promise<Map<string, number> | undefined> {
  try {
    const file = await desktop.call('file.open', { title: 'Load', filters: FILES })
    return file ? readParamFile(file.text) : undefined
  } catch (e) {
    await showError('Load', e)
    return undefined
  }
}
export async function saveParams(name: string, values: Iterable<readonly [string, number]>): Promise<void> {
  try {
    // a float's own digits, not those that come with reading one as a double
    await desktop.call('file.save', { title: 'Save', name, filters: FILES, text: writeParamFile([...values].map(([n, v]) => [n, Number(Math.fround(v).toPrecision(7))] as const)) })
  } catch (e) {
    await showError('Save', e)
  }
}

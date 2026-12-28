import type { VehicleInfo } from '@tgcs/core/api/link.ts'
import { confirm, prompt, showError, toast, withProgress, type Work } from '../../components/index.ts'
import { fastRef, link, readField } from '../../stores/index.ts'
import { badWaypoint, resumeMission, startWaypoint, stepsOn } from './resume.ts'

/** TP FlightData.BUT_resumemis_Click: the warning, the waypoint, and the sequence of resume.ts under a window that can stop it. */
export async function resume(v: VehicleInfo): Promise<void> {
  if (!(await confirm({
    title: 'Resume Mission', text: 'Warning this will reprogram your mission, arm and issue a takeoff command (copter)', action: 'Resume Mission', danger: true, showAgain: 'Resume Mission',
  }))) return
  const text = await prompt({ title: 'Resume at', label: 'Resume mission at waypoint#', value: String(startWaypoint(readField('lastautowp', v.key))), action: 'Resume', check: (t) => badWaypoint(t) })
  if (text === null) return
  const from = Number(text)
  let signal: AbortSignal | undefined
  try {
    await withProgress('Resume Mission', (w) => {
      signal = w.signal
      return run(v, from, w)
    }, { subtitle: `At waypoint ${from}` })
  } catch (error) {
    if (signal?.aborted) toast({ tone: 'caution', title: 'Resume Mission was stopped', text: 'What the vehicle was sent before that stands.' })
    else await showError('Resume Mission', error)
    return
  }
  toast({ tone: 'success', title: 'The mission was resumed', text: `From waypoint ${from}, in Auto` })
}

/** The sequence on the vehicle, each step said in the window; the mission's upload fills the bar under the step's text. */
function run(v: VehicleInfo, from: number, { signal, onProgress }: Work): Promise<void> {
  const vehicle = v.key
  let step = ''
  const steps = stepsOn(link, vehicle, {
    signal, onProgress: (p) => onProgress({ percent: p.percent, text: step }),
    state: () => ({
      mode: readField<string>('mode', vehicle) ?? '', armed: readField<boolean>('armed', vehicle) ?? false,
      // above home, whatever the altitude shown is above
      alt: (fastRef(vehicle).current?.alt ?? readField('alt', vehicle) ?? 0) + (readField('altoffsethome', vehicle) ?? 0),
    }),
    told(s) {
      step = s
      onProgress({ percent: -1, text: s })
    },
  })
  return resumeMission(steps, from, v.firmware === 'ArduCopter2')
}

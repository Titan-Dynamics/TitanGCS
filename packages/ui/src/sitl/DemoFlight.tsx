/**
 * By the maintainer: a first flight without a vehicle. A simulated plane in Auto with a mission, that waits for the person to
 * arm it, and a tour from there: what to press next is pointed at, until it was pressed or passed over.
 */
import './demo.css'
import { useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { cameraDefaults } from '@tgcs/core/api/services-camera.ts'
import { sleep } from '@tgcs/core/util/time.ts'
import { track } from '../analytics/track.ts'
import { ProgressDialog } from '../components/Dialog.tsx'
import { showError } from '../components/dialogs.tsx'
import { layerShown, showLayer } from '../components/layer.ts'
import { navigate } from '../shell/navigation.ts'
import { link, services } from '../stores/clients.ts'
import { isTouch } from '../stores/form.ts'
import { readField, useSelectedVehicle, useVehicles } from '../stores/vehicles.ts'
import { Icon } from '../theme/Icon.tsx'
import { cameraPort } from '../video/presets.ts'
import { demoHome, withHome } from './demo.ts'
import { radioAtStart } from './RadioCard.tsx'
import { simulated, startVehicle, useSitl } from './run.ts'
import { advance, skip, steps, type Seen, type Step, type Tour } from './tour.ts'

/**
 * `starting`: the simulator is on its way; `vehicle`: the plane the tour is of; `ready`: it has its mission, is in Auto, may be
 * armed and runs at the speed of a clock.
 */
const useDemo = create<{ starting: boolean; vehicle?: string | undefined; ready: boolean }>(() => ({ starting: false, ready: false }))
/**
 * The simulator starts this many times faster than a clock, so that the plane has found where it is by the time its link is
 * open, in a few seconds and not in half a minute; from then on it runs as a clock does (realTime).
 */
const HURRY = 8

/** ArduPilot makes room for a mission at the end of its start, and refuses one before that as too long (Plane system.cpp, mission.init): its first mode comes after. */
async function started(vehicle: string): Promise<void> {
  for (const until = Date.now() + 60_000; Date.now() < until; await sleep(250)) {
    if (!useVehicles.getState().vehicles[vehicle]) throw new Error('The simulator was disconnected')
    if (!/^(|unknown|initiali[sz]ing)$/i.test(readField<string>('mode', vehicle) ?? '')) return
  }
  throw new Error('The simulated plane did not finish starting')
}

const inAuto = (vehicle: string): boolean => readField<string>('mode', vehicle)?.toLowerCase() === 'auto'
/** The plane goes by its transmitter's mode switch once, soon after its start, and leaves Auto for it: Auto is set until it stays. */
async function stayInAuto(vehicle: string): Promise<void> {
  let said = ''
  for (let i = 0; i < 10; i++) {
    said = (await link.call('vehicle.setMode', { vehicle, mode: 'Auto' })).text
    for (let k = 0; k < 12 && !inAuto(vehicle); k++) await sleep(250)
    let stays = inAuto(vehicle)
    for (let k = 0; k < 16 && stays; k++) {
      await sleep(250)
      stays = inAuto(vehicle)
    }
    if (stays) return
    if (!useVehicles.getState().vehicles[vehicle]) throw new Error('The simulator was disconnected')
  }
  throw new Error(`The simulated plane did not stay in Auto\n${said}`)
}
/** Until it may be armed. One that takes longer than a start does is pointed at all the same: what holds it back is said when it is pressed. */
async function mayArm(vehicle: string): Promise<void> {
  for (const until = Date.now() + 60_000; Date.now() < until && readField<boolean>('prearmstatus', vehicle) !== true; await sleep(250))
    if (!useVehicles.getState().vehicles[vehicle]) throw new Error('The simulator was disconnected')
}
/** The simulator at the speed of a clock: ArduPilot's SIM_SPEEDUP, which it follows as it runs. */
async function realTime(vehicle: string): Promise<void> {
  for (let i = 0; i < 6; i++) {
    const [set] = await link.call('params.write', { vehicle, values: [{ name: 'SIM_SPEEDUP', value: 1 }] }).catch(() => [])
    if (set?.ok) return
    await sleep(500)
  }
  throw new Error('The simulated plane did not slow down to real time')
}

/** What the welcome's Try demo starts. */
export async function flyDemo(): Promise<void> {
  track('demo_flight_started')
  useDemo.setState({ starting: true, vehicle: undefined, ready: false })
  navigate('fly')
  try {
    await startVehicle('Demo flight', {
      vehicle: 'plane', model: '', home: demoHome, folder: 'demo', wipe: true, speedup: HURRY, extra: '', release: 'OFFICIAL', wind: { speed: 0, direction: 0, turbulence: 0 },
      logging: false, camera: { ...cameraDefaults, port: cameraPort(), on: true }, radio: radioAtStart(),
    })
  } finally {
    useDemo.setState({ starting: false })
  }
  const vehicle = simulated().flatMap((l) => l.vehicles)[0]
  // it did not start, or was canceled, and that was said
  if (vehicle === undefined) return
  // what a finger has in place of the top bar is not pointed at
  if (!isTouch()) useDemo.setState({ vehicle })
  try {
    await started(vehicle)
    const alt = await services.call('sitl.homeAltitude', demoHome)
    await link.call('plan.write', { vehicle, type: 0, items: withHome(alt), method: 'Standard' })
    await stayInAuto(vehicle)
    await mayArm(vehicle)
    await realTime(vehicle)
    useDemo.setState({ ready: true })
  } catch (e) {
    useDemo.setState({ vehicle: undefined })
    await showError('Demo flight', e)
  }
}

/** How the simulator's start goes, over FLY; then the tour of its plane, while that is the one selected. */
export function DemoTour() {
  const { starting, vehicle } = useDemo(), selected = useSelectedVehicle(), start = useSitl((s) => s.starting)
  if (starting && start) return <ProgressDialog title="Demo flight" text={start.text} percent={start.percent} onCancel={start.cancel} />
  return vehicle !== undefined && selected?.key === vehicle ? <Coach key={vehicle} vehicle={vehicle} /> : null
}

/** The parts of the screen that are pointed at, by their `data-coach`; the map is the one the views are on. */
const views = (): Element | null => document.querySelector('[data-coach="views"]')
const part: Record<Step['id'], () => Element | null | undefined> = {
  arm: () => document.querySelector('[data-coach="arm"]'), mode: () => document.querySelector('[data-coach="mode"]'), end: () => document.querySelector('[data-coach="connection"]'),
  chase: () => views()?.querySelector('[data-value="chase"]'), fpv: () => views()?.querySelector('[data-value="fpv"]'), go: () => views()?.closest('.map'),
}
function see(vehicle: string): Seen {
  return {
    ready: useDemo.getState().ready, armed: readField<boolean>('armed', vehicle) === true, mode: readField<string>('mode', vehicle) ?? '',
    height: readField<number>('alt', vehicle) ?? 0, view: views()?.querySelector('.sg.sel')?.getAttribute('data-value') ?? '',
  }
}
/** In sight: a screen that is left is still there, beside the window (Shell.css). */
function shown(e: Element): DOMRect | undefined {
  const r = e.getBoundingClientRect()
  return e.checkVisibility({ visibilityProperty: true }) && r.width > 0 && r.right > 0 && r.left < innerWidth ? r : undefined
}

function Coach({ vehicle }: { vehicle: string }) {
  const el = useRef<HTMLDivElement>(null)
  const [tour, setTour] = useState<Tour>({ step: 0, mode: '' }), [seen, setSeen] = useState(() => see(vehicle))
  const step = steps[tour.step], over = step === undefined
  const end = () => useDemo.setState({ vehicle: undefined })
  useLayoutEffect(() => {
    if (over) return end()
    const box = el.current!
    // the bar moves with what is in it and with the window, and none of what is looked at says when it changes
    const look = () => {
      if (!useVehicles.getState().vehicles[vehicle]) return end()
      const now = see(vehicle)
      setSeen((was) => (JSON.stringify(was) === JSON.stringify(now) ? was : now))
      setTour((t) => advance(t, now))
      const at = part[step.id]()
      const r = at && !step.waits?.(now) ? shown(at) : undefined
      box.style.visibility = r ? '' : 'hidden'
      if (!r) return
      const wide = box.offsetWidth
      // under what it points at, and inside the window; on the map, in its middle under its controls, pointing at nothing
      const onMap = step.id === 'go'
      const left = Math.max(8, Math.min(innerWidth - wide - 8, onMap ? r.left + (r.width - wide) / 2 : r.left))
      box.style.left = `${left}px`
      box.style.top = `${onMap ? r.top + 72 : r.bottom + 10}px`
      box.style.setProperty('--at', `${Math.max(14, Math.min(wide - 14, r.left + r.width / 2 - left))}px`)
      box.classList.toggle('bare', onMap)
    }
    if (!layerShown(box)) showLayer(box)
    look()
    const timer = setInterval(look, 200)
    return () => clearInterval(timer)
  }, [vehicle, step, over])
  if (!step) return null
  return (
    <div className="coach" role="status" popover="manual" ref={el}>
      <span>{step.text(seen)}</span>
      <span className="n">{tour.step + 1}/{steps.length}</span>
      {step.id === 'end' ? <button type="button" onClick={end}>Done</button> : <>
        {!step.must && <button type="button" onClick={() => setTour((t) => skip(t, see(vehicle)))}>Skip</button>}
        <button type="button" className="x" aria-label="End the tour" data-tip="End the tour" onClick={end}><Icon name="x" size={14} /></button>
      </>}
    </div>
  )
}

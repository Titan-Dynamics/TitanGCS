import { useState } from 'react'
import type { CommandResult, VehicleInfo } from '@tgcs/core/api/link.ts'
import { MAV_CMD, MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { ALT_MODES, altModeOf } from '@tgcs/core/mission/items.ts'
import { Button, confirm, Dialog, Field, Pad, prompt, Segmented, Select, showError, showMessage, Slide } from '../../components/index.ts'
import { Popover } from '../../components/Popover.tsx'
import { ask } from '../../components/dialogs.tsx'
import { link, readField, readSetting, readUnits, services, useLinks, useVehicles, writeSetting } from '../../stores/index.ts'
import { isLevel } from '../../stores/vehicles.ts'
import type { LngLat } from '../../map/MapView.tsx'
import { parseCoords } from '../../map/coords.ts'
import { isMobile } from '../../stores/form.ts'
import { askSlide, useTouchState } from '../../shell/touch/state.ts'
import { navigate } from '../../shell/navigation.ts'

const REL = MAV_FRAME.GLOBAL_RELATIVE_ALT
const failed = (r: CommandResult) => r.outcome === 'rejected' || r.outcome === 'timeout'
/** COMMAND_INT carries a position as whole 1e-7 degrees */
const e7 = (degrees: number) => Math.trunc(degrees * 1e7)
const number = (text: string) => (text.trim() !== '' && Number.isFinite(Number(text)) ? undefined : 'This must be a number')

/** The vehicle the map commands, if its link can take them; otherwise says why not. */
async function target(): Promise<VehicleInfo | undefined> {
  const { selected, vehicles } = useVehicles.getState()
  const v = selected === undefined ? undefined : vehicles[selected]
  if (v && useLinks.getState().links[v.linkId]?.state === 'open') return v
  await showMessage('Not connected', 'Please connect first.')
  return undefined
}
/** Runs a command; what the vehicle or the link says against it goes in a window. */
async function run(title: string, command: () => Promise<CommandResult | void>): Promise<boolean> {
  try {
    const r = await command()
    if (!r || !failed(r)) return true
    await showMessage(title, r.text)
  } catch (e) {
    await showError(title, e)
  }
  return false
}

interface GuidedAlt { /** meters */ alt: number; frame: number }
/** What Set altitude chose for each vehicle, until it is sent somewhere with another. */
const chosen = new Map<string, GuidedAlt & { over: VehicleInfo['guided'] }>()
/** That of the place the vehicle was last sent to, or what was chosen since. */
function guidedAlt(v: VehicleInfo): GuidedAlt | undefined {
  const c = chosen.get(v.key)
  const same = c && c.over?.alt === v.guided?.alt && c.over?.lat === v.guided?.lat && c.over?.lng === v.guided?.lng && c.over?.frame === v.guided?.frame
  if (c && same) return c
  return v.guided && v.guided.alt !== 0 ? { alt: v.guided.alt, frame: v.guided.frame } : undefined
}
/** The one it flies at, in whole display units; undefined on the ground. */
function flownAlt(v: VehicleInfo): GuidedAlt | undefined {
  const now = readField<number>('alt', v.key) ?? 0, { multiplier } = readUnits().alt
  return readField<boolean>('armed', v.key) === true && now > 2 ? { alt: Math.round(now * multiplier) / multiplier, frame: REL } : undefined
}

/** A place on the screen: where the press was that asks for something. */
export interface Point { x: number; y: number }
/** the last press anywhere, for what is asked for from a menu of something else */
let pressed: Point | undefined
if (typeof window !== 'undefined') window.addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY } }, true)

/**
 * TP's Enter Guided Mode Alt (InputBox, with the frame beside it). By the maintainer it is small and where the press was, and
 * not a window in the middle of the screen: one line, the frame a list, gone with Escape or a press beside it.
 */
function AltDialog({ value, frame, unit, at, onAnswer }: { value: string; frame: number; unit: string; at?: Point | undefined; onAnswer(a: { alt: string; frame: number } | null): void }) {
  const [alt, setAlt] = useState(value)
  const [f, setFrame] = useState(frame)
  const error = /^\s*-?\d+\s*$/.test(alt) ? undefined : 'This must be a whole number'
  const ok = () => { if (!error) onAnswer({ alt: alt.trim(), frame: f }) }
  if (isMobile()) return <AltPad value={value} frame={frame} unit={unit} onAnswer={onAnswer} />
  return (
    <Popover anchor={at ?? { x: window.innerWidth / 2, y: window.innerHeight / 2 }} onClose={() => onAnswer(null)} role="dialog" label="Enter Guided Mode Alt" className="menu" style={{ padding: 8, minWidth: 0 }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !(e.target instanceof HTMLInputElement)) return
        e.preventDefault()
        ok()
      }}>
      <div className="fx g6">
        <Select label="Altitude frame" value={f} onChange={setFrame} width={112} small
          options={[{ value: MAV_FRAME.GLOBAL as number, label: 'Absolute' }, { value: REL as number, label: 'Relative' }, { value: MAV_FRAME.GLOBAL_TERRAIN_ALT as number, label: 'Terrain' }]} />
        <Field value={alt} onChange={setAlt} end={unit} error={error} aria-label="Altitude" width={96} small data-autofocus />
        <Button size="small" variant="primary" disabled={error !== undefined} onClick={ok}>OK</Button>
      </div>
    </Popover>
  )
}

const altFrames = ALT_MODES.map(({ mode, touch }) => ({ value: mode as number, label: touch }))
/** The same on touch: number keys, and a slide. */
function AltPad({ value, frame, unit, onAnswer }: Parameters<typeof AltDialog>[0]) {
  const [alt, setAlt] = useState(value), [f, setFrame] = useState(frame), [fresh, setFresh] = useState(true)
  return (
    <Dialog title="Set altitude" subtitle={<span className="pad-number">{alt || '0'} <small>{unit}</small></span>} onClose={() => onAnswer(null)}
      footer={<Slide disabled={!/^-?\d+$/.test(alt)} onSent={() => onAnswer({ alt, frame: f })}>Slide to set</Slide>}>
      <Segmented label="Altitude frame" value={f} onChange={setFrame} look="card" options={altFrames} />
      <Pad text={alt} fresh={fresh} minus onChange={(t) => { setAlt(t); setFresh(false) }} />
    </Dialog>
  )
}

/** Asks how high to go, where the press was: the vehicle's last target's, or what was typed last. */
async function askAlt(v: VehicleInfo, from: Point | undefined = pressed): Promise<GuidedAlt | undefined> {
  const { alt: unit } = readUnits(), last = guidedAlt(v)
  const text = last ? (last.alt * unit.multiplier).toFixed(0) : readSetting('guided_alt', ((v.firmware === 'ArduCopter2' ? 10 : 100) * unit.multiplier).toFixed(0))
  const frame = (last && altModeOf(last.frame)) ?? readSetting('guided_alt_frame', REL as number)
  const answer = await ask<{ alt: string; frame: number } | null>((done) => <AltDialog value={text} frame={frame} unit={unit.name} at={from} onAnswer={done} />)
  if (!answer) return undefined
  writeSetting('guided_alt', answer.alt)
  writeSetting('guided_alt_frame', answer.frame)
  return { alt: Number(answer.alt) / unit.multiplier, frame: answer.frame }
}

/** Set altitude, in the ring under a finger: sends a vehicle in Guided to it where it is, and is kept for the next Go here. */
export async function setAltitude(): Promise<void> {
  const v = await target()
  const to = v && (await askAlt(v))
  if (!to) return
  // the newest: it may have been sent somewhere while the window was open
  const { guided } = useVehicles.getState().vehicles[v.key] ?? v
  chosen.set(v.key, { ...to, over: guided })
  if (to.alt !== 0 && readField<string>('mode', v.key) === 'Guided' && guided && (guided.lat !== 0 || guided.lng !== 0))
    await run('Set altitude', () => link.call('vehicle.guided', { vehicle: v.key, lat: guided.lat, lng: guided.lng, ...to }))
}

/** the vehicles that a double click has sent somewhere since they connected */
const doubled = new Set<string>()
/**
 * Go here: asks for the altitude every time, where the press was. `quick`, a double click, asks a vehicle's the first time
 * alone, and goes at the last target's after that. What goes on the ground or the water has none, and goes at once.
 */
export async function flyToHere(at: LngLat, from?: Point, quick = false): Promise<void> {
  const v = await target()
  if (!v) return
  if (isMobile()) return begin(v, at)
  if (isLevel(v)) return void (await sendTo(v.key, at, 0, REL))
  const to = (quick && doubled.has(v.key) ? guidedAlt(v) : undefined) ?? (await askAlt(v, from))
  if (!to || to.alt === 0) return
  if ((await sendTo(v.key, at, to.alt, to.frame)) && quick) doubled.add(v.key)
}

/** On touch nothing goes there yet: the point is shown with the altitude, to be moved, and a slide sends it. */
function begin(v: VehicleInfo, at: LngLat, alt?: number): void {
  // flying, it starts with the altitude it is at: one kept from another day would send it down
  const known = guidedAlt(v) ?? flownAlt(v)
  navigate('fly')
  if (isLevel(v)) return useTouchState.setState({ ring: undefined, up: false, going: { at, alt: 0, frame: REL } })
  useTouchState.setState({ ring: undefined, up: false, going: {
    at, alt: alt || known?.alt || Number(readSetting('guided_alt', '')) / readUnits().alt.multiplier || (v.firmware === 'ArduCopter2' ? 10 : 100),
    frame: known?.frame ?? readSetting('guided_alt_frame', REL as number),
  } })
}
/** What the slide of Go here sends. */
export async function sendTo(vehicle: string, at: LngLat, alt: number, frame: number): Promise<boolean> {
  return run('Go here', () => link.call('vehicle.guided', { vehicle, lat: at.lat, lng: at.lng, alt, frame }))
}

/** Go to coords: 'lat;long;alt' in the planner's unit, or 'lat;long', which asks for the altitude of what has one. */
export async function flyToCoords(): Promise<void> {
  const v = await target()
  if (!v) return
  const level = isLevel(v)
  const text = await prompt({
    title: level ? 'Go to coords' : 'Enter Fly To Coords', label: level ? "Please enter the coords 'lat;long'" : "Please enter the coords 'lat;long;alt' or 'lat;long'", action: level ? 'Go here' : 'Fly To',
    check: (t) => (parseCoords(t) ? undefined : 'These are not coordinates'),
  })
  const p = text === null ? undefined : parseCoords(text)
  if (!p) return
  const typed = p.alt === undefined ? undefined : p.alt / readUnits().alt.multiplier
  if (isMobile()) return begin(v, p, typed)
  const to = level ? { alt: 0, frame: REL } : typed === undefined ? await askAlt(v) : { alt: typed, frame: guidedAlt(v)?.frame ?? readSetting('guided_alt_frame', REL as number) }
  if (!to || (to.alt === 0 && !level)) return
  await run('Go to coords', () => link.call('vehicle.guided', { vehicle: v.key, lat: p.lat, lng: p.lng, alt: to.alt, frame: to.frame }))
}

/** Takeoff: Guided, then MAV_CMD_NAV_TAKEOFF. TP takeOffToolStripMenuItem_Click, which takes meters whatever the unit. */
export async function takeoff(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({ title: 'Enter Alt', label: 'Enter Takeoff Alt (m)', value: readSetting('takeoff_alt', '5'), action: 'Takeoff', check: number })
  if (text === null) return
  writeSetting('takeoff_alt', String(Number(text)))
  if (!(await run('Takeoff', () => link.call('vehicle.setMode', { vehicle: v.key, mode: 'GUIDED' })))) return
  await run('Takeoff', () => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.TAKEOFF, params: [0, 0, 0, 0, 0, 0, Number(text)], requireAck: true }))
}

/** Makes a waypoint the current one and switches to Auto, once confirmed. TP GoToWaypoint. */
export async function goToWaypoint(seq: number): Promise<void> {
  const v = await target()
  if (!v) return
  const yes = isMobile() ? await askSlide(`Slide to waypoint ${seq}`) : await confirm({
    // its title and which one, and no more, by the maintainer
    title: `Go to Waypoint ${seq}`, text: '', action: 'Confirm', showAgain: 'Map2DClickWaypointGoThere',
  })
  if (!yes) return
  if (await run('Go to Waypoint', () => link.call('vehicle.setWPCurrent', { vehicle: v.key, seq })))
    await run('Go to Waypoint', () => link.call('vehicle.setMode', { vehicle: v.key, mode: 'AUTO' }))
}

const roi = (title: string, v: VehicleInfo, at: LngLat, alt: number, frame: number) =>
  run(title, () => link.call('vehicle.commandInt', { vehicle: v.key, command: MAV_CMD.DO_SET_ROI, frame, params: [0, 0, 0, 0], x: e7(at.lat), y: e7(at.lng), z: alt }))

/** Point here: asks the target's height above home. */
export async function pointCameraHere(at: LngLat): Promise<void> {
  const v = await target()
  if (!v) return
  const { alt: unit } = readUnits()
  const text = await prompt({ title: 'Enter Alt', label: `Enter Target Alt (Relative to home), ${unit.name}`, value: '0', action: 'Point here', check: number })
  if (text !== null) await roi('Point here', v, at, Number(text) / unit.multiplier, REL)
}
/** Point At Coords: 'lat;long;alt(abs)', or 'lat;long' on the ground. */
export async function pointCameraAtCoords(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({
    title: 'Enter Coords', label: "Please enter the coords 'lat;long;alt(abs)' or 'lat;long'", action: 'Point at coords',
    check: (t) => (parseCoords(t) ? undefined : 'These are not coordinates'),
  })
  const p = text === null ? undefined : parseCoords(text)
  if (!p) return
  const alt = p.alt === undefined ? await groundAt(p) : p.alt / readUnits().alt.multiplier
  if (alt !== undefined) await roi('Point at coords', v, p, alt, MAV_FRAME.GLOBAL)
}
export async function triggerCamera(): Promise<void> {
  const v = await target()
  if (v) await run('Trigger now', () => link.call('vehicle.triggerCamera', { vehicle: v.key }))
}

/** The ground's height in meters above sea level; says so where there is none. */
async function groundAt(at: LngLat): Promise<number | undefined> {
  const [alt] = await services.call('elevation.at', { points: [{ lat: at.lat, lng: at.lng }] }).catch((e: unknown) => {
    console.error('No elevation', e)
    return [null]
  })
  if (typeof alt === 'number') return alt
  await showMessage('Error', 'No SRTM data for this area')
  return undefined
}
/** Set Home Here. TP setHomeHereToolStripMenuItem_Click. */
export async function setHomeHere(at: LngLat): Promise<void> {
  const v = await target()
  if (!v) return
  const alt = await groundAt(at)
  if (alt === undefined) return
  if (!(await confirm({ title: 'Set Home', text: 'Set home here? RTL returns here.', action: 'Set home here', danger: true }))) return
  const done = await run('Set home here', () =>
    link.call('vehicle.commandInt', { vehicle: v.key, command: MAV_CMD.DO_SET_HOME, frame: MAV_FRAME.GLOBAL, params: [0, 0, 0, 0], x: e7(at.lat), y: e7(at.lng), z: alt }))
  if (done) await run('Set home here', async () => { await link.call('vehicle.getHome', { vehicle: v.key }) })
}
/** Set EKF origin here. Nothing answers it: the vehicle's messages say what came of it. */
export async function setOriginHere(at: LngLat): Promise<void> {
  const v = await target()
  const alt = v && (await groundAt(at))
  if (v && alt !== undefined) await run('Set EKF origin here', () => link.call('vehicle.setOrigin', { vehicle: v.key, lat: at.lat, lng: at.lng, alt }))
}
export async function jumpToTag(): Promise<void> {
  const v = await target()
  if (!v) return
  const text = await prompt({
    title: 'Jump to Tag', label: 'Tag Id', action: 'Jump to tag',
    check: (t) => (/^\s*\d+\s*$/.test(t) && Number(t) <= 65535 ? undefined : 'Invalid Tag. Must be a number from 0 to 65535'),
  })
  if (text !== null) await run('Jump to tag', () => link.call('vehicle.command', { vehicle: v.key, command: MAV_CMD.DO_JUMP_TAG, params: [Number(text)], requireAck: true }))
}

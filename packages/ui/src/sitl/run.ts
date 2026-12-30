/** Starts the simulator and connects to it. TP SITL.cs StartSITL, StartSwarmChain, StartSwarmSeperate. */
import { create } from 'zustand'
import type { SitlStatus } from '@tgcs/core/api/services.ts'
import type { CameraAtStart } from '@tgcs/core/api/services-camera.ts'
import type { RadioOptions } from '@tgcs/core/propagation/radio-link.ts'
import { sleep } from '@tgcs/core/util/time.ts'
import { showMessage } from '../components/dialogs.tsx'
import { writeParam } from '../params/write.ts'
import { navigate } from '../shell/navigation.ts'
import { loadInBackground } from '../stores/after-connect.ts'
import { link, services } from '../stores/clients.ts'
import { connect, disconnect, useConnectOptions } from '../stores/connect.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { readField, readParam, useLinks, useVehicles } from '../stores/vehicles.ts'
import { added, type Printed } from './output.ts'

export type SitlVehicle = 'copter' | 'plane' | 'rover' | 'sub'
/** TP's version box, in its order: `sitl_download_version` keeps the place in it. */
export const releases = [['DEV', 'Latest (Dev)'], ['BETA', 'Beta'], ['OFFICIAL', 'Stable'], ['asDownloaded', 'As downloaded']] as const
/** TP's until another is picked. */
export const STABLE = 2
export type Release = (typeof releases)[number][0]
export interface Home { lat: number; lng: number; heading: number }
export interface Wind { speed: number; direction: number; turbulence: number }
/** `fast`: it starts at FAST until it may be armed, and goes at `speedup` from then on */
export interface StartOptions { vehicle: SitlVehicle; model: string; home: Home; speedup: number; fast: boolean; wipe: boolean; extra: string; release: Release; wind: Wind; logging: boolean; camera: CameraAtStart; radio: RadioOptions | undefined; folder?: string }

const idle: SitlStatus = { run: 0, running: false, printed: [] }
/** `printed` is all of it: the status has only what came last */
export const useSitl = create<{ status: SitlStatus; printed: readonly Printed[]; starting: { what: string; /** several vehicles */ swarm: boolean; percent: number; text: string; cancel(): void } | undefined }>(() => ({ status: idle, printed: [], starting: undefined }))

/**
 * The simulator's ports: `ports`, those this window connected to, and `running`, those of what runs, by its status. A link that a
 * person opened to it is on one of these, and so is every link once the window was loaded again.
 */
const ports = new Set<number>(), running = new Set<number>()
const linksOn = (...at: number[]) => Object.values(useLinks.getState().links).filter((l) => (l.kind === 'tcp' || l.kind === 'udpcl') && at.some((p) => l.label.endsWith(`127.0.0.1:${p}`)))
/** The connections to the simulator. */
export const simulated = () => linksOn(...ports, ...running)

function took(status: SitlStatus, before: readonly Printed[]): void {
  // a vehicle is also reached 2 and 3 after its first port (its SERIAL1 and SERIAL2)
  for (const i of status.instances ?? []) for (const p of [i.port, i.port + 2, i.port + 3, i.radio]) if (p !== undefined) running.add(p)
  useSitl.setState({ status, printed: added(before, status.printed) })
}
services.on('sitl', (status) => {
  const s = useSitl.getState()
  took(status, status.run === s.status.run ? s.printed : [])
})
services.onAttach(() => void services.call('sitl.status', {}).then((status) => took(status, []), () => undefined))

async function join(port: number, label: string, getParams: boolean, kind: 'tcp' | 'udpcl' = 'tcp'): Promise<boolean> {
  ports.add(port)
  // the address and the port the person chose last stay theirs
  const kept = ['TCP_host', 'TCP_port', 'UDP_host', 'UDP_port', 'comport'].map((k) => [k, readSetting(k, '')] as const)
  const connected = connect({ kind, host: '127.0.0.1', port }, label, { getParams })
  for (const [k, v] of kept) writeSetting(k, v === '' ? null : v)
  return connected
}

async function run(what: string, swarm: boolean, start: (o: { signal: AbortSignal; onProgress(p: { percent: number; text: string }): void }) => Promise<() => Promise<void>>): Promise<void> {
  if (useSitl.getState().starting) return
  const abort = new AbortController()
  const show = (percent: number, text: string) => useSitl.setState({ starting: { what, swarm, percent, text, cancel: () => abort.abort() } })
  show(-1, 'Starting')
  let go: (() => Promise<void>) | undefined
  try {
    // the one that runs ends with the next: its vehicles would be taken for the new ones
    await leave()
    go = await start({ signal: abort.signal, onProgress: (p) => show(p.percent, p.text) })
  } catch (e) {
    if (!abort.signal.aborted) void showMessage('Error', `Failed to download and start sitl\n${e instanceof Error ? e.message : String(e)}`)
  } finally {
    useSitl.setState({ starting: undefined })
  }
  await go?.()
}
async function leave(): Promise<void> {
  heard = false
  await Promise.all(simulated().map((l) => disconnect(l.id)))
  ports.clear()
  running.clear()
}

/** Whether a vehicle was heard on a link to the simulator that runs. */
let heard = false
/**
 * Once every link this window opened to it was disconnected after a vehicle was heard on one, it is stopped as Stop does. A connect that fails leaves
 * it running, and so does a link that is lost: a vehicle that reboots drops its own, which TP opens again by itself and a person
 * does here. TP SITL.Layout.cs WatchLinks.
 */
useLinks.subscribe(() => {
  if (ports.size === 0 || useSitl.getState().starting) return
  const links = linksOn(...ports)
  if (links.some((l) => l.vehicles.length > 0)) heard = true
  else if (heard && links.length === 0) void stopSitl()
})

/** The wind once the parameters are in, whatever the vehicle saved: defaults give way to those. TP SITL.Layout.cs SetWind. */
async function setWind(wind: Wind): Promise<void> {
  const vehicle = simulated().flatMap((l) => l.vehicles)[0]
  if (vehicle === undefined) return
  const now = (name: string) => readParam(name, vehicle)?.value
  for (let i = 0; i < 120 && useVehicles.getState().vehicles[vehicle] && now('SIM_WIND_SPD') === undefined; i++) await sleep(500)
  for (const [name, value] of [['SIM_WIND_SPD', wind.speed], ['SIM_WIND_DIR', wind.direction], ['SIM_WIND_TURB', wind.turbulence]] as const)
    if (now(name) !== undefined && now(name) !== value) await writeParam(name, value, { vehicle, quiet: true })
}

/** How many times faster than a clock one starts that is to be ready soon: it has found where it is in a few seconds, and not in half a minute. */
const FAST = 10
/** The longest it stays that fast, in ms once it is connected: what may not be armed for another reason is slowed down all the same. */
const FAST_MS = 15_000
/** the run whose speed a person chose: that is not changed for them */
let chosen = -1
/** The speed of what runs, by ArduPilot's SIM_SPEEDUP, which it follows as it flies: every vehicle's, as a swarm keeps together. */
export async function setSpeed(speedup: number): Promise<void> {
  chosen = useSitl.getState().status.run
  const all = simulated().flatMap((l) => l.vehicles).filter((v) => readParam('SIM_SPEEDUP', v) !== undefined)
  await Promise.all(all.map((vehicle) => writeParam('SIM_SPEEDUP', speedup, { vehicle, quiet: true })))
}
/** Its speed once it may be armed. Whoever connects to it, and whenever. */
async function slowDown(speedup: number): Promise<void> {
  const run = useSitl.getState().status.run
  let since: number | undefined
  for (; ; await sleep(250)) {
    const { status } = useSitl.getState()
    if (!status.running || status.run !== run || chosen === run) return
    const vehicle = simulated().flatMap((l) => l.vehicles)[0]
    if (vehicle === undefined) continue
    since ??= Date.now()
    if (readField<boolean>('prearmstatus', vehicle) !== true && Date.now() - since < FAST_MS) continue
    const [set] = await link.call('params.write', { vehicle, values: [{ name: 'SIM_SPEEDUP', value: speedup }] }).catch(() => [])
    if (set?.ok) return
  }
}

/** `show`: the FLY screen once it runs, as the SITL screen's Start does; a plugin that starts one leaves the person where they are. */
export const startVehicle = (name: string, o: StartOptions, show = true): Promise<void> => run(name, false, async (call) => {
  const { home: { lat, lng, heading }, fast, ...rest } = o, hurried = fast && o.speedup < FAST
  const alt = await services.call('sitl.homeAltitude', { lat, lng }, { signal: call.signal })
  const { port, radio } = await services.call('sitl.start', { ...rest, ...(hurried && { speedup: FAST }), lat, lng, alt, heading }, call)
  return async () => {
    if (hurried) void slowDown(o.speedup)
    if (show) navigate('fly')
    // a transmitter answers who speaks to it, which a link that only listens doesn't
    const through = radio !== undefined && !useConnectOptions.getState().readOnly
    if (await (through ? join(radio, 'SITL', true, 'udpcl') : join(port, 'SITL', true))) void setWind(o.wind)
  }
})
export const startSwarm = (name: string, o: { vehicle: SitlVehicle; count: number; spacing: number; oneLink: boolean; home: Home; release: Release; wind: Wind; logging: boolean; camera: CameraAtStart }): Promise<void> => run(name, true, async (call) => {
  const { home, ...rest } = o
  const started = await services.call('sitl.startSwarm', { ...rest, ...home }, call)
  return async () => {
    navigate('fly')
    // the parameters of so many follow in the background
    for (const [i, port] of started.ports.entries()) if (!(await join(port, o.oneLink ? 'SITL swarm' : `SITL ${i + 1}`, false))) break
    for (const l of simulated()) loadInBackground(l.id)
  }
})
export async function stopSitl(): Promise<void> {
  useSitl.getState().starting?.cancel()
  await leave()
  await services.call('sitl.stop', {}).catch((e: unknown) => showMessage('Error', `The simulator was not stopped\n${String(e)}`))
  // it said its ports until it had ended
  running.clear()
}

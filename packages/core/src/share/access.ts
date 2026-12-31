/**
 * What a joined phone or tablet may ask of the laptop's link host. Only what is listed is let through, by the laptop: files, firmware,
 * settings, scripts, programs, SSH and the links themselves never are, with or without control. spec/docs/13-mobile.md, "With the laptop"
 */
import type { linkMethods, LinkEvents } from '../api/link.ts'
import type { OutputId } from '../api/outputs.ts'
import { MAV_CMD, REBOOT_SHUTDOWN_ACTION } from '../mavlink/generated/enums.ts'
import type { Client, Port } from '../rpc/index.ts'
import type { Role } from './session.ts'

type Name = keyof typeof linkMethods
const SCRIPT = 'the script', MIRROR = 'MAVLink Mirror'
/** Reads what the laptop knows already: nothing goes to the aircraft. */
const VIEW: ReadonlySet<string> = new Set<Name>(['link.list', 'vehicle.list', 'vehicle.state', 'vehicle.messages', 'vehicle.modes', 'params.list', 'params.counts', 'mission.items', 'inspector.rates', 'inspector.last', 'inspector.watch', 'camera.view', 'map3d.vehicles', 'ais.vessels'])
const CONTROL: ReadonlySet<string> = new Set<Name>([
  'vehicle.command', 'vehicle.commandInt', 'vehicle.arm', 'vehicle.setMode', 'vehicle.setWPCurrent', 'vehicle.guided', 'vehicle.setAlt', 'vehicle.reboot', 'vehicle.setOrigin', 'vehicle.triggerCamera', 'vehicle.getHome',
  'params.refresh', 'params.read', 'params.write', 'params.writeByName', 'mission.read', 'mission.write', 'mission.clear', 'plan.read', 'plan.write',
  'camera.act', 'camera.zoom', 'camera.rates', 'camera.lookAt', 'camera.roiAt', 'camera.track', 'camera.imagePoint', 'camera.wake',
])
/** The device's own business, which the laptop has settings of its own for: answered, and nothing is done. */
const OWN: Readonly<Record<string, unknown>> = {
  'share.dashboard': undefined, 'vehicle.select': undefined, 'host.configure': undefined, 'connect.configure': undefined, 'speech.configure': undefined, 'warnings.configure': undefined, 'warnings.colors': { colors: {} }, 'traffic.configure': undefined,
  'traffic.center': undefined, 'web.configure': undefined, 'remoteid.identity': undefined, 'signing.load': undefined, 'ports.list': [], 'output.states': [], 'cot.objects': [], 'connect.network': [], 'mirror.keep': undefined, 'plan.places': undefined, 'plan.take': undefined, 'state.customFields': {}, 'scripts.state': { run: null, output: '' },
} satisfies Partial<Record<Name, unknown>>
const EVENTS: ReadonlySet<string> = new Set<keyof LinkEvents>(['link', 'linkRemoved', 'vehicle', 'vehicleRemoved', 'fast', 'state', 'message', 'params', 'mission', 'watched', 'camera', 'map3d', 'ais'])

export type Answer = { pass: true } | { say: unknown } | { refuse: string }
/** Commands that write the autopilot's firmware, or stop it in its bootloader. */
function firmware(method: string, params: unknown): boolean {
  const p = (typeof params === 'object' && params !== null ? params : {}) as Record<string, unknown>
  if (method === 'vehicle.reboot') return p['bootloader'] === true
  if (method !== 'vehicle.command' && method !== 'vehicle.commandInt') return false
  const list = Array.isArray(p['params']) ? (p['params'] as unknown[]) : [p['p1'], p['param1']]
  if (p['command'] === MAV_CMD.PREFLIGHT_REBOOT_SHUTDOWN)
    // 42, 24, 71 and 99 start the ROM's bootloader, and 93 hangs it: ArduPilot GCS_Common.cpp, handle_preflight_reboot
    return list.some((x) => x === REBOOT_SHUTDOWN_ACTION.REBOOT_TO_BOOTLOADER || x === REBOOT_SHUTDOWN_ACTION.REBOOT_TO_ROM_BOOTLOADER || x === 42)
  return p['command'] === MAV_CMD.FLASH_BOOTLOADER
}
export function answerTo(role: Role, controller: string, method: string, params: unknown): Answer {
  if (Object.hasOwn(OWN, method)) return { say: OWN[method] }
  if (VIEW.has(method)) return { pass: true }
  if (!CONTROL.has(method) || firmware(method, params)) return { refuse: 'This is done on the computer.' }
  return role === 'control' ? { pass: true } : { refuse: `${controller} has control. Ask for control first.` }
}

/** The rpc between a window and the link host, with each request looked at before it gets there. */
export function gated(port: Port, ask: (method: string, params: unknown) => Answer, events?: ReadonlySet<string>): Port {
  return {
    postMessage(m, transfer) {
      const { t, e } = m as { t: string; e: unknown }
      if (events && t === 'evt' && !events.has(e as string)) return
      port.postMessage(m, transfer)
    },
    onMessage: (cb) => port.onMessage((raw) => {
      const m = raw as { t?: unknown; id: number; m: string; p: unknown }
      if (typeof raw !== 'object' || raw === null || m.t !== 'req') return m?.t === 'cancel' ? cb(raw) : undefined
      const a = ask(String(m.m), m.p)
      if ('pass' in a) cb(raw)
      else if ('say' in a) port.postMessage({ t: 'res', id: m.id, r: a.say })
      else port.postMessage({ t: 'err', id: m.id, e: { name: 'Error', message: a.refuse } })
    }),
  }
}
export const forDevice = (port: Port, state: () => { role: Role; controller: string }): Port => gated(port, (m, p) => answerTo(state().role, state().controller, m, p), EVENTS)
/**
 * What the laptop's own windows may still ask while a device has control: what stops something, what reads, what an aircraft goes by and is no
 * order (corrections, traffic, the time, who flies it), and what never leaves the laptop. Anything else waits, also a method that is added and
 * not listed here.
 */
const LAPTOP: ReadonlySet<string> = new Set<Name>([
  ...['link.list', 'link.connect', 'link.disconnect', 'link.setProtocol', 'ports.list', 'connect.configure', 'connect.scan', 'connect.network', 'radio.open', 'radio.data', 'radio.closed', 'host.configure'] as const,
  ...['vehicle.list', 'vehicle.state', 'vehicle.messages', 'vehicle.modes', 'vehicle.select', 'vehicle.sendSystemTime', 'state.customFields', 'map3d.vehicles', 'ais.vessels', 'inspector.rates', 'inspector.watch', 'inspector.last'] as const,
  ...['share.state', 'share.start', 'share.stop', 'share.remove', 'share.handOver', 'share.refuse', 'share.dashboard', 'share.takeBack', 'web.configure', 'web.state', 'web.image', 'web.plan', 'web.georef'] as const,
  // what stops, and what a running one is told: none runs while a device has control
  ...['motor.stop', 'outputs.stop', 'compassmot.finish', 'scripts.abort', 'rtk.stop', 'output.stop', 'mirror.remove', 'dronecan.disconnect', 'dronecan.gpsStop', 'joystick.change', 'joystick.reading', 'output.set'] as const,
  // reads
  ...['params.list', 'params.counts', 'mission.items', 'plan.take', 'plan.places', 'ftp.list', 'ftp.read', 'ftp.download', 'ftp.crc', 'dataflash.list', 'dataflash.download', 'dataflash.stream', 'compass.state', 'transponder.ask'] as const,
  ...['sik.load', 'sik.identify', 'sik.signal', 'terminal.open', 'esp8266.read', 'osd.slots', 'camera.view', 'camera.about', 'camera.definition', 'camera.settings', 'dronecan.status', 'dronecan.adapters', 'dronecan.params', 'dronecan.files', 'dronecan.readFile', 'dronecan.inspect'] as const,
  // what it goes by. An emergency is told at once, whoever has control
  ...['rc.rate', 'rtk.status', 'rtk.start', 'rtk.survey', 'rtk.usePosition', 'rtk.septentrio', 'rtk.clearMessages', 'rtk.positions', 'rtk.savePositions', 'traffic.configure', 'traffic.center', 'traffic.state'] as const,
  ...['remoteid.identity', 'remoteid.gps', 'remoteid.emergency', 'remoteid.state', 'remoteid.lines'] as const,
  // the laptop's own. vehicle.note: a line in its list of the vehicle's messages, of which nothing is sent
  ...['vehicle.note', 'playback.open', 'playback.set', 'speech.configure', 'speech.preview', 'speech.traffic', 'warnings.configure', 'warnings.colors', 'scripts.state', 'scripts.read', 'scripts.save', 'bluetooth.program', 'tfr.notices', 'nofly.zones', 'airports.near'] as const,
  ...['mirror.add', 'mirror.keep', 'mirror.state', 'mirror.clearLog', 'output.states', 'output.adapters', 'cot.objects', 'cot.share', 'cot.listen', 'signing.load', 'signing.add', 'signing.remove', 'signing.setAside', 'signing.import', 'tracker.start', 'tracker.trim', 'tracker.find', 'tracker.stop', 'tracker.state'] as const,
  ...['dowding.verify', 'dowding.start', 'dowding.stop', 'dowding.state', 'dowding.trackerConnect', 'dowding.trackerStop', 'dowding.trackerHome', 'dowding.cotStart', 'dowding.cotStop'] as const,
])
/** Whether it may command an aircraft, or write to one. A Mirror that only listens does not, and one that is kept waits while a device has control (outputs/src/mirror.ts). */
export const commands = (method: string, params: unknown): boolean => !LAPTOP.has(method) || (method === 'mirror.add' && (params as { write?: unknown } | undefined)?.write === true)
/** Those that go on commanding the aircraft until they are ended: it isn't handed over meanwhile. */
const RUNS: Readonly<Record<string, string>> = {
  'joystick.run': 'the joystick', 'swarm.run': 'the swarm', 'scripts.run': SCRIPT, 'passthrough.run': 'the passthrough', 'outputs.drive': 'the output test', 'accel.calibrate': 'the calibration', 'compass.live': 'the calibration',
  'compassmot.run': 'the CompassMot test', 'px4flow.focus': 'the PX4Flow focus',
} satisfies Partial<Record<Name, string>>
const OUTPUTS: Readonly<Partial<Record<OutputId, string>>> = { followme: 'Follow Me', movingbase: 'Moving Base', proxy: 'Support Proxy' }
function commanding(method: string, params: unknown): string | undefined {
  if (Object.hasOwn(RUNS, method)) return RUNS[method]
  const p = params as { id?: OutputId; write?: boolean } | undefined
  return method === 'output.start' && p?.id ? OUTPUTS[p.id] : method === 'mirror.add' && p?.write ? MIRROR : undefined
}
/** What of the laptop's own commands the aircraft now, by its call. */
export type Running = Map<unknown, string>
/** Notes in `running` what goes on in a window, as its calls start and end. What goes on after its call has ended, `stillRuns` says. */
export function watchRuns(port: Port, running: Running): Port {
  const mine = new Map<number, object>()
  return {
    postMessage(m, transfer) {
      const { t, id } = m as { t: string; id: number }
      if (t === 'res' || t === 'err') {
        running.delete(mine.get(id))
        mine.delete(id)
      }
      port.postMessage(m, transfer)
    },
    onMessage: (cb) => port.onMessage((raw) => {
      const { t, id, m, p } = raw as { t: string; id: number; m: string; p: unknown }
      const what = t === 'req' ? commanding(m, p) : undefined
      if (what !== undefined) {
        const key = {}
        mine.set(id, key)
        running.set(key, what)
      }
      cb(raw)
    }),
  }
}
/** A script, an output or a Mirror that was started, and goes on by itself. */
export async function stillRuns(host: Client<typeof linkMethods, LinkEvents>): Promise<string | undefined> {
  const [{ run }, outputs, { links }] = await Promise.all([host.call('scripts.state', {}), host.call('output.states', {}), host.call('mirror.state', {})])
  if (run?.outcome === 'running') return SCRIPT
  return outputs.flatMap((o) => (o.running && OUTPUTS[o.id]) || []).at(0) ?? (links.some((l) => l.write) ? MIRROR : undefined)
}
/** The laptop's own windows, while a device has control: what would command the aircraft waits until it is taken back. */
export const forLaptop = (port: Port, controller: () => string | undefined): Port => gated(port, (m, p) => {
  const who = controller()
  return who !== undefined && commands(m, p) ? { refuse: `${who} has control. Take it back in Connection first.` } : { pass: true }
})

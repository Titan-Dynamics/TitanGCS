/**
 * What a plugin asks of the app, by the names of plugins/src/host.ts CALLS, which has the permission each needs: a call is one
 * line there and one function here. TP Plugin.cs PluginHost.
 */
import type { CommandResult } from '@tgcs/core/api/link.ts'
import type { PluginLog } from '@tgcs/core/api/plugins.ts'
import { severities, type FetchOptions, type LogFile, type MissionItem, type Severity, type SitlStart, type SitlState } from '@tgcs/plugins'
import type { CallName, PluginFile } from '@tgcs/plugins/host.ts'
import type { Callback } from '@tgcs/plugins/protocol.ts'
import { confirm, prompt, showMessage } from '../components/dialogs.tsx'
import { toast } from '../components/toasts.ts'
import { say } from '../speech/speaker.ts'
import { addressSource } from '@tgcs/core/camera/stream.ts'
import type { TransportSpec } from '@tgcs/core/api/link.ts'
import { desktop, link, services } from '../stores/clients.ts'
import { readSetting, writeSetting } from '../stores/settings.ts'
import { readParam, useLinks, useVehicles } from '../stores/vehicles.ts'

const keyOf = (key: unknown): string => {
  const k = typeof key === 'string' ? key : useVehicles.getState().selected
  if (k === undefined) throw new Error('No vehicle is connected')
  return k
}
const owned = (f: PluginFile, key: unknown): string => {
  const k = String(key)
  return f.manifest.settings.includes(k) ? k : `plugin_${f.id}_${k}`
}
/** The simulator as the SITL screen has it: its Start, with what that screen would start where the plugin names nothing. */
async function sitlState(): Promise<SitlState> {
  const { simulated, useSitl } = await import('../sitl/run.ts')
  const { status, starting } = useSitl.getState()
  return { running: status.running, starting: starting !== undefined, vehicle: status.vehicle, model: status.model, connected: simulated().some((l) => l.vehicles.length > 0) }
}
const SITL_VEHICLES = { copter: 'Copter', plane: 'Plane', rover: 'Rover', sub: 'Sub' } as const
async function sitlStart(o: SitlStart, signal: AbortSignal): Promise<SitlState> {
  const [{ releases, STABLE, startVehicle, useSitl }, { cameraAtStart }, { firstPlace }] = await Promise.all([import('../sitl/run.ts'), import('../sitl/CameraCard.tsx'), import('../sitl/locations.ts')])
  if (!Object.hasOwn(SITL_VEHICLES, o?.vehicle)) throw new Error('sitl.start takes a vehicle: copter, plane, rover or sub')
  if (useSitl.getState().starting) throw new Error('The simulator is already starting')
  const { lat = firstPlace.Lat, lng = firstPlace.Lng, heading = o.home ? 0 : firstPlace.Heading } = o.home ?? {}
  if (![lat, lng, heading].every(Number.isFinite) || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error('sitl.start: home is a latitude and a longitude in degrees')
  const run = useSitl.getState().status.run
  await startVehicle(SITL_VEHICLES[o.vehicle], {
    vehicle: o.vehicle, model: typeof o.model === 'string' ? o.model.trim() : '', home: { lat, lng, heading }, speedup: Math.min(100, Math.max(1, Number(o.speedup) || 1)), fast: readSetting('SITL_FastInitialize', true), wipe: o.wipe === true, extra: '',
    release: (releases[readSetting('sitl_download_version', STABLE)] ?? releases[STABLE]!)[0], wind: { speed: 0, direction: 0, turbulence: 0 }, logging: readSetting('SITL_Logging', true), camera: cameraAtStart(), radio: undefined,
  }, false)
  // a start that failed was told to the person in a window, and nothing runs
  if (!useSitl.getState().status.running || useSitl.getState().status.run === run) throw new Error('The simulator did not start')
  for (let i = 0; i < 240 && !signal.aborted && useSitl.getState().status.running && !(await sitlState()).connected; i++) await new Promise((r) => setTimeout(r, 500))
  return sitlState()
}
async function onPlan() {
  const { editor } = await import('../plan/context.ts')
  if (editor.type !== 0) throw new Error('The PLAN screen shows the fence or the rally points, not the mission')
  return editor
}

// ---- logs: a plugin has their names, and the ones it opened

const logPaths = new Map<string, string>()
const opened = new Map<string, Set<string>>()
async function listLogs(): Promise<LogFile[]> {
  const logs: PluginLog[] = await services.call('plugins.logs', {})
  logPaths.clear()
  for (const l of logs) logPaths.set(l.name, l.path)
  return logs.map(({ name, size, modified }) => ({ name, size, modified }))
}
const mine = (f: PluginFile, id: unknown): string => {
  if (typeof id !== 'string' || !opened.get(f.id)?.has(id)) throw new Error('That log is not open')
  return id
}
function closeLogs(plugin: string): void {
  for (const id of opened.get(plugin) ?? []) void services.call('logs.close', { id }).catch(() => undefined)
  opened.delete(plugin)
}

// ---- its WebSockets: the services hold them (the page's content policy lets none out), and say what each one said
const sockets = new Map<string, { plugin: string; tell: (e: unknown) => void }>()
const closing = new Set<string>()
let socketCount = 0, listening = false
function listen(): void {
  if (listening) return
  listening = true
  services.on('pluginSocket', (e) => {
    const s = sockets.get(e.id)
    if (!s) return
    if (e.type === 'close') sockets.delete(e.id)
    s.tell(e)
  })
}
const socketOf = (f: PluginFile, id: unknown): string => {
  if (sockets.get(String(id))?.plugin !== f.id) throw new Error('The connection is closed')
  return String(id)
}
function closeSockets(plugin: string): void {
  for (const [id, s] of sockets) if (s.plugin === plugin) { sockets.delete(id); void services.call('plugins.socketClose', { id }).catch(() => undefined) }
}

/** What speech-to-text takes */
const RATE = 16000, LONGEST = 120_000
interface Held { plugin: string; stream: MediaStream; recorder: MediaRecorder; parts: Blob[]; ended: Promise<void>; timer: ReturnType<typeof setTimeout> }
const recordings = new Map<string, Held>()
let recordingCount = 0
/** The microphone is let go, whatever becomes of what was heard. */
function endRecording(id: string): Held | undefined {
  const r = recordings.get(id)
  if (!r) return undefined
  recordings.delete(id)
  clearTimeout(r.timer)
  if (r.recorder.state !== 'inactive') r.recorder.stop()
  for (const t of r.stream.getTracks()) t.stop()
  return r
}
/** What was recorded as one channel at 16 kHz: decoded, mixed down and brought to that rate by the browser. */
async function samplesOf(parts: Blob[]): Promise<Float32Array> {
  const bytes = await new Blob(parts).arrayBuffer()
  if (!bytes.byteLength) return new Float32Array()
  const decoder = new AudioContext()
  try {
    const heard = await decoder.decodeAudioData(bytes)
    const to = new OfflineAudioContext(1, Math.max(1, Math.ceil(heard.duration * RATE)), RATE), from = to.createBufferSource()
    from.buffer = heard
    from.connect(to.destination)
    from.start()
    return (await to.startRendering()).getChannelData(0).slice()
  } finally {
    void decoder.close()
  }
}
// ---- what a plugin offers: a vehicle at an address, a video stream. Each is the plugin's until it takes it back or stops

interface Offered { plugin: string; withdraw(): Promise<void> }
const offers = new Map<string, Offered>()
const leaving = new Set<string>()
let offerCount = 0
function offered(file: PluginFile, signal: AbortSignal, withdraw: () => Promise<void>): string {
  const id = `${file.id}:${++offerCount}`
  offers.set(id, { plugin: file.id, withdraw })
  if (!leaving.has(file.id)) {
    leaving.add(file.id)
    signal.addEventListener('abort', () => {
      leaving.delete(file.id)
      for (const [k, o] of offers) if (o.plugin === file.id) { offers.delete(k); void o.withdraw().catch(() => undefined) }
    }, { once: true })
  }
  return id
}
/** `udp://host:port` and `tcp://host:port`, as a link to it. */
export function linkOf(url: unknown): { transport: TransportSpec; at: string } {
  const m = /^(udp|tcp):\/\/([A-Za-z0-9_.-]+|\[[0-9A-Fa-f:]+\]):(\d{1,5})\/?$/.exec(String(url).trim()), port = Number(m?.[3])
  if (!m || port < 1 || port > 65_535) throw new Error('A link is offered as udp://host:port or tcp://host:port')
  return { transport: { kind: m[1] === 'udp' ? 'udpcl' : 'tcp', host: m[2]!, port }, at: `${m[2]!}:${port}` }
}
const linksAt = (kind: string, at: string) => Object.values(useLinks.getState().links).filter((l) => l.kind === kind && l.label.endsWith(at))

export interface CallContext { file: PluginFile; /** the plugin was turned off or ended */ signal: AbortSignal; /** calls a function the plugin gave, in its worker */ tell(cb: Callback, ...args: unknown[]): void }
// any: the arguments a plugin sent, which the schemas of the link host and the services check
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const calls: Record<CallName, (c: CallContext, ...a: any[]) => unknown> = {
  send: (_, name: string, fields: Record<string, unknown>, v) => link.call('vehicle.sendMessage', { vehicle: keyOf(v), name, fields }),
  command: ({ signal }, command: number, params: number[], v): Promise<CommandResult> => link.call('vehicle.command', { vehicle: keyOf(v), command, params, requireAck: true }, { signal }),
  setMode: (_, mode: string, v) => link.call('vehicle.setMode', { vehicle: keyOf(v), mode }),
  arm: ({ signal }, arm: boolean, force: boolean, v) => link.call('vehicle.arm', { vehicle: keyOf(v), arm, force }, { signal }),
  flyTo: ({ signal }, at: { lat: number; lng: number }, alt: number, v) => link.call('vehicle.guided', { vehicle: keyOf(v), lat: at.lat, lng: at.lng, alt, frame: 3 }, { signal }),
  getParam: (_, name: string) => readParam(name)?.value,
  setParam: async ({ signal }, name: string, value: number) => {
    const [r] = await link.call('params.write', { vehicle: keyOf(undefined), values: [{ name, value }] }, { signal })
    if (!r?.ok) throw new Error(r?.error ?? `${name} was not written`)
  },
  planItems: async () => (await onPlan()).items(0),
  planAdd: async (_, items: MissionItem[], at?: number) => void (await onPlan()).addItems(items, at),
  planSet: async (_, items: MissionItem[]) => {
    const editor = await onPlan()
    editor.group(() => {
      editor.clear()
      editor.addItems(items)
    })
  },
  // once each: the link host does not try a mission again, and what the vehicle refuses is the error the plugin gets
  missionRead: ({ signal }, v) => link.call('mission.read', { vehicle: keyOf(v), type: 0 }, { signal }),
  missionWrite: ({ signal }, items: MissionItem[], v) => link.call('mission.write', { vehicle: keyOf(v), type: 0, items }, { signal }),
  sitlStatus: () => sitlState(),
  sitlStart: ({ signal }, o: SitlStart) => sitlStart(o, signal),
  sitlStop: async () => (await import('../sitl/run.ts')).stopSitl(),
  tak: async () => (await import('../map/tak.tsx')).takObjects(),
  pois: async () => (await import('../map/poi/store.ts')).pois().map((p) => ({ name: p.name, lat: p.lat, lng: p.lng })),
  elevation: ({ signal }, points: { lat: number; lng: number }[]) => {
    if (!Array.isArray(points) || points.length > 500 || !points.every((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng))) throw new Error('elevation takes up to 500 places, each a lat and a lng')
    return services.call('elevation.at', { points: points.map((p) => ({ lat: p.lat, lng: p.lng })) }, { signal })
  },
  logsList: listLogs,
  logsOpen: async ({ file, signal }, name: string) => {
    if (!logPaths.has(name)) await listLogs()
    const path = logPaths.get(name)
    if (path === undefined) throw new Error(`There is no log ${name}`)
    const { id, kind, count, start, end, types } = await services.call('logs.open', { path }, { signal })
    if (!opened.has(file.id)) signal.addEventListener('abort', () => { closeLogs(file.id) }, { once: true })
    opened.set(file.id, (opened.get(file.id) ?? new Set()).add(id))
    if (signal.aborted) closeLogs(file.id)
    return { id, kind, count, start, end, types: types.map((t) => ({ name: t.name, count: t.count, fields: t.fields.map((f) => f.name) })) }
  },
  logsRows: async ({ file, signal }, id, types: string[], from: number, count: number) => {
    const { total, rows, fields } = await services.call('logs.rows', { id: mine(file, id), types, from, count }, { signal })
    return { total, fields, rows: rows.map(({ timeMs, type, values }) => ({ timeMs, type, values })) }
  },
  logsClose: async ({ file }, id) => {
    await services.call('logs.close', { id: mine(file, id) })
    opened.get(file.id)?.delete(id as string)
  },
  fetch: ({ signal }, url: string, o: FetchOptions = {}) => services.call('plugins.fetch', {
    url, method: o.method ?? 'GET', headers: o.headers ?? {}, ...(o.body !== undefined && { body: o.body }),
    ...(o.timeout !== undefined && { timeout: Math.round(Math.min(300, Math.max(1, Number(o.timeout) || 30)) * 1000) }),
  }, { signal }),
  // the answer as it comes: its parts are told as a socket's messages are, under an id of the same kind
  fetchOpen: async ({ file, signal, tell }, url: string, o: FetchOptions = {}, cb: Callback) => {
    listen()
    const id = `${file.id}:${++socketCount}`
    sockets.set(id, { plugin: file.id, tell: (e) => { tell(cb, e) } })
    if (!closing.has(file.id)) {
      closing.add(file.id)
      signal.addEventListener('abort', () => { closing.delete(file.id); closeSockets(file.id) }, { once: true })
    }
    try {
      const a = await services.call('plugins.fetchOpen', {
        id, url: String(url), method: o.method ?? 'GET', headers: o.headers ?? {}, ...(o.body !== undefined && { body: o.body }),
        ...(o.timeout !== undefined && { timeout: Math.round(Math.min(300, Math.max(1, Number(o.timeout) || 30)) * 1000) }),
      }, { signal })
      if (signal.aborted) closeSockets(file.id)
      return { id, ...a }
    } catch (e) {
      sockets.delete(id)
      throw e
    }
  },
  socketOpen: async ({ file, signal, tell }, url: string, protocols: string[], cb: Callback) => {
    listen()
    const id = `${file.id}:${++socketCount}`
    sockets.set(id, { plugin: file.id, tell: (e) => { tell(cb, e) } })
    if (!closing.has(file.id)) {
      closing.add(file.id)
      signal.addEventListener('abort', () => { closing.delete(file.id); closeSockets(file.id) }, { once: true })
    }
    try {
      await services.call('plugins.socketOpen', { id, url: String(url), protocols: (protocols ?? []).map(String) }, { signal })
    } catch (e) {
      sockets.delete(id)
      throw e
    }
    if (signal.aborted) closeSockets(file.id)
    return id
  },
  audioStart: async ({ file, signal }) => {
    for (const [id, r] of recordings) if (r.plugin === file.id) endRecording(id)
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('There is no microphone to record from here')
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
    } catch (e) {
      throw new Error(e instanceof DOMException && e.name === 'NotFoundError' ? 'No microphone was found' : 'The microphone is not allowed: allow TitanGCS to use it in the system’s privacy settings', { cause: e })
    }
    if (signal.aborted) { for (const t of stream.getTracks()) t.stop(); throw new Error('The plugin was stopped') }
    const id = `${file.id}:${++recordingCount}`, recorder = new MediaRecorder(stream), parts: Blob[] = []
    recorder.ondataavailable = (e) => { if (e.data.size) parts.push(e.data) }
    const ended = new Promise<void>((done) => { recorder.onstop = () => { done() } })
    // the longest: the microphone is let go, and what was heard waits for `stop`
    const timer = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); for (const t of stream.getTracks()) t.stop() }, LONGEST)
    recordings.set(id, { plugin: file.id, stream, recorder, parts, ended, timer })
    signal.addEventListener('abort', () => { endRecording(id) }, { once: true })
    recorder.start()
    return id
  },
  audioStop: async ({ file }, id: string) => {
    if (recordings.get(String(id))?.plugin !== file.id) throw new Error('The recording is over')
    const r = endRecording(String(id))!
    await r.ended
    return samplesOf(r.parts)
  },
  audioCancel: ({ file }, id: string) => { if (recordings.get(String(id))?.plugin === file.id) endRecording(String(id)) },
  socketSend: ({ file }, id: string, data: string | Uint8Array) => services.call('plugins.socketSend', { id: socketOf(file, id), ...(typeof data === 'string' ? { text: data } : { bytes: new Uint8Array(data) }) }),
  socketClose: ({ file }, id: string) => services.call('plugins.socketClose', { id: socketOf(file, id) }),
  nativeSend: ({ file }, data: unknown) => desktop.call('plugins.nativeSend', { id: file.id, data }),
  nativeFolder: ({ file }) => desktop.call('plugins.openData', { id: file.id }),
  // as the simulator's Start joins it (sitl/run.ts): the address the person chose last stays theirs, and a vehicle that is connected is not left
  linkOffer: async ({ file, signal }, o: { name?: unknown; url?: unknown; getParams?: unknown }) => {
    const { transport, at } = linkOf(o?.url), name = String(o?.name ?? '').trim().slice(0, 60) || file.manifest.name
    const [{ connect, disconnect, useConnects }, { offerLink }] = await Promise.all([import('../stores/connect.ts'), import('../connection/offered.ts')])
    const getParams = o?.getParams !== false
    let back = (): void => undefined
    const id = offered(file, signal, async () => { back(); await Promise.all(linksAt(transport.kind, at).filter((l) => l.state !== 'closed').map((l) => disconnect(l.id))) })
    // it stays among the endpoints: a link to it that the person closed is opened again from there
    back = offerLink({ id, name, transport, at, getParams })
    const busy = useConnects.getState().list.length > 0 || Object.values(useLinks.getState().links).some((l) => l.state === 'open' || l.state === 'connecting')
    if (busy) return { id, connected: false }
    const kept = ['TCP_host', 'TCP_port', 'UDP_host', 'UDP_port', 'comport'].map((k) => [k, readSetting(k, '')] as const)
    const connected = connect(transport, name, { getParams })
    for (const [k, v] of kept) writeSetting(k, v === '' ? null : v)
    return { id, connected: await connected }
  },
  videoOffer: async ({ file, signal }, o: { name?: unknown; url?: unknown }) => {
    const source = addressSource(String(o?.url ?? '')), name = String(o?.name ?? '').trim().slice(0, 60) || file.manifest.name
    if (!source || source.kind === 'device' || source.kind === 'pipeline') throw new Error('A video is offered by its address, as rtsp://host:port/path')
    // a stream known by name, which begins by itself once it is there and nothing else plays: as the simulator's does
    const [{ offerStream }, { stopVideo, useVideo }] = await Promise.all([import('../video/presets.ts'), import('../video/store.ts')])
    const same = JSON.stringify(source), back = offerStream({ label: name, url: String(o.url) })
    // only this stream is stopped: the person may have chosen another since
    return { id: offered(file, signal, async () => { back(); if (JSON.stringify(useVideo.getState().hud.source) === same) await stopVideo('hud') }) }
  },
  offerWithdraw: async ({ file }, id: string) => {
    const o = offers.get(String(id))
    if (o?.plugin !== file.id) return
    offers.delete(String(id))
    await o.withdraw()
  },
  getSetting: ({ file: f }, key) => {
    const v = readSetting(owned(f, key), '\u0000')
    return v === '\u0000' ? undefined : v
  },
  setSetting: ({ file: f }, key, value: string | null) => { writeSetting(owned(f, key), value) },
  message: (_, title: string, text: string) => showMessage(title, text),
  confirm: (_, title: string, text: string, action: string) => confirm({ title, text, action }),
  prompt: (_, title: string, label: string, value = '') => prompt({ title, label, value }),
  toast: (_, title: string, text?: string, tone?: 'good' | 'caution' | 'bad') => { toast({ title, ...(text && { text }), ...(tone && { tone: tone === 'good' ? 'success' as const : tone === 'bad' ? 'error' as const : 'caution' as const }) }) },
  speak: (_, text: string) => { say(text, 'plugin') },
  notify: ({ file: f }, text: string, severity: Severity) => {
    const level = severities.indexOf(severity), vehicle = useVehicles.getState().selected, shown = `${f.manifest.name}: ${text}`.slice(0, 250)
    if (level < 0 || !text.trim()) throw new Error('notify takes a text and one of ' + severities.join(', '))
    // with no vehicle there is no list of messages to put it in
    if (vehicle === undefined) return void toast({ title: f.manifest.name, text, ...(level <= 4 && { tone: level <= 3 ? 'error' as const : 'caution' as const }) })
    return link.call('vehicle.note', { vehicle, severity: level, text: shown })
  },
}

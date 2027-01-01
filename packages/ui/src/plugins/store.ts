/** The plugins in the main window: which run, what they may do, what they added. TP PluginLoader.cs, MainV2.cs LoadPlugins. */
import { create } from 'zustand'
import type { PluginFolder } from '@tgcs/core/api/plugins.ts'
import type { VehicleInfo, WatchedMessage } from '@tgcs/core/api/link.ts'
import { PLUGIN, setOtherValues } from '@tgcs/core/dashboard/values.ts'
import { fieldInfo } from '@tgcs/core/state/field-info.ts'
import { unitMultiplier } from '@tgcs/core/util/units.ts'
import { API, manifest, type HudPart, type Manifest, type Permission, type VehicleRef } from '@tgcs/plugins'
import { PluginManager, type Contribution, type PluginFile, type PluginStatus, type PluginWorker } from '@tgcs/plugins/host.ts'
import type { Callback, FromPlugin } from '@tgcs/plugins/protocol.ts'
import { desktop, link, services } from '../stores/clients.ts'
import { onSettings, readSetting, writeSetting } from '../stores/settings.ts'
import { readUnits } from '../stores/units.ts'
import { onFields, readFields, useVehicles } from '../stores/vehicles.ts'
import { inBrowser } from '../stores/browser.ts'
import { inOwnWindow } from '../windows/registry.ts'
import { calls } from './calls.ts'
import { shareObjects } from './share.ts'

/** A callback as the store holds it: `{ $cb }` in place of each function of api.ts. */
export type Held<T> = T extends (...a: never[]) => unknown ? Callback : T extends readonly (infer X)[] ? Held<X>[] : T extends object ? { [K in keyof T]: Held<T[K]> } : T
interface Plugins { path: string; plugins: PluginStatus[]; broken: PluginFolder[]; contributions: Contribution[] }
export const usePlugins = create<Plugins>(() => ({ path: '', plugins: [], broken: [], contributions: [] }))
const NONE: Contribution[] = []
let byKind = new Map<string, Contribution[]>()
/** What the plugins added of one kind, as it is now. */
export const added = (kind: Contribution['kind']): Contribution[] => byKind.get(kind) ?? NONE
export const useAdded = (kind: Contribution['kind']): Contribution[] => usePlugins(() => added(kind))

// ---- which run. TP's DisabledPlugins; what a plugin may do is agreed to when it is first turned on

const DISABLED = 'DisabledPlugins', ALLOWED = 'PluginsAllowed'
const list = (key: string) => readSetting(key, '').split(';').filter(Boolean)
/** With what it may do: a plugin that asks for more later is asked about again. */
const agreed = (f: PluginFile): string => [f.id, ...[...f.manifest.permissions].sort(), ...[...f.manifest.settings].sort()].join(',')
export const isOn = (f: PluginFile): boolean => !list(DISABLED).includes(f.id.toLowerCase()) && list(ALLOWED).includes(agreed(f))
export function turn(f: PluginFile, on: boolean): void {
  const id = f.id.toLowerCase()
  const disabled = list(DISABLED).filter((d) => d !== id)
  if (!on) disabled.push(id)
  writeSetting(DISABLED, disabled.length ? disabled.join(';') : null)
  if (on) writeSetting(ALLOWED, [...list(ALLOWED).filter((a) => a.split(',')[0] !== f.id), agreed(f)].join(';'))
}

// ---- running them

function createWorker(f: PluginFile): PluginWorker {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: `plugin ${f.id}` })
  return {
    post: (m) => { worker.postMessage(m) },
    onMessage: (cb) => { worker.onmessage = (e: MessageEvent<FromPlugin>) => { cb(e.data) } },
    onError: (cb) => { worker.onerror = (e) => { cb(e.message || 'It could not be started') } },
    terminate: () => { worker.terminate() },
  }
}
const ref = (v: VehicleInfo): VehicleRef => ({ key: v.key, sysid: v.sysid, compid: v.compid, firmware: v.firmware })
let manager: PluginManager | undefined
const watches = new Map<string, { names: Set<string>; vehicles: string[] }>()
function watch(id: string, names: readonly string[]): void {
  const vehicles = names.length ? Object.keys(useVehicles.getState().vehicles) : []
  for (const v of watches.get(id)?.vehicles ?? []) if (!vehicles.includes(v)) void link.call('inspector.watch', { vehicle: v, names: [], watcher: `plugin:${id}:${v}`, hz: 1 }).catch(() => undefined)
  for (const v of vehicles) void link.call('inspector.watch', { vehicle: v, names: [...names], watcher: `plugin:${id}:${v}`, hz: 50 }).catch(console.error)
  if (names.length) watches.set(id, { names: new Set(names), vehicles })
  else watches.delete(id)
}

// ---- the dashboard's values and the pages of screens

/** A plugin's value as the dashboard's tiles keep it. */
export const valueName = (c: Pick<Contribution, 'plugin' | 'key'>): string => `${PLUGIN}${c.plugin}:${c.key}`
let readings = new Map<string, number>()
/** What a plugin last said its value is; undefined for none, and for a value that is no plugin's. */
export const usePluginReading = (name: string): number | undefined => usePlugins(() => readings.get(name))
function values(): void {
  const names = new Map((manager ? [...manager.status.values()] : []).map((p) => [p.id, p.manifest.name]))
  setOtherValues(added('value').map((c) => {
    const { label, unit, decimals } = c.value as { label: string; unit: string; decimals: number }
    return { name: valueName(c), label: String(label), group: names.get(c.plugin) ?? c.plugin, unit: String(unit), decimals: Math.max(0, Math.min(6, Math.trunc(Number(decimals)) || 0)) }
  }))
}
const patched = new Map<string, (patch: unknown) => void>()
/** The changes a plugin makes to the page of its screen while that is shown. */
const told = new Map<string, (data: unknown) => void>()
/** What a plugin says to the script of its page, while that page is shown. */
export function onTold(plugin: string, screen: string, cb: (data: unknown) => void): () => void {
  const key = `${plugin}:${screen}`
  told.set(key, cb)
  return () => { if (told.get(key) === cb) told.delete(key) }
}
export function onPatch(plugin: string, screen: string, cb: (patch: unknown) => void): () => void {
  const key = `${plugin}:${screen}`
  patched.set(key, cb)
  return () => { if (patched.get(key) === cb) patched.delete(key) }
}
export const press = (c: Pick<Contribution, 'plugin'>, cb: Callback | undefined, ...args: unknown[]): void => { manager?.press(c.plugin, cb, ...args) }

// The plugins run in the main window. The manager in a window of its own shows what that one says, and asks it to read the folder again.
const windows = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('tgcs:plugins')
const said = (): Pick<Plugins, 'path' | 'plugins' | 'broken'> => { const { path, plugins, broken } = usePlugins.getState(); return { path, plugins, broken } }
if (windows && inOwnWindow) {
  windows.onmessage = (e: MessageEvent<{ state?: Pick<Plugins, 'path' | 'plugins' | 'broken'> }>) => { if (e.data.state) usePlugins.setState(e.data.state) }
  windows.postMessage({ ask: 'state' })
}

let found: PluginFile[] = []
/** Reads the folder again, and starts what is new. */
export async function findPlugins(): Promise<void> {
  if (inOwnWindow) return void windows?.postMessage({ ask: 'find' })
  const { path, folders } = await services.call('plugins.list', {})
  const broken: PluginFolder[] = []
  const own: PluginFile[] = []
  for (const f of folders) {
    const read = manifest.safeParse(f.manifest)
    if (f.error !== undefined) broken.push(f)
    else if (!read.success) broken.push({ ...f, error: `plugin.json: ${read.error.issues.map((i) => `${i.path.join('.')} ${i.message}`.trim()).join('; ')}` })
    else if (read.data.api > API) broken.push({ ...f, error: `It is written for a later TitanGCS (plugin interface ${read.data.api}; this one has ${API})` })
    else if (/[;,]/.test(f.folder)) broken.push({ ...f, error: 'Another name is needed for its folder' })
    else own.push({ id: f.folder, main: new URL(`/plugins/${`${f.files ?? f.folder}/${read.data.main}`.split('/').map(encodeURIComponent).join('/')}`, location.href).href, manifest: read.data })
  }
  found = own
  usePlugins.setState({ path, broken })
  manager?.set(found, isOn)
}

/** Once, by the main window. */
export function startPlugins(): void {
  if (manager) return
  const changed = () => {
    const contributions = [...(manager?.contributions.values() ?? [])]
    const next = new Map<string, Contribution[]>()
    for (const c of contributions) next.set(c.kind, [...(next.get(c.kind) ?? []), c])
    // a kind nobody touched keeps its list, so what shows it does not render again
    for (const [k, l] of next) {
      const old = byKind.get(k)
      if (old?.length === l.length && old.every((c, i) => c === l[i])) next.set(k, old)
    }
    const defined = byKind.get('value') !== next.get('value')
    if (byKind.get('objects') !== next.get('objects')) shareObjects(next.get('objects') ?? [])
    byKind = next
    if (next.get('reading') !== readingList) {
      readingList = next.get('reading')
      readings = new Map((readingList ?? []).map((c) => [valueName(c), Number(c.value)]))
    }
    if (defined) values()
    usePlugins.setState({ plugins: [...(manager?.status.values() ?? [])], contributions })
  }
  let readingList: Contribution[] | undefined
  if (windows) {
    windows.onmessage = (e: MessageEvent<{ ask?: 'state' | 'find' }>) => {
      if (e.data.ask === 'find') void findPlugins().catch(console.error)
      else if (e.data.ask === 'state') windows.postMessage({ state: said() })
    }
    usePlugins.subscribe((s, old) => { if (s.plugins !== old.plugins || s.broken !== old.broken || s.path !== old.path) windows.postMessage({ state: said() }) })
  }
  manager = new PluginManager({
    createWorker, changed, watch, call: (file, method, args, signal) => calls[method]({ file, signal, tell: (cb, ...a) => { manager?.press(file.id, cb, ...a) } }, ...(args as never[])),
    patch: (plugin, screen, patch) => { patched.get(`${plugin}:${screen}`)?.(patch) },
    tell: (plugin, screen, data) => { told.get(`${plugin}:${screen}`)?.(data) },
    log: (id, text) => { console.info(`plugin ${id}:`, text) },
    // the main process runs it, as it does the app's own processes: there is none in a browser
    ...(!inBrowser && { native: {
      start: (file) => desktop.call('plugins.nativeStart', { id: file.id }),
      stop: (id) => { void desktop.call('plugins.nativeStop', { id }).catch(() => undefined) },
    } }),
  })
  desktop.on('pluginNative', (e) => {
    if (e.type === 'message') manager!.native(e.id, e.data)
    else if (e.type === 'log') manager!.nativeLog(e.id, e.text, e.error)
    else manager!.nativeEnded(e.id, e.code, e.error)
  })
  link.on('watched', (m: WatchedMessage) => {
    const v = useVehicles.getState().vehicles[m.key]
    if (v) for (const [id, w] of watches) if (w.names.has(m.name)) manager!.message(id, { t: 'message', name: m.name, vehicle: ref(v), time: m.time, data: m.data })
  })
  const toUnits = (values: Record<string, unknown>) => {
    const units = readUnits()
    return Object.fromEntries(Object.entries(values).map(([k, v]) => [k, typeof v === 'number' ? v * unitMultiplier(units, fieldInfo[k]?.unit ?? '') : v]).filter(([, v]) => typeof v !== 'function'))
  }
  let selected: string | undefined
  let keys = ''
  let sent: Readonly<Record<string, unknown>> = {}
  const vehicles = (again = false) => {
    const s = useVehicles.getState()
    const all = Object.values(s.vehicles)
    const now = s.selected === undefined ? undefined : s.vehicles[s.selected]
    manager!.setVehicles(now && ref(now), all.map(ref))
    if (now?.key !== selected) {
      selected = now?.key
      sent = selected === undefined ? {} : readFields(selected)
      manager!.setState(toUnits(sent), true)
    }
    const next = Object.keys(s.vehicles).join()
    if (next !== keys || again) for (const [id, w] of [...watches]) watch(id, [...w.names])
    keys = next
  }
  useVehicles.subscribe((s, old) => { if (s.vehicles !== old.vehicles || s.selected !== old.selected) vehicles() })
  // the store, not the link host's events: the first values of a vehicle come as an answer
  onFields(() => {
    const now = selected === undefined ? sent : readFields(selected)
    if (now === sent) return
    const changed = Object.fromEntries(Object.entries(now).filter(([k, v]) => sent[k] !== v))
    sent = now
    manager!.setState(toUnits(changed), false)
  })
  link.onAttach((restarted) => { if (restarted) vehicles(true) })
  let kept = readSetting(DISABLED, '') + '\n' + readSetting(ALLOWED, '')
  onSettings(() => {
    const now = readSetting(DISABLED, '') + '\n' + readSetting(ALLOWED, '')
    if (now !== kept) manager!.set(found, isOn)
    kept = now
  })
  manager.set(found, isOn)
  vehicles()
  findPlugins().catch((e: unknown) => { console.error('The plugins folder could not be read', e) })
}
export type { HudPart, Manifest, Permission, PluginStatus, Contribution }

// ---- the HUD

/** Laid over the HUD's own, in the order the plugins drew. */
export function paintPlugins(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  if (!manager?.pictures.size) return
  for (const p of manager.pictures.values()) ctx.drawImage(p, 0, 0, width, height)
}
export const askToPaint = (width: number, height: number): void => { manager?.paint(width, height, window.devicePixelRatio || 1) }

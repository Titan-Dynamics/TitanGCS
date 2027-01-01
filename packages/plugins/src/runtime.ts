/** The plugin's side: its host, its life and its loop. TP PluginLoader.cs and MainV2.cs PluginThread. */
import type { Control, FetchAnswer, MapMenuItem, MenuItem, Message, Off, OpenLog, PageEvent, Plugin, PluginHost, Screen, Socket, VehicleRef } from './api.ts'
import type { Callback, FromPlugin, Kind, ToPlugin } from './protocol.ts'

export interface Surroundings {
  post(m: FromPlugin, transfer?: Transferable[]): void
  /** the plugin's module */
  load(main: string): Promise<{ default?: Plugin }>
  /** nothing where there is none to draw on, as in the tests */
  canvas?(width: number, height: number): OffscreenCanvas
  /** given the host's way out once, to put in the place of the worker's own `fetch` and `WebSocket` */
  online?(net: PluginHost['net']): void
}
const textOf = (e: unknown): string => (e instanceof Error ? e.stack?.includes(e.message) ? e.stack : `${e.name}: ${e.message}` : String(e))

export function startRuntime({ post, load, canvas, online }: Surroundings): (m: ToPlugin) => void {
  let next = 1
  const callbacks = new Map<number, (...a: never[]) => unknown>()
  const owned = new Map<string, number[]>()
  const calls = new Map<number, { resolve(v: never): void; reject(e: Error): void }>()
  const subscriptions = new Set<{ names: ReadonlySet<string>; cb: (m: Message) => void }>()
  const vehicleListeners = new Set<(v: VehicleRef | undefined) => void>()
  const painters = new Set<Parameters<PluginHost['hud']['onPaint']>[0]>()
  const fromNative = new Set<(data: unknown) => void>()
  /** what the native part said before anything listened */
  let nativeWaiting: unknown[] = []
  const cs: Record<string, unknown> = {}
  let vehicle: VehicleRef | undefined
  let vehicles: VehicleRef[] = []
  let plugin: Plugin | undefined
  let stopped = false
  let timer: ReturnType<typeof setTimeout> | undefined

  let wanted = false
  const want = () => {
    if (wanted) return
    wanted = true
    post({ t: 'cs' })
  }
  const fail = (e: unknown, fatal = false) => { post({ t: 'error', text: textOf(e), fatal }) }
  /** Runs a function of the plugin; what goes wrong in it is told, and the plugin goes on, as in TP. */
  const guard = async (f: () => unknown): Promise<void> => {
    try {
      await f()
    } catch (e) {
      fail(e)
    }
  }
  /** the plugin's main file, beside which its other files are */
  let base = ''
  const call = <T>(method: string, ...args: unknown[]): Promise<T> => new Promise<T>((resolve, reject) => {
    const id = next++
    calls.set(id, { resolve, reject })
    post({ t: 'call', call: id, method, args })
  })
  /** Puts something into the interface. Its functions stay here, under numbers. */
  const set = (kind: Kind, key: string, value: unknown): void => {
    const at = `${kind}:${key}`
    const old = owned.get(at) ?? []
    const mine: number[] = []
    const strip = (v: unknown): unknown => {
      if (typeof v === 'function') {
        const id = next++
        callbacks.set(id, v as () => void)
        mine.push(id)
        return { $cb: id } satisfies Callback
      }
      if (Array.isArray(v)) return v.map(strip)
      if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, strip(x)]))
      return v
    }
    const sent = strip(value)
    if (value === undefined) owned.delete(at)
    else owned.set(at, mine)
    post({ t: 'set', kind, key, value: sent })
    // a press that is on its way still finds the function it was meant for
    if (old.length) setTimeout(() => { for (const id of old) callbacks.delete(id) }, 1000)
  }
  const add = (kind: Kind, key: string, value: unknown): Off => {
    set(kind, key, value)
    return () => { set(kind, key, undefined) }
  }
  /** A tab or a screen: controls, or a page of the plugin's own, under the key `kind:id`. */
  const surface = (kind: 'tab' | 'screen', id: string, value: object): Screen => {
    const listeners = new Set<(e: PageEvent) => void>(), heard = new Set<(data: unknown) => void>()
    const key = `${kind}:${id}`
    // what the page's script says comes the way a press does
    set(kind, id, { ...value, onEvent: (e: PageEvent & { message?: unknown }) => { if ((e.type as string) === 'message') { for (const cb of heard) void guard(() => { cb(e.message) }) } else for (const cb of listeners) void guard(() => { cb(e) }) } })
    return {
      set: (list: Control[]) => { set('panel', key, list) },
      page: (html, css = '', script) => {
        set('html', key, { html, css, ...(script !== undefined && { script: new URL(script, base).href }) })
      },
      send: (data) => { post({ t: 'tell', screen: key, data }) },
      onMessage: (cb) => {
        heard.add(cb)
        return () => { heard.delete(cb) }
      },
      update: (patch) => { post({ t: 'patch', screen: key, patch }) },
      onEvent: (cb) => {
        listeners.add(cb)
        return () => { listeners.delete(cb) }
      },
      remove: () => { for (const [k, at] of [['panel', key], ['html', key], [kind, id]] as const) set(k, at, undefined) },
    }
  }
  const openLog = async (name: string): Promise<OpenLog> => {
    const { id, ...info } = await call<{ id: string } & Pick<OpenLog, 'kind' | 'count' | 'start' | 'end' | 'types'>>('logsOpen', name)
    return { ...info, rows: (types, from = 0, count = 1000) => call('logsRows', id, types, from, count), close: () => call('logsClose', id) }
  }
  const fetchFrom = async (url: string, options: object = {}): Promise<FetchAnswer> => {
    const a = await call<Pick<FetchAnswer, 'status' | 'headers' | 'bytes'>>('fetch', url, options)
    const text = () => new TextDecoder().decode(a.bytes)
    return { ...a, ok: a.status >= 200 && a.status < 300, text, json: () => JSON.parse(text()) as unknown }
  }
  const stream = async (url: string, options: object = {}) => {
    const cb = next++
    const opened: { id?: string } = {}
    let to!: ReadableStreamDefaultController<Uint8Array>, over = false
    const end = () => { over = true; callbacks.delete(cb) }
    const body = new ReadableStream<Uint8Array>({
      start: (c) => { to = c },
      cancel: () => { giveUp() },
    })
    const giveUp = (): boolean => {
      if (over) return false
      end()
      if (opened.id !== undefined) void call('socketClose', opened.id).catch(() => undefined)
      return true
    }
    callbacks.set(cb, ((e: { type: 'message'; bytes?: Uint8Array } | { type: 'close'; code: number; reason: string }) => {
      if (over) return
      if (e.type === 'message') { if (e.bytes) to.enqueue(e.bytes) } else {
        end()
        if (e.code === 1000) to.close()
        else to.error(new Error(e.reason || 'The answer broke off'))
      }
    }) as never)
    const a = await call<{ id: string; status: number; headers: Record<string, string> }>('fetchOpen', url, options, { $cb: cb } satisfies Callback).catch((e: unknown) => { end(); throw e })
    opened.id = a.id
    // given up before the answer began
    if (over) void call('socketClose', a.id).catch(() => undefined)
    return { status: a.status, ok: a.status >= 200 && a.status < 300, headers: a.headers, body, cancel: (reason?: unknown) => { if (giveUp()) to.error(reason ?? new DOMException('The request was given up', 'AbortError')) } }
  }
  const connect = async (url: string, protocols: readonly string[] = []): Promise<Socket> => {
    const messages = new Set<(data: string | Uint8Array) => void>(), closes = new Set<(e: { code: number; reason: string }) => void>()
    const cb = next++
    callbacks.set(cb, ((e: { type: 'message'; text?: string; bytes?: Uint8Array } | { type: 'close'; code: number; reason: string }) => {
      if (e.type === 'message') for (const f of messages) void guard(() => { f(e.text ?? e.bytes ?? '') })
      else { callbacks.delete(cb); for (const f of closes) void guard(() => { f({ code: e.code, reason: e.reason }) }) }
    }) as never)
    const id = await call<string>('socketOpen', url, [...protocols], { $cb: cb } satisfies Callback).catch((e: unknown) => { callbacks.delete(cb); throw e })
    return {
      send: (data) => call('socketSend', id, data), close: () => call('socketClose', id),
      onMessage: (f) => { messages.add(f); return () => { messages.delete(f) } }, onClose: (f) => { closes.add(f); return () => { closes.delete(f) } },
    }
  }
  const watch = () => { post({ t: 'watch', names: [...new Set([...subscriptions].flatMap((s) => [...s.names]))] }) }
  const menu = (kind: Kind) => (item: MenuItem | MapMenuItem): Off => add(kind, item.label, item)

  const host: PluginHost = {
    // TP's plugins read MainV2.comPort.MAV.cs when they want it: one that never does is not sent every change
    cs: new Proxy(cs, { get: (o, k) => { want(); return Reflect.get(o, k) }, has: (o, k) => { want(); return Reflect.has(o, k) }, ownKeys: (o) => { want(); return Reflect.ownKeys(o) } }),
    get vehicle() { return vehicle },
    get vehicles() { return vehicles },
    onVehicle(cb) {
      vehicleListeners.add(cb)
      return () => { vehicleListeners.delete(cb) }
    },
    mavlink: {
      subscribe(names, cb) {
        const s = { names: new Set(names), cb }
        subscriptions.add(s)
        watch()
        return () => { if (subscriptions.delete(s)) watch() }
      },
      send: (name, fields, v) => call('send', name, fields, v?.key),
      command: (command, params = [], v) => call('command', command, params, v?.key),
      setMode: (mode, v) => call('setMode', mode, v?.key),
      arm: (on, o = {}) => call('arm', on, o.force === true, o.vehicle?.key),
      flyTo: (at, alt, v) => call('flyTo', at, alt, v?.key),
    },
    params: { get: (name) => call('getParam', name), set: (name, value) => call('setParam', name, value) },
    plan: { items: () => call('planItems'), add: (items, at) => call('planAdd', items, at), set: (items) => call('planSet', items) },
    mission: { read: (v) => call('missionRead', v?.key), write: (items, v) => call('missionWrite', items, v?.key) },
    logs: { list: () => call('logsList'), open: openLog },
    sitl: { status: () => call('sitlStatus'), start: (o) => call('sitlStart', o), stop: () => call('sitlStop') },
    net: { fetch: fetchFrom, stream, connect },
    audio: { record: async () => { const id = await call<string>('audioStart'); return { stop: () => call<Float32Array>('audioStop', id), cancel: () => call<undefined>('audioCancel', id) } } },
    settings: { get: (key) => call('getSetting', key), set: (key, value) => call('setSetting', key, value) },
    native: {
      send: (data) => call('nativeSend', data),
      openFolder: () => call('nativeFolder'),
      onMessage: (cb) => {
        fromNative.add(cb)
        const was = nativeWaiting
        nativeWaiting = []
        for (const data of was) void guard(() => { cb(data) })
        return () => { fromNative.delete(cb) }
      },
    },
    link: { offer: async (o) => { const { id, connected } = await call<{ id: string; connected: boolean }>('linkOffer', o); return { connected, withdraw: () => call('offerWithdraw', id) } } },
    video: { offer: async (o) => { const { id } = await call<{ id: string }>('videoOffer', o); return { withdraw: () => call('offerWithdraw', id) } } },
    ui: {
      addMapMenu: menu('mapMenu'), addHudMenu: menu('hudMenu'), addPlanMenu: menu('planMenu'),
      addTab: (id, title) => surface('tab', id, { title }),
      addScreen: ({ id, title, icon }) => surface('screen', id, { title, icon }),
      message: (title, text) => call('message', title, text),
      confirm: (title, text, action) => call('confirm', title, text, action),
      prompt: (title, label, value) => call('prompt', title, label, value),
      toast: (title, text, tone) => { void call('toast', title, text, tone) },
      speak: (text) => { void call('speak', text) },
      notify: (text, severity = 'warning') => { void call('notify', String(text), severity) },
    },
    map: {
      set: (group, objects, o) => { set('objects', group, objects.length ? { objects, on: o?.on, share: o?.share === true, onSelect: o?.onSelect } : undefined) },
      tak: () => call('tak'),
      pois: () => call('pois'),
      elevation: (points) => call('elevation', points),
    },
    hud: {
      onPaint(draw) {
        painters.add(draw)
        set('paint', 'hud', true)
        return () => {
          painters.delete(draw)
          if (!painters.size) set('paint', 'hud', undefined)
        }
      },
      hide: (parts) => { set('hide', 'hud', parts.length ? parts : undefined) },
      setIcon: (slot, icon) => { set('icon', slot, icon) },
      addItem: ({ id, label, place = 'top-left' }) => ({
        set: (text, tone) => { set('hudItem', id, text ? { label, place, text, tone } : undefined) },
        remove: () => { set('hudItem', id, undefined) },
      }),
    },
    dashboard: {
      addValue: ({ id, label, unit = '', decimals = 1 }) => {
        set('value', id, { label, unit, decimals })
        return {
          set: (value) => { set('reading', id, value === undefined || Number.isNaN(value) ? undefined : value) },
          remove: () => {
            set('reading', id, undefined)
            set('value', id, undefined)
          },
        }
      },
    },
    log: (...what) => { post({ t: 'log', text: what.map((w) => (typeof w === 'string' ? w : w instanceof Error ? textOf(w) : JSON.stringify(w, (_, v: unknown) => (typeof v === 'bigint' ? v.toString() : v)))).join(' ') }) },
  }

  const loop = async () => {
    const started = Date.now()
    const p = plugin!
    await guard(() => p.loop!(host))
    const rate = Math.min(100, p.loopRateHz ?? 0)
    if (!stopped && rate > 0) timer = setTimeout(() => void loop(), Math.max(0, 1000 / rate - (Date.now() - started)))
  }
  const start = async (main: string) => {
    try {
      plugin = (await load(main)).default
      if (!plugin || typeof plugin !== 'object') throw new Error(`${main} has no default export that is a plugin`)
      if (await plugin.init?.(host) === false || await plugin.loaded?.(host) === false) return void post({ t: 'declined' })
    } catch (e) {
      return fail(e, true)
    }
    post({ t: 'running' })
    if (plugin.loop && (plugin.loopRateHz ?? 0) > 0 && !stopped) void loop()
  }
  const paint = async ({ width, height, dpr }: { width: number; height: number; dpr: number }) => {
    if (!canvas || !painters.size) return
    const c = canvas(Math.max(1, Math.round(width * dpr)), Math.max(1, Math.round(height * dpr)))
    const ctx = c.getContext('2d')!
    for (const draw of painters) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.save()
      await guard(() => draw(ctx, width, height))
      ctx.restore()
    }
    const picture = c.transferToImageBitmap()
    post({ t: 'painted', picture }, [picture])
  }

  online?.(host.net)
  return (m) => {
    switch (m.t) {
      case 'start': base = m.main; return void start(m.main)
      case 'event': return void guard(() => callbacks.get(m.cb)?.(...(m.args as never[])))
      case 'cs':
        if (m.whole) for (const k of Object.keys(cs)) delete cs[k]
        Object.assign(cs, m.values)
        return
      case 'vehicles': {
        const changed = vehicle?.key !== m.selected?.key
        vehicle = m.selected
        vehicles = m.all
        if (changed) for (const cb of vehicleListeners) void guard(() => { cb(vehicle) })
        return
      }
      case 'message': for (const s of subscriptions) if (s.names.has(m.name)) void guard(() => { s.cb({ name: m.name, vehicle: m.vehicle, time: m.time, data: m.data }) })
        return
      case 'reply': {
        const c = calls.get(m.call)
        calls.delete(m.call)
        if (m.error === undefined) c?.resolve(m.value as never)
        else c?.reject(new Error(m.error))
        return
      }
      case 'native':
        if (!fromNative.size) { if (nativeWaiting.length < 1000) nativeWaiting.push(m.data) } else for (const cb of fromNative) void guard(() => { cb(m.data) })
        return
      case 'paint': return void paint(m)
      case 'ping': return post({ t: 'pong' })
      case 'stop':
        stopped = true
        clearTimeout(timer)
        return void guard(() => plugin?.exit?.(host)).then(() => { post({ t: 'stopped' }) })
    }
  }
}

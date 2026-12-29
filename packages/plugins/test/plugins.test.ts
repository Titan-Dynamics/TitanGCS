/** The host, the runtime and the plugins that come with the app, with a channel in place of the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API, manifest, type PageEvent, type Plugin } from '../src/api.ts'
import { aloft, bearing, CALM, distance, footprint, groundSpeed, margin, offset, reach, review, toneOf } from '../src/bundled/glide.ts'
import { bundled } from '../src/bundled/index.ts'
import { CALLS, PluginManager, type PluginFile } from '../src/host.ts'
import { startRuntime } from '../src/runtime.ts'
import type { FromPlugin, Kind } from '../src/protocol.ts'

const VEHICLE = { key: 'L1/1/1', sysid: 1, compid: 1, firmware: 'ArduCopter2' }, SECOND = { key: 'L1/2/1', sysid: 2, compid: 1, firmware: 'ArduCopter2' }
const tick = () => vi.advanceTimersByTimeAsync(20)
let calls: [string, string, unknown[]][], logs: string[], watched: Record<string, string[]>, answers: Record<string, unknown>, hung: Set<string>, ended: string[], signals: AbortSignal[]
let manager: PluginManager, patches: [string, string, unknown][], told: [string, string, unknown][]
const modules = new Map<string, Plugin>()
const file = (id: string, plugin: Plugin, permissions: string[] = []): PluginFile => {
  modules.set(id, plugin)
  return { id, main: id, manifest: manifest.parse({ name: id, permissions }) }
}
const own = (id: string): PluginFile => {
  const b = bundled.find((x) => x.id === id)!
  modules.set(id, b.plugin)
  return { id, main: id, manifest: b.manifest }
}
beforeEach(() => {
  vi.useFakeTimers()
  calls = []; logs = []; watched = {}; answers = { confirm: true }; hung = new Set(); ended = []; signals = []; patches = []; told = []
  manager = new PluginManager({
    createWorker: (f) => {
      let out: (m: FromPlugin) => void = () => undefined
      let alive = true
      const take = startRuntime({ post: (m) => { if (!hung.has(f.id)) queueMicrotask(() => { if (alive) out(structuredClone(m)) }) }, load: (main) => modules.has(main) ? Promise.resolve({ default: modules.get(main)! }) : Promise.reject(new Error(`no ${main}`)) })
      return { post: (m) => { const c = structuredClone(m); queueMicrotask(() => { if (alive) take(c) }) }, onMessage: (cb) => { out = cb }, onError: () => undefined, terminate: () => { alive = false; ended.push(f.id) } }
    },
    call: (f, method, args, signal) => { calls.push([f.id, method, args]); signals.push(signal); const a = answers[method]; return typeof a === 'function' ? (a as (...x: unknown[]) => unknown)(...args) : a },
    watch: (id, names) => { watched[id] = names }, log: (_, t) => { logs.push(t) }, changed: () => undefined, patch: (plugin, screen, patch) => { patches.push([plugin, screen, patch]) }, tell: (plugin, screen, data) => { told.push([plugin, screen, data]) },
  })
  manager.setVehicles(VEHICLE, [VEHICLE, SECOND])
})
afterEach(() => {
  manager.close()
  vi.useRealTimers()
})
const added = (kind: Kind) => [...manager.contributions.values()].filter((c) => c.kind === kind)

describe('the life of a plugin (TP Plugin.cs)', () => {
  it('Init, Loaded, Loop at its rate, Exit', async () => {
    const seen: string[] = []
    const f = file('life', { init: () => void seen.push('init'), loaded: () => void seen.push('loaded'), loopRateHz: 10, loop: () => void seen.push('loop'), exit: () => void seen.push('exit') })
    manager.set([f], () => true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.slice(0, 3)).toEqual(['init', 'loaded', 'loop'])
    expect(seen.filter((s) => s === 'loop').length).toBeGreaterThanOrEqual(9)
    expect(seen.filter((s) => s === 'loop').length).toBeLessThanOrEqual(11)
    expect(manager.status.get('life')!.state).toBe('running')
    manager.set([f], () => false)
    await tick()
    const n = seen.length
    expect(seen.at(-1)).toBe('exit')
    await vi.advanceTimersByTimeAsync(2000)
    expect(seen.length).toBe(n)
    expect(ended).toEqual(['life'])
    expect(manager.status.get('life')!.state).toBe('off')
  })
  it('one whose Init says false is not loaded', async () => {
    const loaded = vi.fn()
    manager.set([file('no', { init: () => false, loaded })], () => true)
    await tick()
    expect(manager.status.get('no')!.state).toBe('declined')
    expect(loaded).not.toHaveBeenCalled()
  })
  it('one that fails to load is told, and the others run', async () => {
    manager.set([{ id: 'gone', main: 'nowhere', manifest: manifest.parse({ name: 'gone' }) }, file('bad', { init: () => { throw new Error('oops') } }), file('good', {})], () => true)
    await tick()
    expect([...manager.status.values()].map((s) => [s.id, s.state])).toEqual([['gone', 'failed'], ['bad', 'failed'], ['good', 'running']])
    expect(manager.status.get('bad')!.errors[0]).toContain('oops')
  })
  it('an error in Loop is told and the loop goes on', async () => {
    let n = 0
    manager.set([file('loop', { loopRateHz: 10, loop: () => { if (++n === 2) throw new Error('second') } })], () => true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(n).toBeGreaterThan(5)
    expect(manager.status.get('loop')!.errors).toHaveLength(1)
  })
  it('one that hangs is stopped and what it added goes', async () => {
    manager.set([file('hang', { loaded: (h) => void h.ui.addTab('do', 'Do') }), file('other', { loaded: (h) => void h.ui.addTab('other', 'Other') })], () => true)
    await tick()
    expect(added('tab')).toHaveLength(2)
    hung.add('hang')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(manager.status.get('hang')!.state).toBe('not answering')
    expect(added('tab').map((c) => c.plugin)).toEqual(['other'])
    expect(manager.status.get('other')!.state).toBe('running')
  })
})
it('what a plugin asked for is given up when it is turned off, or ended because it hangs', async () => {
  answers = { arm: () => new Promise(() => undefined) }
  const files = ['off', 'hang'].map((id) => file(id, { loaded: (h) => void h.mavlink.arm(true) }, ['vehicle.send']))
  manager.set(files, () => true)
  await tick()
  expect(signals.map((s) => s.aborted)).toEqual([false, false])
  manager.set(files, (f) => f.id !== 'off')
  expect(signals.map((s) => s.aborted)).toEqual([true, false])
  hung.add('hang')
  await vi.advanceTimersByTimeAsync(20_000)
  expect(signals.map((s) => s.aborted)).toEqual([true, true])
})
describe('permissions', () => {
  it('a call without its permission never reaches the app', async () => {
    const errors: string[] = []
    const tries: Plugin = { loaded: async (h) => {
      for (const f of [() => h.mavlink.arm(true), () => h.mavlink.command(400), () => h.mavlink.send('HEARTBEAT', {}), () => h.mavlink.setMode('RTL'), () => h.mavlink.flyTo({ lat: 1, lng: 1 }, 5), () => h.params.set('X', 1), () => h.plan.items(), () => h.plan.add([])]) await f().catch((e: Error) => errors.push(e.message))
      h.mavlink.subscribe(['HEARTBEAT'], () => undefined)
    } }
    manager.set([file('sneaky', tries)], () => true)
    await tick()
    expect(errors).toHaveLength(8)
    expect(errors.every((e) => e.includes('needs the permission'))).toBe(true)
    expect(calls).toEqual([])
    expect(watched['sneaky']).toBeUndefined()
    expect(manager.status.get('sneaky')!.errors[0]).toContain('vehicle.read')
  })
  it('plugin.json is checked', () => {
    expect(manifest.safeParse({ name: 'x', permissions: ['everything'] }).success).toBe(false)
    expect(manifest.safeParse({ name: 'x', main: '../../a.js' }).success).toBe(false)
    expect(manifest.safeParse({ name: 'x', main: '/a.js' }).success).toBe(false)
    expect(manifest.parse({ name: 'x' })).toMatchObject({ main: 'index.js', permissions: [], settings: [] })
  })
})
describe('the plugins that come with the app', () => {
  it('all load without an error, and send nothing by themselves, whatever comes from the vehicle', async () => {
    const files = bundled.map((b) => own(b.id))
    manager.set(files, () => true)
    await vi.advanceTimersByTimeAsync(3000)
    expect([...manager.status.values()].map((s) => [s.id, s.state, s.errors])).toEqual(files.map((f) => [f.id, 'running', []]))
    // a minute of what a flying vehicle says, to each that asked for it
    const said = { GLOBAL_POSITION_INT: { lat: -353e6, lon: 1491e6, time_boot_ms: 1000 }, GPS_RAW_INT: { lat: -353e6, lon: 1491e6 }, AHRS2: { lat: -353e6, lng: 1491e6 }, HEARTBEAT: { base_mode: 209, custom_mode: 3 }, TIMESYNC: { tc1: 1, ts1: 2 } }
    for (let s = 0; s < 60; s++) {
      manager.setState({ alt: s, armed: true, mode: 'Auto' }, false)
      for (const [id, names] of Object.entries(watched)) for (const name of names) manager.message(id, { t: 'message', name, vehicle: VEHICLE, time: s * 1000, data: (said as Record<string, object>)[name] ?? {} })
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(calls.filter(([, m]) => !['getSetting', 'getParam'].includes(m))).toEqual([])
  })
  it('state goes only to those that read it', async () => {
    const posts: string[] = []
    const reader = file('reader', { loaded: (h) => void h.log(String(h.cs['alt'])) }), quiet = file('quiet', {})
    const m = new PluginManager({ createWorker: (f) => { const w = { post: (x: { t: string }) => { if (x.t === 'cs') posts.push(f.id) }, onMessage: (cb: (x: FromPlugin) => void) => { if (f.id === 'reader') queueMicrotask(() => cb({ t: 'cs' })) }, onError: () => undefined, terminate: () => undefined }; return w as never }, call: () => undefined, watch: () => undefined, log: () => undefined, changed: () => undefined })
    m.set([reader, quiet], () => true)
    await tick()
    posts.length = 0
    for (let i = 0; i < 5; i++) m.setState({ alt: i }, false)
    expect(posts).toEqual(Array(5).fill('reader'))
    m.close()
  })
})

describe('the interface of api 2', () => {
  it('logs and missions need their permission; with it they reach the app', async () => {
    const errors: string[] = []
    const tries: Plugin = { loaded: async (h) => {
      for (const f of [() => h.mission.read(), () => h.mission.write([]), () => h.logs.list(), () => h.logs.open('a.tlog')]) await f().catch((e: Error) => errors.push(e.message))
    } }
    manager.set([file('sneaky', tries)], () => true)
    await tick()
    expect(errors).toHaveLength(4)
    expect(errors.every((e) => e.includes('needs the permission'))).toBe(true)
    expect(calls).toEqual([])
    answers = { logsList: [{ name: 'a.tlog', size: 1, modified: 2 }], logsOpen: { id: 'L1', kind: 'tlog', count: 3, start: 0, end: 9, types: [] }, logsRows: { total: 0, rows: [], fields: {} }, missionRead: [] }
    let total = -1
    manager.set([file('reader', { loaded: async (h) => {
      const log = await h.logs.open((await h.logs.list())[0]!.name)
      total = (await log.rows(['ATT'])).total
      await log.close()
      await h.mission.read()
    } }, ['logs.read', 'mission.write'])], () => true)
    await tick()
    expect(total).toBe(0)
    expect(calls.map(([, m, a]) => [m, a])).toEqual([['logsList', []], ['logsOpen', ['a.tlog']], ['logsRows', ['L1', ['ATT'], 0, 1000]], ['logsClose', ['L1']], ['missionRead', [undefined]]])
  })
  it('the simulator is started and stopped by a plugin that may, and by no other', async () => {
    manager.set([file('starter', { loaded: async (h) => { await h.sitl.start({ vehicle: 'copter' }) } }, ['vehicle.send'])], () => true)
    await tick()
    expect(calls).toEqual([])
    answers = { sitlStart: { running: true, starting: false, connected: true }, sitlStatus: { running: true, starting: false, connected: true } }
    let state: unknown
    manager.set([file('pilot', { loaded: async (h) => {
      state = await h.sitl.start({ vehicle: 'copter', home: { lat: 1, lng: 2 } })
      await h.sitl.status()
      await h.sitl.stop()
    } }, ['sitl'])], () => true)
    await tick()
    expect(state).toMatchObject({ running: true, connected: true })
    expect(calls.map(([, m, a]) => [m, a])).toEqual([['sitlStart', [{ vehicle: 'copter', home: { lat: 1, lng: 2 } }]], ['sitlStatus', []], ['sitlStop', []]])
  })
  it('the points of interest and the ground’s height are read without a permission', async () => {
    answers = { pois: [{ name: 'land here', lat: 1, lng: 2 }], elevation: [215, null] }
    let got: unknown, heights: unknown
    manager.set([file('reads', { loaded: async (h) => { got = await h.map.pois(); heights = await h.map.elevation([{ lat: 1, lng: 2 }, { lat: 3, lng: 4 }]) } })], () => true)
    await tick()
    expect(got).toEqual([{ name: 'land here', lat: 1, lng: 2 }])
    expect(heights).toEqual([215, null])
  })
  it('every call has its place in CALLS, and plugin.json’s interface is read', () => {
    expect(Object.keys(CALLS)).toEqual(expect.arrayContaining(['fetch', 'socketOpen', 'planSet', 'missionWrite', 'logsRows']))
    expect(manifest.parse({ name: 'x' })).toMatchObject({ api: 1 })
    expect(manifest.parse({ name: 'x' }).version).toBe('1.0.0')
    for (const v of ['0.1.0', '1.2.3', '10.20.30', '2.0.0-beta.1', '1.0.0+build.5']) expect(manifest.safeParse({ name: 'x', version: v }).success, v).toBe(true)
    for (const v of ['1.0', '1', 'v1.2.3', '1.2.3.4', '01.2.3', '1.2.x', '']) expect(manifest.safeParse({ name: 'x', version: v }).success, v).toBe(false)
    expect(manifest.parse({ name: 'x', repository: 'https://github.com/owner/repo' }).repository).toBe('https://github.com/owner/repo')
    for (const r of ['http://github.com/owner/repo', 'github.com/owner/repo', 'https://github.com', 'git@github.com:owner/repo.git']) expect(manifest.safeParse({ name: 'x', repository: r }).success, r).toBe(false)
    expect(manifest.parse({ name: 'x', api: API }).api).toBe(API)
  })
  it('a WebSocket: opened by the app, what it says comes to the plugin, and it is told once that it closed', async () => {
    const got: unknown[] = []
    answers = { socketOpen: 'S1' }
    manager.set([file('talker', { loaded: async (h) => {
      const s = await h.net.connect('ws://192.168.1.20:9000/feed', ['v1'])
      s.onMessage((d) => void got.push(d))
      s.onClose((e) => void got.push(e))
      await s.send('hello')
    } })], () => true)
    await tick()
    const open = calls.find(([, m]) => m === 'socketOpen')!
    expect(open[2].slice(0, 2)).toEqual(['ws://192.168.1.20:9000/feed', ['v1']])
    expect(calls.find(([, m]) => m === 'socketSend')![2]).toEqual(['S1', 'hello'])
    const tell = open[2][2] as { $cb: number }
    manager.press('talker', tell, { id: 'S1', type: 'message', text: 'hi' })
    manager.press('talker', tell, { id: 'S1', type: 'message', bytes: new Uint8Array([1, 2]) })
    manager.press('talker', tell, { id: 'S1', type: 'close', code: 1000, reason: 'bye' })
    manager.press('talker', tell, { id: 'S1', type: 'message', text: 'late' })
    await tick()
    expect(got).toEqual(['hi', new Uint8Array([1, 2]), { code: 1000, reason: 'bye' }])
  })
  it('an answer that comes in parts is read as it comes, and a request that is given up is closed', async () => {
    answers = { fetchOpen: { id: 'F1', status: 200, headers: { 'content-type': 'text/event-stream' } } }
    const got: unknown[] = []
    let stop: (() => void) | undefined
    manager.set([file('reader', { loaded: async (h) => {
      const a = await h.net.stream('https://api.example.com/events', { method: 'POST', body: 'q' })
      got.push(a.status, a.ok)
      const reader = a.body.getReader(), text = new TextDecoder()
      for (;;) {
        const part = await reader.read().catch((e: Error) => ({ done: true as const, value: undefined, error: e.message }))
        if (part.done) { got.push('error' in part ? part.error : 'end'); break }
        got.push(text.decode(part.value))
      }
      const b = await h.net.stream('https://api.example.com/long')
      stop = () => { b.cancel() }
    } })], () => true)
    await tick()
    const open = calls.find(([, m]) => m === 'fetchOpen')!
    expect(open[2].slice(0, 2)).toEqual(['https://api.example.com/events', { method: 'POST', body: 'q' }])
    const tell = open[2][2] as { $cb: number }
    manager.press('reader', tell, { id: 'F1', type: 'message', bytes: new TextEncoder().encode('one') })
    await tick()
    expect(got).toEqual([200, true, 'one'])
    manager.press('reader', tell, { id: 'F1', type: 'message', bytes: new TextEncoder().encode('two') })
    manager.press('reader', tell, { id: 'F1', type: 'close', code: 1006, reason: 'The server went away' })
    await tick()
    expect(got).toEqual([200, true, 'one', 'two', 'The server went away'])
    stop!()
    await tick()
    expect(calls.filter(([, m]) => m === 'socketClose').map((c) => c[2])).toEqual([['F1']])
  })
  it('what is drawn for TAK too, and what TAK sent, need the permission tak', async () => {
    answers = { tak: [{ id: 'ANDROID-1', at: { lat: 1, lng: 2 }, name: 'ALPHA' }] }
    const got: unknown[] = []
    const draws = (id: string, permissions: string[]) => file(id, { loaded: async (h) => {
      h.map.set('own', [{ id: 'a', at: { lat: 1, lng: 2 } }])
      h.map.set('sent', [{ id: 'b', at: { lat: 1, lng: 2 } }], { share: true })
      got.push(await h.map.tak().catch((e: Error) => e.message))
    } }, permissions)
    manager.set([draws('may', ['tak']), draws('maynot', [])], () => true)
    await tick()
    expect(added('objects').map((c) => [c.plugin, c.key, (c.value as { share: boolean }).share])).toEqual([['may', 'own', false], ['may', 'sent', true], ['maynot', 'own', false]])
    expect(manager.status.get('maynot')!.errors).toEqual(['Sharing with TAK needs the permission tak in plugin.json'])
    expect(got).toHaveLength(2)
    expect(got).toContainEqual([{ id: 'ANDROID-1', at: { lat: 1, lng: 2 }, name: 'ALPHA' }])
    expect(got).toContain('tak needs the permission tak in plugin.json')
  })
  it('the microphone needs its permission, and a recording is stopped by the id it started with', async () => {
    answers = { audioStart: 'r:1', audioStop: new Float32Array([0.5, -0.5]) }
    const got: unknown[] = []
    const listens = (id: string, permissions: string[]) => file(id, { loaded: async (h) => {
      got.push(await h.audio.record().then((r) => r.stop(), (e: Error) => e.message))
    } }, permissions)
    manager.set([listens('may', ['microphone']), listens('maynot', [])], () => true)
    await tick()
    expect(got).toContainEqual(new Float32Array([0.5, -0.5]))
    expect(got).toContain('audioStart needs the permission microphone in plugin.json')
    expect(calls.filter(([, method]) => method.startsWith('audio'))).toEqual([['may', 'audioStart', []], ['may', 'audioStop', ['r:1']]])
  })
  it('a tab takes a page of its own as a screen does', async () => {
    const events: PageEvent[] = []
    const f = file('tabpage', { loaded: (h) => {
      const t = h.ui.addTab('list', 'List')
      t.page('<b id="n">0</b>', 'b{margin:0}')
      t.update({ '#n': '1' })
      t.onEvent((e) => void events.push(e))
    } })
    manager.set([f], () => true)
    await tick()
    expect(added('html').map((h) => [h.key, h.value])).toEqual([['tab:list', { html: '<b id="n">0</b>', css: 'b{margin:0}' }]])
    expect(patches).toEqual([['tabpage', 'tab:list', { '#n': '1' }]])
    // the page came into sight: the plugin is told, to draw it as things are now
    manager.press('tabpage', (added('tab')[0]!.value as { onEvent: { $cb: number } }).onEvent, { name: '', type: 'show', data: {} })
    await tick()
    expect(events).toEqual([{ name: '', type: 'show', data: {} }])
  })
  it('a page has a script of the plugin’s own, by its file beside the main one, and the two talk', async () => {
    const got: unknown[] = []
    const f = { ...file('scripted', { loaded: (h) => {
      const s = h.ui.addScreen({ id: 'main', title: 'Main' })
      s.page('<p></p>', '', 'ui/page.js')
      s.onMessage((m) => { got.push(m); s.send({ back: 1 }) })
      s.onEvent((e) => void got.push(e.type))
    } }), main: 'app://tgcs/plugins/scripted/index.js' }
    modules.set(f.main, modules.get('scripted')!)
    manager.set([f], () => true)
    await tick()
    expect(added('html')[0]!.value).toEqual({ html: '<p></p>', css: '', script: 'app://tgcs/plugins/scripted/ui/page.js' })
    manager.press('scripted', (added('screen')[0]!.value as { onEvent: { $cb: number } }).onEvent, { name: '', type: 'message', message: { said: 'hi' }, data: {} })
    await tick()
    expect(got).toEqual([{ said: 'hi' }])
    expect(told).toEqual([['scripted', 'screen:main', { back: 1 }]])
  })
  it('a screen: listed, its page kept, a change sent on, a press back in the worker; gone with the plugin', async () => {
    const events: PageEvent[] = []
    const f = file('screen', { loaded: (h) => {
      const s = h.ui.addScreen({ id: 'main', title: 'Main', icon: 'chart' })
      s.page('<button data-on="go">Go</button>', 'button{margin:0}')
      s.update({ '#n': '1' })
      s.onEvent((e) => void events.push(e))
    } })
    manager.set([f], () => true)
    await tick()
    const screen = added('screen')[0]!
    expect(screen).toMatchObject({ plugin: 'screen', key: 'main', value: { title: 'Main', icon: 'chart' } })
    expect(added('html')[0]!.value).toEqual({ html: '<button data-on="go">Go</button>', css: 'button{margin:0}' })
    expect(patches).toEqual([['screen', 'screen:main', { '#n': '1' }]])
    manager.press('screen', (screen.value as { onEvent: { $cb: number } }).onEvent, { name: 'go', type: 'click', data: { on: 'go' } })
    await tick()
    expect(events).toEqual([{ name: 'go', type: 'click', data: { on: 'go' } }])
    manager.set([f], () => false)
    expect(added('screen')).toEqual([])
    expect(added('html')).toEqual([])
  })
  it('a HUD item and a dashboard value: there while they have something to say, and gone with the plugin', async () => {
    const f = file('values', { loaded: (h) => {
      const item = h.hud.addItem({ id: 'climb', label: 'CLIMB', place: 'top-right' })
      item.set('+1.0', 'good')
      h.hud.addItem({ id: 'empty', label: 'EMPTY' }).set('')
      const v = h.dashboard.addValue({ id: 'glide', label: 'Glide Ratio', unit: ':1' })
      v.set(12.5)
      h.dashboard.addValue({ id: 'none', label: 'None' }).set(NaN)
      h.map.set('m', [{ id: 'a', at: { lat: 1, lng: 2 }, name: 'A' }], { on: ['plan'], onSelect: () => undefined })
    } })
    manager.set([f], () => true)
    await tick()
    expect(added('hudItem').map((c) => [c.key, c.value])).toEqual([['climb', { label: 'CLIMB', place: 'top-right', text: '+1.0', tone: 'good' }]])
    expect(added('value').map((c) => [c.key, c.value])).toEqual([['glide', { label: 'Glide Ratio', unit: ':1', decimals: 1 }], ['none', { label: 'None', unit: '', decimals: 1 }]])
    expect(added('reading').map((c) => [c.key, c.value])).toEqual([['glide', 12.5]])
    expect(added('objects')[0]!.value).toMatchObject({ objects: [{ id: 'a', at: { lat: 1, lng: 2 }, name: 'A' }], on: ['plan'], share: false, onSelect: { $cb: expect.any(Number) as number } })
    manager.set([f], () => false)
    expect([...manager.contributions.values()]).toEqual([])
  })
  it('a message with its severity is the app’s to show; without one it is a warning', async () => {
    manager.set([file('notes', { loaded(host) { host.ui.notify('Radio 3 lost', 'emergency'); host.ui.notify('Battery low') } })], () => true)
    await tick()
    expect(calls).toEqual([['notes', 'notify', ['Radio 3 lost', 'emergency']], ['notes', 'notify', ['Battery low', 'warning']]])
  })
  describe('Glide Range', () => {
    const g = { ratio: 10, speed: 18, reserve: 30 }, home = { lat: -35.36, lng: 149.16 }
    it('over the ground: with the wind, against it, across it, and not at all against one too strong', () => {
      expect(groundSpeed(18, CALM, 123)).toBeCloseTo(18)
      const north = { from: 0, speed: 5 }
      expect(groundSpeed(18, north, 0)).toBeCloseTo(13)
      expect(groundSpeed(18, north, 180)).toBeCloseTo(23)
      expect(groundSpeed(18, north, 90)).toBeCloseTo(Math.sqrt(18 ** 2 - 25))
      expect(groundSpeed(18, { from: 0, speed: 20 }, 0)).toBe(0)
      expect(groundSpeed(18, { from: 0, speed: 20 }, 90)).toBe(0)
    })
    it('reach and the height to spare over home', () => {
      expect(aloft(130, g)).toBeCloseTo(100 / 1.8)
      expect(aloft(20, g)).toBe(0)
      expect(reach(130, 77, g, CALM)).toBeCloseTo(1000)
      expect(reach(130, 0, g, { from: 0, speed: 9 })).toBeCloseTo(500)
      const at = offset(home, 90, 500)
      expect(distance(at, home)).toBeCloseTo(500, 0)
      expect(bearing(at, home)).toBeCloseTo(270, 0)
      expect(margin(at, home, 130, g, CALM)).toBeCloseTo(50, 0)
      // home is upwind: half the speed over the ground, twice the height
      expect(margin(at, home, 130, g, { from: 270, speed: 9 })).toBeCloseTo(0, 0)
      expect(margin(at, home, 130, g, { from: 270, speed: 30 })).toBe(-Infinity)
      expect(margin(home, home, 130, g, CALM)).toBe(100)
      expect([toneOf(50), toneOf(10), toneOf(-1), toneOf(-Infinity)]).toEqual(['good', 'caution', 'bad', 'bad'])
    })
    it('the ground in reach is a ring around it, pushed downwind', () => {
      const ring = footprint(home, 130, g, CALM, 8)
      expect(ring).toHaveLength(9)
      expect(ring[8]).toEqual(ring[0])
      for (const [lng, lat] of ring) expect(distance(home, { lat, lng })).toBeCloseTo(1000, 0)
      const blown = footprint(home, 130, g, { from: 0, speed: 9 }, 4).map(([lng, lat]) => distance(home, { lat, lng }))
      expect(blown[0]).toBeCloseTo(500, 0)
      expect(blown[2]).toBeCloseTo(1500, 0)
    })
    it('a flight looked back on: what of it was within a glide of where it began', () => {
      const r = review([{ at: home, height: 0 }, { at: offset(home, 0, 400), height: 100 }, { at: offset(home, 0, 2000), height: 100 }, { at: home, height: 5 }], g)!
      expect(r).toMatchObject({ samples: 2, within: 1, highest: 100 })
      expect(r.farthest).toBeCloseTo(2000, 0)
      expect(r.worst).toBeCloseTo(-130, 0)
      expect(review([], g)).toBeUndefined()
    })
    const fly = async (east: number, height: number) => {
      const at = offset(home, 90, east)
      manager.message('glide', { t: 'message', name: 'GLOBAL_POSITION_INT', vehicle: VEHICLE, time: 0, data: { lat: Math.round(at.lat * 1e7), lon: Math.round(at.lng * 1e7), relative_alt: height * 1000, vx: 0, vy: 1500, hdg: 9000 } })
      await vi.advanceTimersByTimeAsync(600)
    }
    const text = (key: string) => added('hudItem').find((c) => c.key === key)?.value as { text: string; tone: string } | undefined
    it('in flight: the ground in reach and the glide’s end on both maps, the height to spare on the HUD and the dashboard; one warning as home goes out of reach; nothing sent', async () => {
      manager.set([own('glide')], () => true)
      await tick()
      expect(watched['glide']).toEqual(['GLOBAL_POSITION_INT', 'WIND'])
      expect(added('screen').map((c) => (c.value as { title: string }).title)).toEqual(['Glide'])
      manager.setState({ HomeLocation: { ...home, alt: 0 } }, false)
      await fly(500, 130)
      expect(text('home')).toMatchObject({ label: 'GLIDE HOME', text: '+50 m', tone: 'good' })
      expect(text('reach')).toMatchObject({ text: '1.0 km' })
      expect(Object.fromEntries(added('reading').map((c) => [c.key, Math.round(Number(c.value) * 100) / 100]))).toEqual({ margin: 50, reach: 1 })
      const { objects, on, share } = added('objects')[0]!.value as { objects: { id: string; name?: string; color: string; at?: { lat: number; lng: number }; polygon?: unknown[]; line?: unknown[] }[]; on?: unknown; share: boolean }
      expect([on, share]).toEqual([undefined, false])
      expect(objects.map((m) => [m.id, m.name, m.color])).toEqual([['reach', undefined, '{status.good}'], ['track', undefined, '{status.good}'], ['end', 'Glide end', '{status.good}'], ['home', 'Home +50 m', '{status.good}']])
      // a glide on this track, east, ends its reach further east
      expect(distance(home, objects[2]!.at!)).toBeCloseTo(1500, -1)
      expect([objects[0]!.polygon!.length, objects[1]!.line!.length]).toEqual([48, 2])
      // further out at the same height: not home any more
      await fly(1500, 130)
      expect(text('home')).toMatchObject({ text: '-50 m', tone: 'bad' })
      await fly(1600, 130)
      expect(calls.filter(([, m]) => m !== 'getSetting')).toEqual([['glide', 'notify', ['Home is out of glide range', 'warning']], ['glide', 'speak', ['Home is out of glide range']]])
      // on the ground it marks nothing
      await fly(0, 1)
      expect([added('objects'), added('hudItem')]).toEqual([[], []])
    })
    it('its settings are held to what a vehicle can be, a server is asked only on a press, and its wind is then used', async () => {
      answers = { fetch: { status: 200, headers: {}, bytes: new TextEncoder().encode('{"current":{"wind_speed_10m":9,"wind_direction_10m":270}}') }, getSetting: (k: string) => (k === 'ratio' ? '20' : k === 'speed' ? '9999' : undefined) }
      manager.set([own('glide')], () => true)
      await tick()
      manager.setState({ HomeLocation: { ...home, alt: 0 } }, false)
      await fly(500, 130)
      // the kept ratio of 20, and the speed it starts with in place of one no vehicle has
      expect(text('home')).toMatchObject({ text: '+75 m' })
      expect(calls.some(([, m]) => m === 'fetch')).toBe(false)
      const press = (e: object) => { manager.press('glide', (added('screen')[0]!.value as { onEvent: { $cb: number } }).onEvent, e) }
      press({ name: 'forecast', type: 'click', data: {} })
      await fly(500, 130)
      expect((calls.find(([, m]) => m === 'fetch')![2][0] as string).startsWith('https://api.open-meteo.com/')).toBe(true)
      // home is upwind now: half the speed over the ground
      expect(text('home')).toMatchObject({ text: '+50 m' })
      press({ name: 'glider', type: 'submit', fields: { ratio: '10', speed: '18', reserve: '9999' }, data: {} })
      await tick()
      expect(calls.some(([, m]) => m === 'setSetting')).toBe(false)
      press({ name: 'glider', type: 'submit', fields: { ratio: '10', speed: '18', reserve: '30' }, data: {} })
      await fly(500, 130)
      expect(calls.filter(([, m]) => m === 'setSetting').map(([, , a]) => a)).toEqual([['ratio', '10'], ['speed', '18'], ['reserve', '30']])
      expect(text('home')).toMatchObject({ text: '+0 m' })
    })
  })
})

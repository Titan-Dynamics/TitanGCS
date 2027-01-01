/** The host, the runtime and the example the app comes with, with a channel in place of the worker. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { API, manifest, type PageEvent, type Plugin } from '../src/api.ts'
import { CALLS, PluginManager, type PluginFile } from '../src/host.ts'
import { startRuntime } from '../src/runtime.ts'
import type { FromPlugin, Kind } from '../src/protocol.ts'
import terrain from '../examples/terrain-radar/index.js'
import { BANDS, BEARINGS, ahead, fan, levelOf, motion } from '../examples/terrain-radar/radar.js'

const VEHICLE = { key: 'L1/1/1', sysid: 1, compid: 1, firmware: 'ArduCopter2' }, SECOND = { key: 'L1/2/1', sysid: 2, compid: 1, firmware: 'ArduCopter2' }
const tick = () => vi.advanceTimersByTimeAsync(20)
let calls: [string, string, unknown[]][], logs: string[], watched: Record<string, string[]>, answers: Record<string, unknown>, hung: Set<string>, ended: string[], signals: AbortSignal[]
let manager: PluginManager, patches: [string, string, unknown][], told: [string, string, unknown][]
const modules = new Map<string, Plugin>()
const file = (id: string, plugin: Plugin, permissions: string[] = []): PluginFile => {
  modules.set(id, plugin)
  return { id, main: id, manifest: manifest.parse({ name: id, permissions }) }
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
describe('Terrain Radar, the example the app comes with (examples/terrain-radar)', () => {
  const HERE = { lat: -35.3, lng: 149.1 }, north = (a: { lat: number }) => (a.lat - HERE.lat) * 111_195
  it('the fan: cells ahead of the track, the nearest band first', () => {
    const cells = fan(HERE, 0, 2000), middle = (BEARINGS - 1) / 2
    expect(cells).toHaveLength(BEARINGS * BANDS)
    expect(north(cells[middle]!.at)).toBeCloseTo(2000 / BANDS / 2, 0)
    expect(north(cells[(BANDS - 1) * BEARINGS + middle]!.at)).toBeCloseTo(2000 - 2000 / BANDS / 2, 0)
    expect(cells[middle]!.at.lng).toBeCloseTo(HERE.lng, 6)
    expect(cells.every((c) => c.polygon.length === 4)).toBe(true)
    // turned east, it lies east
    const east = fan(HERE, 90, 2000)[middle]!.at
    expect(east.lng).toBeGreaterThan(HERE.lng)
    expect(north(east)).toBeCloseTo(0, 0)
  })
  it('a cell by how far the ground is below; where there is no data it is never clear', () => {
    const margins = { caution: 100, warning: 30 }
    expect([-50, 29, 30, 99, 100, 299, 300, null].map((c) => levelOf(c, margins))).toEqual(['warning', 'warning', 'caution', 'caution', 'clear', 'clear', 'none', 'unknown'])
  })
  it('terrain on the track is the nearest warning straight ahead, not one to the side', () => {
    const levels = (at: number) => Array.from({ length: BEARINGS * BANDS }, (_, k) => (k === at ? 'warning' : 'none'))
    expect(ahead(levels(-1), 2000)).toBeUndefined()
    expect(ahead(levels(3 * BEARINGS + (BEARINGS - 1) / 2), 2000)).toBe(3 * 2000 / BANDS)
    expect(ahead(levels(3 * BEARINGS), 2000)).toBeUndefined()
  })
  it('the track is where it moves; one that hovers has its heading', () => {
    expect(motion({ lat: -353e6, lon: 1491e6, alt: 500_000, vx: 1000, vy: 1000, hdg: 9000 })).toMatchObject({ lat: -35.3, lng: 149.1, alt: 500, track: 45 })
    expect(motion({ lat: 0, lon: 0, alt: 0, vx: 0, vy: 50, hdg: 27000 }).track).toBe(270)
    expect(motion({ lat: 0, lon: 0, alt: 0, vx: 0, vy: 0, hdg: 65535 }).track).toBe(0)
  })
  it('runs: the fan on the FLY map, the tab with its script, the HUD and the value, one warning, nothing while disarmed, and nothing sent to the vehicle', async () => {
    const f: PluginFile = { id: 'terrain-radar', main: 'app://tgcs/plugins/terrain-radar/index.js', manifest: manifest.parse({ name: 'Terrain Radar', permissions: ['vehicle.read'], api: API }) }
    modules.set(f.main, terrain as Plugin)
    // flat at sea level, and a ridge 10 m under the aircraft from 555 m north of it on
    let ground: (p: { lat: number }) => number | null = (p) => (north(p) > 555 ? 490 : 0)
    answers = { ...answers, elevation: (points: { lat: number }[]) => points.map((p) => ground(p)) }
    const fly = async (seconds: number, armed = true, vehicle = VEHICLE) => {
      for (let s = 0; s < seconds; s++) {
        manager.setState({ armed }, false)
        manager.message(f.id, { t: 'message', name: 'GLOBAL_POSITION_INT', vehicle, time: s * 1000, data: { lat: -353e6, lon: 1491e6, alt: 500_000, vx: 2000, vy: 0, hdg: 0 } })
        await vi.advanceTimersByTimeAsync(1000)
      }
    }
    manager.set([f], () => true)
    await tick()
    expect(watched[f.id]).toEqual(['GLOBAL_POSITION_INT'])
    // on the ground and not armed everything ahead is within the margins: nothing is drawn, and nothing warned of
    await fly(5, false)
    expect(added('objects')).toEqual([])
    expect(added('hudItem')).toEqual([])
    expect(patches.at(-1)![2]).toMatchObject({ '#state': 'Standby', '#agl': { html: '500<span class="unit">m</span>' }, '#reach': { text: '–' } })
    expect(told.at(-1)![2]).toMatchObject({ standby: true, clearances: [] })
    expect(calls.filter(([, m]) => m === 'notify')).toEqual([])
    await fly(20)
    expect(manager.status.get(f.id)).toMatchObject({ state: 'running', errors: [] })
    expect(added('html')[0]!.value).toMatchObject({ script: 'app://tgcs/plugins/terrain-radar/page.js' })
    // bands are 200 m deep: the fourth is the first whose middle is over the ridge, 600 m on, 30 s at 20 m/s
    expect(added('hudItem').map((c) => c.value)).toEqual([{ label: 'TERRAIN', place: 'top-right', text: '30 s', tone: 'bad' }])
    expect(added('reading').map((c) => [c.key, c.value])).toEqual([['clearance', 10]])
    const drawn = added('objects')[0]!.value as { objects: { id: string; color?: string; polygon?: unknown[]; line?: unknown[] }[]; on: string[] }
    expect(drawn.on).toEqual(['fly'])
    expect(drawn.objects.filter((o) => o.color === '#ff4d42').length).toBeGreaterThan(BEARINGS)
    expect(drawn.objects.at(-1)).toMatchObject({ id: 'edge' })
    expect(patches.at(-1)![2]).toMatchObject({ '#state': 'Terrain Ahead', '#tag': { class: 'tag near' }, '#agl': { html: '500<span class="unit">m</span>' }, '#lowest': { html: '10<span class="unit">m</span>' }, '#reach': { html: '30<span class="unit">s</span>' } })
    expect(told.at(-1)![2]).toMatchObject({ range: 2000, track: 0, reach: 600, reachText: '30 s', standby: false, bearings: BEARINGS, bands: BANDS })
    // told once, however long the ridge stays ahead; and reading the ground is all it asks of the app
    expect(calls.filter(([, m]) => m === 'notify').map((c) => c[2])).toEqual([['Terrain ahead: 30 s', 'warning']])
    expect(calls.filter(([, m]) => !['getSetting', 'elevation', 'notify'].includes(m))).toEqual([])

    // no elevation data: every cell is drawn as unknown, and nothing is called clear
    ground = () => null
    await fly(2)
    const unknown = (added('objects')[0]!.value as typeof drawn).objects
    expect(unknown.filter((o) => o.color === '{map.radar.ground}')).toHaveLength(BEARINGS * BANDS)
    expect(patches.at(-1)![2]).toMatchObject({ '#state': 'No Data', '#agl': { text: '–' }, '#lowest': { text: '–' }, '#reach': { text: '–' } })
    expect(added('hudItem')).toEqual([])
    expect(added('reading')).toEqual([])

    // its position goes stale: the fan goes
    await vi.advanceTimersByTimeAsync(8000)
    expect(added('objects')).toEqual([])
    expect(told.at(-1)![2]).toBeNull()
  })
})
describe('what a plugin is sent', () => {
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
})
describe('the interface of api 3: a native part, and what a plugin offers', () => {
  const native = (id: string, plugin: Plugin): PluginFile => ({ ...file(id, plugin), manifest: manifest.parse({ name: id, native: 'native.cjs', permissions: ['native', 'connect'], api: 3 }) })
  /** A manager whose native parts are started by `start`. */
  const withNative = (start: (f: PluginFile) => Promise<void>, stopped: string[] = []) => {
    manager.close()
    manager = new PluginManager({
      createWorker: (f) => {
        let out: (m: FromPlugin) => void = () => undefined
        let alive = true
        const take = startRuntime({ post: (m) => { queueMicrotask(() => { if (alive) out(structuredClone(m)) }) }, load: (main) => Promise.resolve({ default: modules.get(main)! }) })
        return { post: (m) => { const c = structuredClone(m); queueMicrotask(() => { if (alive) take(c) }) }, onMessage: (cb) => { out = cb }, onError: () => undefined, terminate: () => { alive = false; ended.push(f.id) } }
      },
      call: (f, method, args) => { calls.push([f.id, method, args]); return answers[method] },
      watch: () => undefined, log: (_, t) => { logs.push(t) }, changed: () => undefined, native: { start, stop: (id) => { stopped.push(id) } },
    })
  }
  it('plugin.json: a native part is a file of the plugin, and needs its permission', () => {
    expect(manifest.safeParse({ name: 'N', native: 'native.cjs', permissions: ['native'] }).success).toBe(true)
    expect(manifest.safeParse({ name: 'N', native: 'native.cjs' }).success).toBe(false)
    expect(manifest.safeParse({ name: 'N', native: '../native.js', permissions: ['native'] }).success).toBe(false)
    expect(manifest.safeParse({ name: 'N', native: '/usr/bin/x.js', permissions: ['native'] }).success).toBe(false)
    expect(API).toBe(3)
  })
  it('the native part is started before the plugin, talks both ways, and is stopped with it', async () => {
    const order: string[] = [], heard: unknown[] = [], stopped: string[] = []
    let started!: () => void
    withNative(() => { order.push('native'); return new Promise<void>((done) => { started = done }) }, stopped)
    const f = native('radio', { init: () => void order.push('init'), loaded: (host) => { host.native.onMessage((d) => { heard.push(d) }); void host.native.send({ go: 1 }) } })
    manager.set([f], () => true)
    await tick()
    expect(order).toEqual(['native'])
    // what it says before the plugin listens waits for it
    manager.native('radio', { early: true })
    started()
    await tick()
    manager.native('radio', new Uint8Array([1, 2]))
    await tick()
    expect(order).toEqual(['native', 'init'])
    expect(heard).toEqual([{ early: true }, new Uint8Array([1, 2])])
    expect(calls).toContainEqual(['radio', 'nativeSend', [{ go: 1 }]])
    manager.set([f], () => false)
    await vi.advanceTimersByTimeAsync(1500)
    expect(stopped).toEqual(['radio'])
  })
  it('one whose native part does not start, or ends by itself, is failed with the reason', async () => {
    withNative((f) => (f.id === 'never' ? Promise.reject(new Error('There is no file native.cjs')) : Promise.resolve()))
    const loaded = vi.fn()
    manager.set([native('never', { loaded }), native('dies', {})], () => true)
    await tick()
    expect(loaded).not.toHaveBeenCalled()
    expect(manager.status.get('never')).toMatchObject({ state: 'failed', errors: ['Its native part did not start: There is no file native.cjs'] })
    expect(manager.status.get('dies')!.state).toBe('running')
    manager.nativeLog('dies', 'TypeError: x is not a function', true)
    manager.nativeEnded('dies', 1, 'TypeError: x is not a function')
    expect(manager.status.get('dies')).toMatchObject({ state: 'failed', errors: ['TypeError: x is not a function', 'Its native part ended with code 1: TypeError: x is not a function'] })
    expect(ended).toContain('dies')
  })
  it('without anything to run it (a browser) a plugin with a native part does not start', async () => {
    manager.set([native('here', {})], () => true)
    await tick()
    expect(manager.status.get('here')).toMatchObject({ state: 'failed', errors: ['Its native part did not start: A plugin with a native part runs in the desktop app alone'] })
  })
  it('a vehicle and a video are offered with the permission connect, and taken back by what the app answered', async () => {
    answers = { linkOffer: { id: 'p:1', connected: true }, videoOffer: { id: 'p:2' } }
    let got: unknown
    manager.set([file('offers', { loaded: async (host) => {
      const l = await host.link.offer({ name: 'Radio', url: 'udp://127.0.0.1:14990' }), v = await host.video.offer({ name: 'Radio', url: 'rtsp://127.0.0.1:8560/x' })
      got = l.connected
      await l.withdraw()
      await v.withdraw()
    } }, ['connect']), file('may-not', { loaded: (host) => host.link.offer({ name: 'x', url: 'udp://127.0.0.1:1' }).then(() => undefined, (e: Error) => { logs.push(e.message) }) })], () => true)
    await tick()
    await tick()
    expect(got).toBe(true)
    expect(calls).toEqual([['offers', 'linkOffer', [{ name: 'Radio', url: 'udp://127.0.0.1:14990' }]], ['offers', 'videoOffer', [{ name: 'Radio', url: 'rtsp://127.0.0.1:8560/x' }]], ['offers', 'offerWithdraw', ['p:1']], ['offers', 'offerWithdraw', ['p:2']]])
    expect(logs).toEqual(['linkOffer needs the permission connect in plugin.json'])
  })
})

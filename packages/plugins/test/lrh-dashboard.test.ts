/** The LRH Dashboard (examples/lrh-dashboard): what it shows, what it samples, and the whole of it against a made-up app. Its sums are in lrh-sums.test.ts. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { manifest, type PageEvent, type PagePatch, type Plugin } from '../src/api.ts'
import { PluginManager } from '../src/host.ts'
import type { FromPlugin } from '../src/protocol.ts'
import { startRuntime } from '../src/runtime.ts'
import { aircraftOf, axisOf, LiveFlight, mean, unitsOf } from '../examples/lrh-dashboard/flight.js'
import { bingo, bingoBanner, compare, live, signed, top } from '../examples/lrh-dashboard/view.js'
import { parsePps } from '../examples/lrh-dashboard/calc/pps.js'
import { translator } from '../examples/lrh-dashboard/words.js'
import json from '../examples/lrh-dashboard/plugin.json' with { type: 'json' }

const row = (r: object) => ({ label: 'WP 3', item: 3, alongKm: 1, homeKm: 1, arrival: 40, bingo: 25, slack: 15, status: 'ok', airspeed: 18, arrivalVolts: 22, bingoVolts: 21, ...r })
const result = (r: object) => ({ rows: [row({})], now: undefined, pointOfNoReturn: undefined, moMode: false, rangeHomeKm: 30, problem: undefined, notes: [], ...r })
// a made-up aircraft: 100 W at any speed, 100 Wh of battery
const PPS = `Airspeed (m/s),Range (km),Endurance (h),Total Drag (N),Efficiency (Wh/km),Power (W),,AUW,Cruise Speed,Prop,Motor
10,36,1,3.5,2.7777777777777777,100,,2,20,"<b>10x6",M&M
30,108,1,1.5,0.9259259259259259,100
`
const CS = {
  connected: true, armed: true, mode: 'AUTO', battery_voltage: 24, current: 5, watts: 120, battery_usedmah: 1000, battery_remaining: 80, groundspeed: 20, airspeed: 20, climbrate: 0, DistToHome: 3000,
  battery_whperkm: 1.7, battery_mahperkm: 69, linkqualitygcs: 97, rssi: 200, remrssi: 190, roll: 1, pitch: 2, ch3percent: 40, lat: 1, lng: 1.01, altasl: 200, wpno: 1, wind_vel: 0, wind_dir: 0, HomeLocation: { lat: 1, lng: 1, alt: 100 },
}
const SI = unitsOf()

describe('what it shows', () => {
  it('says the worst first on the bingo banner', () => {
    expect(bingoBanner(result({}))).toEqual({ level: 'ok', text: 'Every waypoint stays above bingo; 40% left at WP 3' })
    expect(bingoBanner(result({ pointOfNoReturn: row({ status: 'below' }) })).text).toBe('Point of no return at WP 3: arrives below bingo')
    expect(bingoBanner(result({ now: row({ status: 'below', arrival: 18 }), pointOfNoReturn: row({}) }))).toEqual({ level: 'short', text: 'BELOW BINGO: 18% left, 25% needed to get home' })
    expect(bingoBanner(result({ moMode: true })).text).toBe('MO MODE: no reserve, no regrets')
    expect(bingoBanner(result({ moMode: true, pointOfNoReturn: row({ status: 'unreachable' }) })).text).toBe('MO MODE  ·  Point of no return at WP 3: the wind is stronger than the airspeed')
    expect(bingoBanner(result({ rows: [] })).text).toBe('The mission has no waypoints')
  })
  it('signs a difference, with +0 for what rounds to nothing', () => {
    expect([signed(3.26, 1), signed(-3.26, 1), signed(-0.04, 1), signed(NaN, 1)]).toEqual(['+3.3', '-3.3', '+0.0', '–'])
  })
  it('gives a chart at least its height, from 0 where it counts from 0', () => {
    const list = [{ t: 0, v: 23.8 }, { t: 1, v: 23.9 }]
    const [low, high] = axisOf([list], 1, false)!
    expect((low + high) / 2).toBeCloseTo(23.85)
    expect(high - low).toBeCloseTo(1.16)
    expect(axisOf([list], 2, true)![0]).toBe(0)
    expect(axisOf([[]], 2, true)).toBeUndefined()
    expect(mean(list)).toBeCloseTo(23.85)
  })
  it('puts every part that changes in its HTML, with the names of an export as text', () => {
    const flight = new LiveFlight(), t = translator('en-US'), pps = parsePps(PPS, '<i>x')
    for (let s = 0; s <= 12; s += 0.25) flight.sample(s, 'a', aircraftOf(CS, SI), 5000, pps)
    const state = { t, tab: 'live', set: { margin: 0, chemistry: 'LiIon', cells: 0, parallel: 1, milliohm: 8, liveR: true }, flight, pps, file: '<i>x.csv', pasting: false, mission: {}, bingo: { details: 'Vehicle mission · no wind', result: result({ pointOfNoReturn: row({ status: 'below' }) }) } }
    for (const view of [live(state), bingo(state), compare(state), top(state)]) {
      expect(view.html).not.toContain('undefined')
      for (const [id, part] of Object.entries(view.parts) as [string, string | { text?: string; html?: string }][]) {
        expect(view.html).toContain(` id="${id.slice(1)}"`)
        if (typeof part === 'object' && part.html) expect(view.html).toContain(part.html)
      }
    }
    expect(compare(state).html).toContain('&lt;i&gt;x · AUW 2.00 kg · &lt;b&gt;10x6 on M&amp;M')
    expect(top(state).html).toContain('PPS: &lt;i&gt;x.csv · 100 Wh · 10 to 30 m/s')
    expect(compare(state).html).toMatch(/Steady at 20\.0 m\/s/)
  })
  it('speaks the app’s languages, values that are texts too included', () => {
    const t = translator('de-AT')
    expect([t('Load PPS'), t('At home: 14.4 km of range left'), t('MO MODE  ·  The wind is stronger than the airspeed: home is out of reach')]).toEqual(['PPS laden', 'Bei Home: noch 14.4 km Reichweite', 'MO MODE  ·  Der Wind ist stärker als die Airspeed: Home ist außer Reichweite'])
    expect(t('Not steady: Not armed. The table holds until level, straight, steady flight.')).toMatch(/^Nicht stetig: Nicht scharf/)
    const state = { t, set: {}, pps: {}, mission: {}, flight: new LiveFlight(), bingo: { details: 'PLAN screen · no wind · One. Two.', result: result({ notes: ["Descents give nothing back, and turns at the waypoints aren't counted.", 'Two.'] }) } }
    expect(bingo(state).parts['#details']).toMatch(/^PLAN-Ansicht · kein Wind · Sinkflüge .* Two\.$/)
    expect([t('Raptor'), translator('pt')('Load PPS'), translator('en-US')('Load PPS')]).toEqual(['Raptor', 'Load PPS', 'Load PPS'])
  })
})

describe('sampling', () => {
  it('keeps 60 s, and forgets the flight as the link goes', () => {
    const flight = new LiveFlight()
    for (let t = 0; t <= 70; t++) flight.sample(t, 'a', aircraftOf(CS, SI), 5000, undefined)
    expect(flight.points.volts[0].t).toBe(10)
    expect(flight.estimate!.leftMah).toBe(4000)
    flight.sample(71, 'a', undefined, 5000, undefined)
    expect(flight.estimate).toBeUndefined()
    expect(flight.points.volts.at(-1).t).toBe(70)
    flight.sample(72, 'b', aircraftOf(CS, SI), 5000, undefined)
    expect(flight.points.volts).toHaveLength(1)
  })
  it('counts in meters whatever units the app shows', () => {
    const feet = unitsOf({ distunits: 'Feet', altunits: 'Feet', speedunits: 'knots' })
    const shown = { ...CS, groundspeed: 20 * 1.94384449, airspeed: 20 * 1.94384449, DistToHome: 3000 * 3.2808399, altasl: 200 * 3.2808399 }
    const a = aircraftOf(shown, feet)
    expect([a.speed, a.airspeed, a.home, a.altasl].map((v) => Number(v.toFixed(9)))).toEqual([20, 20, 3000, 200])
    expect(aircraftOf({}, SI)).toMatchObject({ volts: 0, speed: 0, armed: false, mode: '' })
  })
})

describe('in the app', () => {
  const VEHICLE = { key: 'L1/1/1', sysid: 1, compid: 1, firmware: 'ArduPlane' }
  const item = (command: number, lng: number, alt: number) => ({ command, frame: 3, p1: 0, p2: 0, p3: 0, p4: 0, lat: lng && 1, lng, alt })
  const MISSION = [item(16, 1, 100), item(16, 1.05, 50), item(20, 0, 0)]
  let manager: PluginManager, settings: Map<string, string>, calls: string[], patches: PagePatch[], answers: Record<string, unknown>
  const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms)
  const screen = () => [...manager.contributions.values()].find((c) => c.kind === 'screen')!
  const html = () => ([...manager.contributions.values()].find((c) => c.kind === 'html')!.value as { html: string }).html
  const press = (e: Partial<PageEvent>) => { manager.press('lrh', (screen().value as { onEvent: never }).onEvent, { name: '', type: 'click', data: {}, ...e }) }
  /** the last that was said of a part of the page */
  const last = (id: string) => patches.findLast((p) => id in p)?.[id]
  /** what an element of the page holds after all that was said, as HTML */
  const reads = (id: string): string | undefined => {
    const inside = (page: string) => new RegExp(` id="${id}"[^>]*>(.*?)</(?:span|p|div|tbody|button)>`, 's').exec(page)?.[1]
    let now = inside(html())
    for (const p of patches) {
      const view = p['#view'] as { html: string } | undefined, own = p[`#${id}`]
      if (view) now = inside(view.html)
      if (own !== undefined) now = typeof own === 'string' ? own : own.text ?? own.html ?? now
    }
    return now
  }
  const message = (name: string, data: object, vehicle = VEHICLE) => { manager.message('lrh', { t: 'message', name, vehicle, time: 0, data } as never) }
  const run = async () => {
    const { default: plugin } = (await import('../examples/lrh-dashboard/index.js')) as { default: Plugin }
    manager = new PluginManager({
      createWorker: () => {
        let out: (m: FromPlugin) => void = () => undefined, alive = true
        const take = startRuntime({ post: (m) => { queueMicrotask(() => { if (alive) out(structuredClone(m)) }) }, load: () => Promise.resolve({ default: plugin }) })
        return { post: (m) => { const c = structuredClone(m); queueMicrotask(() => { if (alive) take(c) }) }, onMessage: (cb) => { out = cb }, onError: () => undefined, terminate: () => { alive = false } }
      },
      call: (_, method, args) => {
        calls.push(method)
        const a = answers[method]
        return typeof a === 'function' ? (a as (...x: unknown[]) => unknown)(...args) : a
      },
      watch: () => undefined, log: () => undefined, changed: () => undefined, patch: (_, __, patch) => { patches.push(patch as PagePatch) }, tell: () => undefined,
    })
    manager.setVehicles(VEHICLE, [VEHICLE])
    manager.setState(CS, true)
    manager.set([{ id: 'lrh', main: 'app://tgcs/plugins/lrh-dashboard/index.js', manifest: manifest.parse(json) }], () => true)
    await wait(1500)
    expect(manager.status.get('lrh')).toMatchObject({ state: 'running', errors: [] })
  }
  beforeEach(() => {
    vi.useFakeTimers()
    // the plugin keeps its state in its module, as the worker of its own it has
    vi.resetModules()
    settings = new Map(); calls = []; patches = []
    answers = {
      getSetting: (k: string) => settings.get(k), setSetting: (k: string, v: string | null) => { if (v === null) settings.delete(k); else settings.set(k, v) },
      getParam: (n: string) => ({ BATT_CAPACITY: 5000, AIRSPEED_CRUISE: 20 })[n], missionRead: MISSION, planItems: [],
    }
  })
  afterEach(() => {
    expect(manager.status.get('lrh')!.errors).toEqual([])
    manager.close()
    vi.useRealTimers()
  })
  const loadPps = async () => {
    press({ type: 'submit', name: 'export', fields: { text: PPS } })
    await wait(50)
  }

  it('is there with the aircraft’s values, which go on as it flies', async () => {
    await run()
    expect(screen().value).toMatchObject({ title: 'LRH' })
    expect(html()).toContain('data-stat="Battery">80%<')
    await wait(4000)
    expect(['s-home', 's-mode', 's-range'].map(reads)).toEqual(['3.0 km', 'AUTO · Armed', '57.6 km'])
    expect(reads('banner')).toBe('The range left is 19.2× the distance to home')
    patches = []
    manager.setState({ connected: false }, false)
    await wait(300)
    expect(last('#banner')).toEqual({ text: 'Not connected', class: 'banner unknown' })
  })
  it('sends only what changed', async () => {
    await run()
    await wait(2000)
    patches = []
    await wait(250)
    expect(last('#s-battery')).toBeUndefined()
    manager.setState({ battery_remaining: 79 }, false)
    await wait(250)
    expect(last('#s-battery')).toBe('79%')
  })
  it('reads the vehicle’s mission as Bingo is opened with an export, and again as it changed; never before', async () => {
    await run()
    await loadPps()
    expect(calls).not.toContain('missionRead')
    press({ name: 'tab', data: { tab: 'bingo' } })
    await wait(1500)
    expect(calls.filter((c) => c === 'missionRead')).toHaveLength(1)
    expect(reads('details')).toMatch(/^Vehicle mission · 6S1P Li-ion/)
    expect(reads('rows')!.match(/<tr/g)).toHaveLength(2)
    await wait(5000)
    message('MISSION_CURRENT', { seq: 1, total: 2 })
    // of fences, and another vehicle's
    message('MISSION_ACK', { type: 0, mission_type: 1 })
    message('MISSION_ACK', { type: 0, mission_type: 0 }, { ...VEHICLE, key: 'L1/2/1' })
    await wait(1000)
    expect(calls.filter((c) => c === 'missionRead')).toHaveLength(1)
    message('MISSION_CURRENT', { seq: 1, total: 3 })
    await wait(1000)
    message('MISSION_ACK', { type: 0, mission_type: 0 })
    await wait(1000)
    expect(calls.filter((c) => c === 'missionRead')).toHaveLength(3)
  })
  it('works nothing out for a page that is not in sight, once its script says when it is', async () => {
    await run()
    const here = () => { press({ type: 'message' as never, message: { here: true } } as never) }
    await loadPps()
    press({ name: 'tab', data: { tab: 'bingo' } })
    here()
    await wait(1000)
    message('MISSION_ACK', { type: 0, mission_type: 0 })
    await wait(3000)
    patches = []; calls = []
    message('MISSION_ACK', { type: 0, mission_type: 0 })
    await wait(3000)
    expect([patches, calls.includes('missionRead')]).toEqual([[], false])
    // back in sight: drawn anew, and the mission that changed is read
    press({ type: 'show' })
    here()
    await wait(500)
    expect(calls).toContain('missionRead')
    expect(reads('details')).toMatch(/^Vehicle mission/)
  })
  it('falls back to the PLAN screen’s mission, and says why', async () => {
    answers['missionRead'] = () => { throw new Error('The vehicle did not answer') }
    answers['planItems'] = MISSION.slice(1)
    for (const [k, v] of [['TXT_homelat', '1'], ['TXT_homelng', '1'], ['TXT_homealt', '328.08399'], ['altunits', 'Feet']] as const) settings.set(k, v)
    await run()
    await loadPps()
    press({ name: 'tab', data: { tab: 'bingo' } })
    await wait(3000)
    expect(reads('details')).toMatch(/^PLAN screen · /)
    expect(reads('failed')).toBe('Mission not read: The vehicle did not answer')
    // once, until it is asked for
    expect(calls.filter((c) => c === 'missionRead')).toHaveLength(1)
    press({ name: 'read' })
    await wait(50)
    expect(calls.filter((c) => c === 'missionRead')).toHaveLength(2)
  })
  it('keeps its settings and the export, and takes what was typed within its limits', async () => {
    await run()
    await loadPps()
    press({ name: 'margin', type: 'change', value: '80' })
    press({ name: 'cells', type: 'change', value: '4' })
    press({ name: 'liveR', type: 'change', value: 'on', checked: true })
    await wait(50)
    expect(JSON.parse(settings.get('settings')!)).toEqual({ margin: 50, cells: 4, liveR: true })
    expect(last('#field-margin')).toMatchObject({ html: expect.stringContaining('value="50"') as string })
    manager.close()
    vi.resetModules()
    await run()
    expect(html()).toContain('PPS: pasted · 100 Wh · 10 to 30 m/s')
    press({ name: 'tab', data: { tab: 'bingo' } })
    await wait(50)
    expect((last('#view') as { html: string }).html).toMatch(/<option value="4" selected>/)
    press({ name: 'clear' })
    await wait(50)
    expect(settings.has('pps')).toBe(false)
    expect((last('#view') as { html: string }).html).toContain('No PPS export loaded')
  })
  it('says why a file could not be loaded, and keeps the one it has', async () => {
    const said: unknown[][] = []
    answers['message'] = (...a: unknown[]) => { said.push(a) }
    await run()
    await loadPps()
    press({ type: 'submit', name: 'export', fields: { text: 'a,b\n1,2\n3,4\n' } })
    await wait(50)
    expect(said).toEqual([['LRH Dashboard', 'Could not load pasted: A PPS export needs Airspeed (m/s) and Power (W) columns.']])
    expect(JSON.parse(settings.get('pps')!)).toEqual({ name: 'pasted', text: PPS })
  })
})

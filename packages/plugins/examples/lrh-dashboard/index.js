// The Long Range Hooligans' dashboard: is there enough left to get home? A screen with three tabs. Live: the last minute of the
// battery, the efficiency and the link, and the range left against the distance home. Bingo: the battery to turn for home with at
// each waypoint, from a PPS export. PPS: the aircraft beside what that export predicted.
//
// This file runs in the plugin's worker, whichever screen is open, so that a minute of flight is there as the screen is opened. It
// samples `host.cs` four times a second (flight.js) and gives the numbers to calc/, which knows nothing of the app. view.js makes the
// page of them, here in the worker: the page works without a script of its own, and page.js only reads the file that is picked.
import { aircraftBingo, vehicleMission } from './calc/aircraft.js'
import { CHEMISTRIES } from './calc/battery.js'
import { parsePps } from './calc/pps.js'
import { missionRoute } from './calc/route.js'
import { aircraftOf, LiveFlight, unitsOf } from './flight.js'
import { bingo, compare, CSS, field, live, top } from './view.js'
import { translator } from './words.js'

const PARAMS = ['BATT_CAPACITY', 'AIRSPEED_CRUISE', 'TRIM_ARSPD_CM', 'RTL_ALTITUDE', 'ALT_HOLD_RTL', 'WP_LOITER_RAD']
/** `cells` 0: worked out from the voltage. `milliohm`: of a cell. `liveR`: the resistance the throttle steps show, once they do. */
const DEFAULTS = { margin: 20, chemistry: 'LiIon', cells: 0, parallel: 1, milliohm: 8, liveR: false }
const LIMITS = { margin: [0, 50], cells: [0, 24], parallel: [1, 12], milliohm: [0, 200] }
/** s: a page that has not said so for as long is not in sight */
const SEEN = 3
/** s a page needs to take its HTML, which what changes in the meantime may come before */
const SETTLE = 1

let host, screen, t = (text) => text, units = unitsOf(), params = {}
let set = { ...DEFAULTS }, flight = new LiveFlight(), tab = 'live', pasting = false
/** the PPS export and its file's name */
let pps, file = ''
/** the vehicle's mission: what was read, whether it may be another by now, and why it could not be read. `total`: its items by MISSION_CURRENT */
let mission = {}
/** the PLAN screen's, for when the vehicle has none */
let plan
let of, wasBingo = 0, wasPolled = 0
/** what the page shows, by selector; how its tab was last made; and from when on only what changes is sent */
let shown = {}, kind = '', settled = 0
let seen = -Infinity, scripted = false

const now = () => performance.now() / 1000
const key = () => host.vehicle?.key
/** A page without a script can't say that it is in sight, and is drawn for always. */
const inSight = () => !scripted || now() - seen < SEEN
const why = (e) => (e instanceof Error ? e.message : String(e))

// ---- what is shown

const views = { live, bingo, pps: compare }
const state = () => ({ t, tab, set, flight, pps, file, pasting, mission, bingo: of })
/** All of it, as HTML: as the screen is made, and as it comes into sight, since a page out of sight got none of the changes. */
function page() {
  const s = state(), bar = top(s), view = views[tab](s)
  screen.page(`${bar.html}<div id="view" role="tabpanel">${view.html}</div>`, CSS, 'page.js')
  shown = { ...bar.parts, ...view.parts }
  kind = view.kind
  settled = now() + SETTLE
}
/** What is no longer as the page has it. */
function draw() {
  const s = state(), bar = top(s), view = views[tab](s), parts = { ...bar.parts, ...view.parts }
  let patch = parts
  if (view.kind !== kind) patch = { ...bar.parts, '#view': { html: view.html } }
  else if (now() > settled) patch = Object.fromEntries(Object.entries(parts).filter(([name, part]) => JSON.stringify(part) !== JSON.stringify(shown[name])))
  shown = parts
  kind = view.kind
  if (Object.keys(patch).length) screen.update(patch)
}

// ---- the mission

/** From the vehicle, once for each time: as Bingo is opened, as its mission changed, and as it is asked for. Permission: mission.write, which reading needs too. */
async function readMission() {
  const from = key(), mine = mission
  if (from === undefined || mine.reading) return
  Object.assign(mine, { reading: true, stale: false, asked: true, error: '' })
  draw()
  try {
    mine.items = await host.mission.read()
  } catch (e) {
    mine.error = why(e)
  }
  mine.reading = false
  // another vehicle was selected meanwhile: this was the former one's
  if (mine === mission) work()
}
/** The PLAN screen's mission, and its home. With the fence or the rally points open there it can't be had, and the last one stays. */
async function readPlan() {
  const [lat, lng, alt] = (await Promise.all(['TXT_homelat', 'TXT_homelng', 'TXT_homealt'].map((k) => host.settings.get(k)))).map((v) => Number(v) || 0)
  try {
    plan = { home: { lat, lng, alt: alt / units.alt }, items: await host.plan.items() }
  } catch { /* the last one */ }
}
/** The bingo levels as they are now. */
function work() {
  wasBingo = now()
  const a = flight.aircraft, ardupilot = host.vehicle !== undefined && host.vehicle.firmware !== 'PX4'
  const own = mission.items && vehicleMission(mission.items, ardupilot, a?.homeAt), flown = own ?? (plan?.items.length ? plan : undefined)
  of = pps && flown && aircraftBingo({
    pps, source: own ? 'Vehicle mission' : 'PLAN screen', mission: flown, profile: missionRoute(flown), ardupilot: own !== undefined && ardupilot, margin: set.margin,
    battery: { chemistry: set.chemistry, cells: set.cells, parallel: set.parallel, cellMilliohm: set.milliohm, liveResistance: set.liveR }, param: (name) => params[name],
    live: a && (a.lat !== 0 || a.lng !== 0) ? { ...a, usedWh: a.usedWh > 0 ? a.usedWh : (a.usedMah / 1000) * a.volts } : undefined,
    resistance: { ohm: flight.resistance.ohm, steps: flight.resistance.steps.length },
  })
  draw()
}

// ---- the PPS export, kept with the plugin's settings: a file can be read only as it is picked

const parse = (name, text) => parsePps(text, name.replace(/\.[^.]+$/, ''))
async function load(name, text, failed) {
  try {
    if (failed) throw new Error(failed)
    pps = parse(name, text)
  } catch (e) {
    return host.ui.message('LRH Dashboard', t(`Could not load ${name}: ${t(why(e))}`))
  }
  file = name
  pasting = false
  if (tab === 'bingo') await readPlan()
  work()
  await host.settings.set('pps', JSON.stringify({ name, text }))
}

// ---- the person

const clamp = (v, [low, high], otherwise) => (Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : otherwise)
/** The settings as they may be, whatever was kept or typed. */
const checked = (s) => ({
  margin: clamp(s.margin, LIMITS.margin, DEFAULTS.margin), chemistry: CHEMISTRIES.includes(s.chemistry) ? s.chemistry : DEFAULTS.chemistry,
  cells: s.cells === 1 ? 0 : clamp(s.cells, LIMITS.cells, 0), parallel: clamp(s.parallel, LIMITS.parallel, 1), milliohm: clamp(s.milliohm, LIMITS.milliohm, DEFAULTS.milliohm), liveR: s.liveR === true,
})
function onEvent(e) {
  seen = now()
  if (e.type === 'show') return void start()
  if (e.type === 'submit' && e.name === 'export') return void load('pasted', e.fields?.text ?? '')
  if (e.type === 'click') {
    if (e.name === 'tab' && Object.hasOwn(views, e.data.tab)) {
      tab = e.data.tab
      if (tab === 'bingo') return void poll().then(work)
    } else if (e.name === 'paste') pasting = !pasting
    else if (e.name === 'clear') {
      pps = undefined
      file = ''
      of = undefined
      void host.settings.set('pps', null)
    } else if (e.name === 'read') return void readMission()
    return draw()
  }
  if (e.type !== 'change' || !Object.hasOwn(DEFAULTS, e.name)) return
  const value = e.name === 'liveR' ? e.checked : e.name === 'chemistry' || e.value === '' ? e.value : Number(e.value)
  set = checked({ ...set, [e.name]: value })
  // only what differs from the defaults, so that one that was never changed follows them
  void host.settings.set('settings', JSON.stringify(Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== DEFAULTS[k]))))
  // what was typed may not be what was taken
  if ((e.name === 'margin' || e.name === 'milliohm') && set[e.name] !== value) screen.update(field(e.name, state()))
  work()
}
function onMessage(m) {
  seen = now()
  scripted = true
  if (typeof m?.name === 'string') void load(m.name, String(m.text ?? ''), m.error)
}

/** What can only be asked for: the app's settings, the vehicle's parameters, and the plan while it is what Bingo shows. */
async function poll() {
  wasPolled = now()
  const names = ['distunits', 'altunits', 'speedunits'], is = await Promise.all(names.map((n) => host.settings.get(n)))
  units = unitsOf(Object.fromEntries(names.map((n, i) => [n, is[i]])))
  params = Object.fromEntries((await Promise.all(PARAMS.map((n) => host.params.get(n)))).map((v, i) => [PARAMS[i], v]))
  if (tab === 'bingo' && pps && !(mission.items?.length > 1)) await readPlan()
}
/** As the screen is made, and as it comes into sight. */
async function start() {
  t = translator((await host.settings.get('language')) || navigator.language)
  page()
}
function sample() {
  // the values come with what the aircraft says; a link that was lost leaves the vehicle there, not connected
  const aircraft = host.vehicle && host.cs.connected !== false ? aircraftOf(host.cs, units) : undefined
  flight.sample(now(), key(), aircraft, params.BATT_CAPACITY ?? 0, pps)
}

export default {
  loopRateHz: 4,

  async loaded(h) {
    host = h
    const [settings, kept] = await Promise.all(['settings', 'pps'].map((k) => host.settings.get(k)))
    try { set = checked({ ...DEFAULTS, ...JSON.parse(settings || '{}') }) } catch { /* as they were */ }
    try {
      const { name, text } = JSON.parse(kept || '{}')
      if (text) [pps, file] = [parse(name, text), name]
    } catch { /* not one any more */ }
    await poll()
    sample()
    screen = host.ui.addScreen({ id: 'main', title: 'LRH', icon: 'batt' })
    await start()
    screen.onEvent(onEvent)
    screen.onMessage(onMessage)
    host.onVehicle(() => {
      mission = {}
      params = {}
      void poll()
    })
    // what tells of another mission in the vehicle: it took one, or counts more or fewer items. Permission: vehicle.read
    host.mavlink.subscribe(['MISSION_ACK', 'MISSION_CURRENT'], ({ name, vehicle, data }) => {
      if (vehicle.key !== key()) return
      if (name === 'MISSION_ACK') {
        if (Number(data.type) === 0 && !data.mission_type) mission.stale = true
        return
      }
      const total = Number(data.total) || 0
      if (mission.total !== undefined && total !== mission.total) mission.stale = true
      mission.total = total
    })
  },

  loop() {
    sample()
    if (now() - wasPolled >= (inSight() ? 1 : 5)) void poll()
    if (!inSight()) return
    if (tab === 'bingo') {
      if (pps && flight.aircraft && !mission.reading && (mission.stale || !mission.asked)) void readMission()
      if (now() - wasBingo >= 1) work()
    } else draw()
  },
}

// Terrain Radar: the ground ahead of the aircraft, colored by how far below it is. The example that comes with TitanGCS: copy the
// folder, rename it, and change it. docs/plugins.md is the guide, and says what each `host` call does.
//
// This file runs in the plugin's worker, whichever screen is open. Twice a second it takes the aircraft's place, height and track,
// lays a fan of cells ahead of it (radar.js), asks the app for the ground under each, and shows the result four ways: on the FLY
// map, in a tab of FLY (whose picture page.js draws), as a line on the HUD when terrain is on the track, and as a dashboard value.
import { BANDS, BEARINGS, SPREAD, ahead, fan, levelOf, motion } from './radar.js'

// the colors the theme gives the app's own radar, by their tokens: the fan follows the theme, on the map and in the tab
const COLORS = { warning: '#ff4d42', caution: '#ff9d0a', clear: '#1fd286', unknown: '{map.radar.ground}' }
const RANGES = [1000, 2000, 5000, 10000]
/** ms: a place older than this is no place to draw a fan from */
const STALE = 5000
/** ms without terrain on the track before the next warning is a new one */
const QUIET = 10000

let host, tab, hud, value
const DEFAULTS = { range: 2000, caution: 50, warning: 20, map: true, alerts: true }
let set = { ...DEFAULTS }
/** the selected vehicle's last GLOBAL_POSITION_INT, and when it came */
let at
/** what the tab shows now, kept for when it comes back into sight */
let view = {}
let busy = false, warned = false, lastWarning = 0

// The page's look: surfaces told apart by their fill, with no lines around them. The readings are a column at the left, the scope
// a stage beside them with its state at the top left and its key at the bottom left, and the settings one bar under both, so that
// nothing has to scroll in a tab that is low. The app gives a page its theme as CSS variables (docs/plugins.md): the short ones
// (--k the window, --p1 to --p4 the fills above it, --t1 to --t3 text, --cy the accent) and every token as --tk-…
const CSS = `
/* red, amber and green of the radar's own, a shade deeper on a light theme; the rest is the theme's */
:root{--near:light-dark(#d92d20,#ff4d42);--middle:light-dark(#d97706,#ff9d0a);--far:light-dark(#0f9d63,#1fd286);--rows:var(--p2);--control:var(--p3);--sep:color-mix(in srgb,var(--t1) 7%,transparent)}
body{padding:8px;display:grid;grid-template:"side" minmax(0,1fr) "bar" auto/minmax(0,1fr);gap:8px;overflow:hidden;font-variant-numeric:tabular-nums}
/* the scope: not there without a script to draw it */
.scope{grid-area:scope;display:none;position:relative;min-height:0;overflow:hidden;border-radius:8px;background:var(--rows)}
.scope canvas{position:absolute;inset:0;width:100%;height:100%}
.tag{position:absolute;left:12px;top:12px;display:flex;align-items:center;gap:8px;height:28px;padding:0 12px;border-radius:4px;background:var(--control);font-weight:600;white-space:nowrap}
.dot{width:8px;height:8px;border-radius:50%;background:var(--t3);flex:none}
.tag.far .dot{background:var(--far)}.tag.near .dot{background:var(--near)}
.key{position:absolute;left:12px;bottom:10px;display:flex;flex-direction:column;gap:3px;font-size:11px;line-height:1.3;color:var(--t2)}
.key span{display:flex;align-items:center;gap:6px}.key .dot{width:7px;height:7px}
.dot.warning{background:var(--near)}.dot.caution{background:var(--middle)}.dot.clear{background:var(--far)}
.live{grid-template:"side scope" minmax(0,1fr) "bar bar" auto/minmax(150px,22%) minmax(0,1fr)}
.live .scope{display:block}
/* the readings: one surface, a third of it each, the figure under its name */
.side{grid-area:side;display:flex;flex-direction:column;min-height:0;overflow:hidden;border-radius:8px;background:var(--rows)}
.read{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:2px;padding:4px 14px}
.read+.read{box-shadow:inset 0 1px 0 var(--sep)}
.read>span:first-child{font-size:12px;color:var(--t2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.value{font-size:24px;line-height:1.1;font-weight:600;white-space:nowrap}
.value.off{color:var(--t3);font-weight:400}
.value.near{color:var(--near)}.value.middle{color:var(--middle)}.value.far{color:var(--far)}
.unit{margin-left:4px;font-size:13px;color:var(--t2);font-weight:400}
/* the settings: one bar */
.bar{grid-area:bar;display:flex;flex-wrap:wrap;align-items:center;gap:6px 12px;padding:6px 10px 6px 6px;border-radius:8px;background:var(--rows)}
.bar label{display:flex;align-items:center;gap:6px;white-space:nowrap}
.bar .end{margin-left:auto}
/* one of four: the well is the window's fill, the one that is on a control's */
.seg{display:flex;gap:3px;padding:3px;border-radius:8px;background:var(--k)}
.seg button{height:24px;padding:0 7px;border:0;border-radius:6px;background:none;color:var(--t2);white-space:nowrap}
.seg button:hover{color:var(--t1);background:none}
.seg button.on{background:var(--control);color:var(--t1);font-weight:600}
.field{display:inline-flex;align-items:center;height:26px;padding-right:8px;border-radius:4px;background:var(--control)}
.field:focus-within{outline:2px solid var(--cy);outline-offset:1px}
.field input{width:40px;height:100%;padding:0 0 0 6px;border:0;background:none;text-align:right;-moz-appearance:textfield}
.field input:focus-visible{outline:none}
.field input::-webkit-inner-spin-button{display:none}
.field .unit{font-size:inherit}
/* a switch, in the theme's own tokens for one, as the app's switches */
.toggle{position:relative;width:32px;height:18px;flex:none}
.toggle input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer;z-index:1}
.toggle i{position:absolute;inset:0;border-radius:9px;background:var(--tk-switch-track);transition:background .15s}
.toggle i::after{content:"";position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;background:var(--tk-switch-knob);transition:translate .15s,background .15s}
.toggle input:checked+i{background:var(--cy)}
.toggle input:checked+i::after{translate:14px;background:var(--tk-switch-knobOn)}
.toggle input:focus-visible+i{outline:2px solid var(--cy);outline-offset:2px}
/* where the bar is short the margins go by their colors, as the key has them */
@media (max-width:700px){.bar .name{display:none}}
@media (max-width:520px){
  .live{grid-template:"scope" minmax(170px,1fr) "side" auto "bar" auto/minmax(0,1fr)}
  .side{flex-direction:row}.read{padding:8px 12px}.read+.read{box-shadow:inset 1px 0 0 var(--sep)}.value{font-size:20px}
  .bar .end{margin-left:0}
}`

/** The tab's page. Its values are filled in by `show`; what is pressed or changed in it comes to `onEvent` by its `data-on`. */
function page() {
  const range = (r) => `<button data-on="range" data-range="${r}"${r === set.range ? ' class="on"' : ''}>${r / 1000} km</button>`
  const reading = (id, label) => `<div class="read"><span>${label}</span><span id="${id}" class="value off">–</span></div>`
  const margin = (name, label) => `<label><i class="dot ${name}"></i><span class="name">${label}</span><span class="field"><input data-on="${name}" type="number" min="0" max="5000" step="10" value="${set[name]}"><span class="unit">m</span></span></label>`
  const toggle = (name, label, end = '') => `<label${end}>${label}<span class="toggle"><input data-on="${name}" type="checkbox"${set[name] ? ' checked' : ''}><i></i></span></label>`
  tab.page(`
<div class="side">${reading('agl', 'Height Above Ground')}${reading('lowest', 'Lowest Ahead')}${reading('reach', 'Terrain On Track')}</div>
<div class="scope">
  <canvas id="radar"></canvas>
  <div id="tag" class="tag"><i class="dot"></i><span id="state">No Position</span></div>
  <div class="key">
    <span><i class="dot warning"></i><span id="k1">Under ${set.warning} m</span></span>
    <span><i class="dot caution"></i><span id="k2">Under ${set.caution} m</span></span>
    <span><i class="dot clear"></i><span id="k3">Under ${set.caution * 3} m</span></span>
  </div>
</div>
<div class="bar" title="Advisory only. The terrain model has no trees, buildings, masts or wires.">
  <div class="seg">${RANGES.map(range).join('')}</div>
  ${margin('caution', 'Caution')}${margin('warning', 'Warning')}${toggle('map', 'On Map', ' class="end"')}${toggle('alerts', 'Alerts')}
</div>`, CSS, 'page.js')
}

function onEvent(e) {
  // a page that was out of sight got none of the changes: drawn again as things are now
  if (e.type === 'show') { page(); return show(view) }
  const n = Number(e.value)
  if (e.type === 'click' && e.name === 'range' && RANGES.includes(Number(e.data.range))) {
    // one of the range's buttons: its `data-range` comes with the press
    set.range = Number(e.data.range)
    tab.update({ '.seg button': { class: '' }, [`.seg button[data-range="${set.range}"]`]: { class: 'on' } })
  } else if (e.type !== 'change') return
  else if ((e.name === 'caution' || e.name === 'warning') && n >= 0) set[e.name] = n
  else if (e.name === 'map' || e.name === 'alerts') set[e.name] = e.checked === true
  else return
  // the plugin's own settings: kept by the app under the plugin's name. Only what differs from the defaults, so that one that
  // was never changed follows them
  void host.settings.set('settings', JSON.stringify(Object.fromEntries(Object.entries(set).filter(([k, v]) => v !== DEFAULTS[k]))))
  show(view)
}

/** A number with its unit after it, as a row's value. */
const figure = (n, unit, tone = '') => ({ html: `${Math.round(n)}<span class="unit">${unit}</span>`, class: `value ${tone}` })
const none = { text: '–', class: 'value off' }

/** Everything that is shown, from one reading: `{}` for none, and one without `levels` for a vehicle that is not armed (standby). */
function show(v) {
  view = v
  // to the terrain on the track: seconds at this speed, or meters for one that hovers
  const moving = v.speed > 2, reach = v.reach === undefined ? undefined : moving ? `${Math.round(v.reach / v.speed)} s` : `${Math.round(v.reach)} m`
  // what it is doing, in two words, the same words everywhere
  const state = !v.here ? 'No Position' : !v.levels ? 'Standby' : reach ? 'Terrain Ahead' : v.levels.includes('unknown') ? 'No Data' : 'Clear'

  // the tab: its text by CSS selector, and the fan to page.js for its picture
  const level = v.lowest === undefined ? undefined : levelOf(v.lowest, set)
  tab.update({
    '#k1': `Under ${set.warning} m`, '#k2': `Under ${set.caution} m`, '#k3': `Under ${set.caution * 3} m`,
    '#state': state, '#tag': { class: `tag ${reach ? 'near' : state === 'Clear' ? 'far' : ''}` },
    '#agl': v.agl === undefined ? none : figure(v.agl, 'm'),
    '#lowest': v.lowest === undefined ? none : figure(v.lowest, 'm', level === 'warning' ? 'near' : level === 'caution' ? 'middle' : ''),
    '#reach': reach ? figure(moving ? v.reach / v.speed : v.reach, moving ? 's' : 'm', 'near') : state === 'Clear' ? { text: 'Clear', class: 'value far' } : none,
  })
  tab.send(v.here ? {
    clearances: v.clearances ?? [], margins: { caution: set.caution, warning: set.warning }, standby: !v.levels, range: set.range,
    track: v.here.track, reach: v.reach, reachText: reach, bearings: BEARINGS, bands: BANDS, spread: SPREAD,
  } : null)

  // the HUD's line is drawn only while it has text; the dashboard's value is there for a tile
  hud.set(reach ?? '', 'bad')
  value.set(v.lowest)

  // the FLY map: a cell for each that is not clear, and the fan's edge. An empty list takes the group away.
  const cells = !set.map || !v.levels ? [] : v.cells.flatMap((c, i) => (COLORS[v.levels[i]] ? [{ id: `cell${i}`, polygon: c.polygon, color: COLORS[v.levels[i]], opacity: 0.35, width: 0 }] : []))
  const far = !set.map || !v.levels ? [] : v.cells.slice(-BEARINGS)
  const edge = far.length ? [{ id: 'edge', line: [v.here, ...far.map((c) => c.polygon[1]), far.at(-1).polygon[2], v.here], width: 1 }] : []
  host.map.set('fan', [...cells, ...edge], { on: ['fly'] })

  // one message for each time terrain comes onto the track (armed: there is no reading of the ground otherwise), among the
  // vehicle's own: in the Messages list, on the HUD and spoken
  if (reach === undefined) { if (Date.now() - lastWarning > QUIET) warned = false; return }
  lastWarning = Date.now()
  if (!warned && set.alerts) {
    warned = true
    host.ui.notify(`Terrain ahead: ${reach}`, 'warning')
  }
}

/** Nothing to look ahead for on the ground or the water. */
const flies = () => !/rover|sub|boat|tracker/i.test(host.vehicle?.firmware ?? '')

export default {
  loopRateHz: 2,

  async loaded(h) {
    host = h
    try { set = { ...set, ...JSON.parse(await host.settings.get('settings') ?? '{}') } } catch { /* as they were */ }
    tab = host.ui.addTab('terrain', 'Terrain')
    hud = host.hud.addItem({ id: 'terrain', label: 'TERRAIN', place: 'top-right' })
    value = host.dashboard.addValue({ id: 'clearance', label: 'Clearance Ahead', unit: 'm', decimals: 0 })
    page()
    tab.onEvent(onEvent)
    // the vehicle's own message: degrees and meters, whatever units the app shows. Permission: vehicle.read
    host.mavlink.subscribe(['GLOBAL_POSITION_INT'], ({ data, vehicle }) => {
      if (vehicle.key !== host.vehicle?.key) return
      const m = motion(data)
      if (Number.isFinite(m.lat + m.lng + m.alt + m.track) && (m.lat !== 0 || m.lng !== 0)) at = { ...m, time: Date.now() }
    })
    host.onVehicle(() => { at = undefined })
  },

  async loop() {
    // the last one still waits for the ground
    if (busy) return
    if (!at || Date.now() - at.time > STALE || !flies()) { if (view.here) show({}); return }
    busy = true
    try {
      const here = at
      // Not armed, it is on the ground, where everything ahead is within the margins: nothing is drawn or warned of (standby),
      // and its height over the ground is all that is shown. `host.cs` is the selected vehicle's state.
      if (!host.cs.armed) {
        const [below] = await host.map.elevation([here])
        return show({ here, agl: below === null ? undefined : here.alt - below })
      }
      const cells = fan(here, here.track, set.range)
      // the ground under each cell's middle and under the aircraft, meters above sea level; null where the app has no data
      const ground = await host.map.elevation([...cells.map((c) => c.at), here])
      const below = ground.pop()
      const clearances = ground.map((g) => (g === null ? null : here.alt - g))
      const levels = clearances.map((c) => levelOf(c, set)), known = clearances.filter((c) => c !== null)
      show({
        here, cells, clearances, levels, speed: here.speed, reach: ahead(levels, set.range),
        agl: below === null ? undefined : here.alt - below, lowest: known.length ? Math.min(...known) : undefined,
      })
    } finally {
      busy = false
    }
  },
}

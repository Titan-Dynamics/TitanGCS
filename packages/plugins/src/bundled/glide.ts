/**
 * Ours, not TP's: where the vehicle can glide to if its motor stops now, and whether that includes home. It is also the example to
 * read beside docs/plugins.md, since it uses each part of api.ts for something: the vehicle's messages for where it is and the wind,
 * both maps for the ground in reach and where a glide on this track ends, the HUD and the dashboard for the height to spare over
 * home, a screen of its own for its settings, a server for the forecast wind, the logs to check the last flight, and RTL on a press.
 * Its loop runs whichever screen is open.
 *
 * The sums: gliding at `speed` through the air it sinks `speed / ratio`, so from `height` above home less `reserve` it has
 * (height - reserve) / sink seconds. Over the ground it makes, along a bearing, the wind's part along it plus what is left of its
 * airspeed after holding the track against the wind's part across it.
 */
import type { LatLng, Plugin, PluginHost, Tone } from '../api.ts'

export const manifest = {
  name: 'Glide Range', version: '1.0.0', author: 'Titan Dynamics', permissions: ['vehicle.read' as const, 'vehicle.send' as const, 'logs.read' as const], settings: [],
}

/** `from`: degrees the wind comes from; m/s */
export interface Wind { from: number; speed: number }
/** `ratio`: distance for each unit of height in still air; `speed`: m/s through the air at that; `reserve`: meters kept over the ground for the landing */
export interface Glider { ratio: number; speed: number; reserve: number }
export const CALM: Wind = { from: 0, speed: 0 }
const R = 6_371_000, rad = (d: number) => (d * Math.PI) / 180, deg = (r: number) => (r * 180) / Math.PI

export function distance(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng), h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}
export function bearing(a: LatLng, b: LatLng): number {
  const dLng = rad(b.lng - a.lng), y = Math.sin(dLng) * Math.cos(rad(b.lat)), x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(dLng)
  return (deg(Math.atan2(y, x)) + 360) % 360
}
export function offset(at: LatLng, bearingDeg: number, meters: number): LatLng {
  const d = meters / R, b = rad(bearingDeg), lat = Math.asin(Math.sin(rad(at.lat)) * Math.cos(d) + Math.cos(rad(at.lat)) * Math.sin(d) * Math.cos(b))
  return { lat: deg(lat), lng: at.lng + deg(Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(rad(at.lat)), Math.cos(d) - Math.sin(rad(at.lat)) * Math.sin(lat))) }
}
/** m/s over the ground along a bearing, the nose held off it for the wind; 0 where the wind is too strong to hold it or to get on. */
export function groundSpeed(airspeed: number, wind: Wind, bearingDeg: number): number {
  const off = rad(wind.from + 180 - bearingDeg), along = wind.speed * Math.cos(off), across = wind.speed * Math.sin(off)
  return Math.abs(across) >= airspeed ? 0 : Math.max(0, along + Math.sqrt(airspeed ** 2 - across ** 2))
}
/** Seconds in the air from a height above home. */
export const aloft = (height: number, g: Glider): number => Math.max(0, height - g.reserve) / (g.speed / g.ratio)
/** Meters it gets along a bearing. */
export const reach = (height: number, bearingDeg: number, g: Glider, wind: Wind): number => groundSpeed(g.speed, wind, bearingDeg) * aloft(height, g)
/** The ground in reach, as a polygon's ring of [lng, lat]. */
export function footprint(at: LatLng, height: number, g: Glider, wind: Wind, points = 48): [number, number][] {
  const ring = Array.from({ length: points }, (_, i): [number, number] => {
    const b = (i / points) * 360, p = offset(at, b, reach(height, b, g, wind))
    return [p.lng, p.lat]
  })
  return [...ring, ring[0]!]
}
/** Meters of height to spare on arriving over home, above the reserve; below 0 it does not get there. -Infinity against a wind it cannot fly into. */
export function margin(at: LatLng, home: LatLng, height: number, g: Glider, wind: Wind): number {
  const d = distance(at, home)
  if (d < 1) return height - g.reserve
  const over = groundSpeed(g.speed, wind, bearing(at, home))
  return over <= 0 ? -Infinity : height - g.reserve - (d / over) * (g.speed / g.ratio)
}
export const toneOf = (spare: number): Tone => (spare < 0 ? 'bad' : spare < 30 ? 'caution' : 'good')
/** The theme's color for it, as a map takes one: by the token's name */
const colors: Record<Tone, string> = { good: '{status.good}', caution: '{status.caution}', bad: '{status.warning}' }
const classes: Record<Tone, string> = { good: 'gn', caution: 'yl', bad: 'rd' }

/** A flight as a log has it: how many of its positions were within a glide of where it began, in still air. */
export function review(track: readonly { at: LatLng; height: number }[], g: Glider): { samples: number; within: number; highest: number; farthest: number; worst: number } | undefined {
  const home = track[0]?.at
  if (!home) return undefined
  // on the ground it is in reach of nothing, and that says nothing of the flight
  const flown = track.filter((p) => p.height > g.reserve)
  const spare = flown.map((p) => margin(p.at, home, p.height, g, CALM))
  return {
    samples: flown.length, within: spare.filter((s) => s >= 0).length, highest: Math.max(0, ...track.map((p) => p.height)),
    farthest: Math.max(0, ...track.map((p) => distance(p.at, home))), worst: spare.length ? Math.min(...spare) : 0,
  }
}

const escape = (text: unknown): string => String(text).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const signed = (v: number): string => (Number.isFinite(v) ? `${v >= 0 ? '+' : ''}${v.toFixed(0)} m` : 'no way')
const far = (m: number): string => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m.toFixed(0)} m`)
const DEFAULTS: Glider = { ratio: 10, speed: 18, reserve: 30 }
const LIMITS: Record<keyof Glider, [number, number]> = { ratio: [1, 60], speed: [3, 80], reserve: [0, 500] }

const PAGE = `
<h1>Glide Range</h1>
<p class="t2">Where this vehicle can glide to if its motor stops now. The ground in reach and the end of a glide on this track are on the maps of FLY and PLAN; the height to spare over home is on the HUD.</p>
<div class="grid">
  <div class="card col"><h3>Home</h3><span class="big" id="state">---</span></div>
  <div class="card col"><h3>Height to spare over home</h3><span class="big n" id="margin">---</span></div>
  <div class="card col"><h3>Reach, best / worst way</h3><span class="big n" id="reach">---</span></div>
  <div class="card col"><h3>Time in the air</h3><span class="big n" id="aloft">---</span></div>
  <div class="card col"><h3>Wind</h3><span class="big n" id="wind">---</span><span class="t2" id="windfrom"></span></div>
</div>
<div class="grid wide">
  <form class="card col" data-on="glider">
    <h2>This vehicle</h2>
    <label class="row"><span class="grow">Glide ratio</span><input name="ratio" type="number" min="1" max="60" step="0.5"><span class="t2 u">: 1</span></label>
    <label class="row"><span class="grow">Best glide speed</span><input name="speed" type="number" min="3" max="80" step="0.5"><span class="t2 u">m/s</span></label>
    <label class="row"><span class="grow">Height kept for landing</span><input name="reserve" type="number" min="0" max="500" step="5"><span class="t2 u">m</span></label>
    <div class="row"><button class="primary">Apply</button><span id="applied" class="t2"></span></div>
  </form>
  <div class="card col">
    <h2>Act</h2>
    <p class="t2">RTL asks first and shows the vehicle's answer. The forecast wind is used until the vehicle reports its own.</p>
    <div class="row"><button class="danger" data-on="rtl">RTL Now</button><span id="answer" class="t2"></span></div>
    <div class="row"><button data-on="forecast">Fetch Forecast Wind</button><span id="forecast" class="t2"></span></div>
  </div>
  <div class="card col">
    <h2>Check the last flight</h2>
    <p class="t2">How much of the newest telemetry log was flown within a glide of where it began, with these settings and no wind.</p>
    <div class="row"><button data-on="review">Check Newest Log</button><span id="logname" class="t2"></span></div>
    <div id="review"></div>
  </div>
</div>`
const STYLE = '.grid{margin-bottom:12px}.wide{grid-template-columns:repeat(auto-fill,minmax(320px,1fr))}input[type=number]{width:90px}.u{width:34px}#review table{font-size:12px}'

interface Position { at: LatLng; /** m above home */ height: number; /** degrees over the ground */ track: number; time: number }
async function start(host: PluginHost): Promise<() => void> {
  const glider = { ...DEFAULTS }
  for (const k of Object.keys(glider) as (keyof Glider)[]) {
    const kept = Number(await host.settings.get(k))
    if (kept >= LIMITS[k][0] && kept <= LIMITS[k][1]) glider[k] = kept
  }
  const screen = host.ui.addScreen({ id: 'glide', title: 'Glide', icon: 'M3 5l15 10M18 15h-6M18 15V9M3 20h18' })
  const fields = () => `${PAGE}`.replace(/name="(ratio|speed|reserve)"/g, (all, k: keyof Glider) => `${all} value="${glider[k]}"`)
  screen.page(fields(), STYLE)
  const hudHome = host.hud.addItem({ id: 'home', label: 'GLIDE HOME', place: 'top-left' }), hudReach = host.hud.addItem({ id: 'reach', label: 'REACH', place: 'top-left' })
  const spareValue = host.dashboard.addValue({ id: 'margin', label: 'Glide Margin Home', unit: 'm', decimals: 0 })
  const reachValue = host.dashboard.addValue({ id: 'reach', label: 'Glide Reach', unit: 'km', decimals: 2 })

  let position: Position | undefined, own: (Wind & { time: number }) | undefined, forecast: Wind | undefined, was: Tone | undefined
  host.mavlink.subscribe(['GLOBAL_POSITION_INT', 'WIND'], ({ name, data, vehicle }) => {
    if (vehicle.key !== host.vehicle?.key) return
    const d = data as Record<string, number>
    if (name === 'WIND') own = { from: d['direction']!, speed: d['speed']!, time: Date.now() }
    else if (d['lat'] !== 0 || d['lon'] !== 0) {
      const vx = d['vx']! / 100, vy = d['vy']! / 100
      position = { at: { lat: d['lat']! / 1e7, lng: d['lon']! / 1e7 }, height: d['relative_alt']! / 1000, track: Math.hypot(vx, vy) > 2 ? (deg(Math.atan2(vy, vx)) + 360) % 360 : d['hdg']! === 65535 ? 0 : d['hdg']! / 100, time: Date.now() }
    }
  })
  host.onVehicle(() => { position = undefined; own = undefined; was = undefined })
  // the state comes to a plugin from when it first reads it: now, so that home is there by the first position
  void host.cs['HomeLocation']

  const say = (selector: string, text: string, look = 't2') => { screen.update({ [selector]: { text, class: look } }) }
  const failed = (selector: string) => (e: unknown) => { say(selector, e instanceof Error ? e.message : String(e), 'rd') }
  const rtl = async () => {
    if (!host.vehicle) return say('#answer', 'No vehicle is connected', 'yl')
    if (!await host.ui.confirm('Glide Range', 'Set the mode RTL?', 'RTL')) return
    const answer = await host.mavlink.setMode('RTL')
    say('#answer', `RTL: ${answer.text || answer.outcome}`, answer.outcome === 'accepted' ? 'gn' : 'yl')
  }
  const fetchWind = async () => {
    if (!position) return say('#forecast', 'The vehicle has no position yet', 'yl')
    say('#forecast', 'Asking')
    const { lat, lng } = position.at
    const answer = await host.net.fetch(`https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=wind_speed_10m,wind_direction_10m&wind_speed_unit=ms`)
    if (!answer.ok) return say('#forecast', `The server answered ${answer.status}`, 'rd')
    const now = (answer.json() as { current?: { wind_speed_10m?: number; wind_direction_10m?: number } }).current
    if (typeof now?.wind_speed_10m !== 'number' || typeof now.wind_direction_10m !== 'number') return say('#forecast', 'The server sent no wind', 'rd')
    forecast = { from: now.wind_direction_10m, speed: now.wind_speed_10m }
    say('#forecast', `${forecast.speed.toFixed(1)} m/s from ${forecast.from.toFixed(0)}°`, 'n')
  }
  const check = async () => {
    const newest = (await host.logs.list()).find((l) => /\.tlog$/i.test(l.name))
    if (!newest) return say('#logname', 'There is no telemetry log yet', 'yl')
    say('#logname', 'Reading')
    const log = await host.logs.open(newest.name)
    try {
      const track: { at: LatLng; height: number }[] = []
      for (let from = 0, total = 1; from < total && from < 200_000; from += 5000) {
        const page = await log.rows(['GLOBAL_POSITION_INT'], from, 5000), names = page.fields['GLOBAL_POSITION_INT'] ?? []
        const [lat, lng, height] = ['lat', 'lon', 'relative_alt'].map((n) => names.indexOf(n))
        total = page.total
        for (const r of page.rows) {
          const y = Number(r.values[lat!]), x = Number(r.values[lng!]), h = Number(r.values[height!])
          // as the message has them, or already in degrees and meters
          const raw = Math.abs(y) > 90 || Math.abs(x) > 180
          if (Number.isFinite(y + x + h) && (y !== 0 || x !== 0)) track.push({ at: { lat: raw ? y / 1e7 : y, lng: raw ? x / 1e7 : x }, height: raw ? h / 1000 : h })
        }
      }
      const r = review(track, glider)
      if (!r?.samples) return say('#logname', `${newest.name}: nothing was flown in it`, 'yl')
      const share = (r.within / r.samples) * 100
      screen.update({
        '#logname': newest.name,
        '#review': { html: `<table>
          <tr><td>Within a glide of home</td><td class="n ${share >= 99.5 ? 'gn' : share >= 80 ? 'yl' : 'rd'}">${share.toFixed(0)} %</td></tr>
          <tr><td>Least height to spare</td><td class="n ${classes[toneOf(r.worst)]}">${escape(signed(r.worst))}</td></tr>
          <tr><td>Highest</td><td class="n">${r.highest.toFixed(0)} m</td></tr><tr><td>Farthest from home</td><td class="n">${escape(far(r.farthest))}</td></tr>
          <tr><td>Positions flown</td><td class="n">${r.samples}</td></tr></table>` },
      })
    } finally {
      await log.close()
    }
  }
  screen.onEvent((e) => {
    if (e.name === 'rtl') void rtl().catch(failed('#answer'))
    else if (e.name === 'forecast') void fetchWind().catch(failed('#forecast'))
    else if (e.name === 'review') void check().catch(failed('#logname'))
    else if (e.name === 'glider' && e.type === 'submit') {
      for (const k of Object.keys(glider) as (keyof Glider)[]) {
        const v = Number(e.fields?.[k])
        if (!(v >= LIMITS[k][0] && v <= LIMITS[k][1])) return say('#applied', `${k}: ${LIMITS[k][0]} to ${LIMITS[k][1]}`, 'rd')
        glider[k] = v
      }
      for (const k of Object.keys(glider) as (keyof Glider)[]) void host.settings.set(k, String(glider[k]))
      say('#applied', 'Applied', 'gn')
    }
  })

  const clear = () => {
    host.map.set('glide', [])
    hudHome.set('')
    hudReach.set('')
    spareValue.set(undefined)
    reachValue.set(undefined)
    screen.update({ '#state': { text: host.vehicle ? 'No position yet' : 'No vehicle', class: 'big t2' }, '#margin': '---', '#reach': '---', '#aloft': '---' })
  }
  return () => {
    if (!position || Date.now() - position.time > 5000) return clear()
    const { at, height, track } = position
    const fresh = own && Date.now() - own.time < 10_000 ? own : undefined, wind = fresh ?? forecast ?? CALM
    const home = host.cs['HomeLocation'] as LatLng | undefined, known = home && (home.lat !== 0 || home.lng !== 0) ? home : undefined
    const reaches = Array.from({ length: 36 }, (_, i) => reach(height, i * 10, glider, wind)), best = Math.max(...reaches), worst = Math.min(...reaches)
    const spare = known ? margin(at, known, height, glider, wind) : undefined, tone = spare === undefined ? undefined : toneOf(spare)
    const end = offset(at, track, reach(height, track, glider, wind)), flying = height > glider.reserve

    const color = colors[tone ?? 'good']
    host.map.set('glide', flying ? [
      { id: 'reach', polygon: footprint(at, height, glider, wind).slice(0, -1).map(([lng, lat]) => ({ lat, lng })), color, fill: color, opacity: 0.1, width: 2 },
      { id: 'track', line: [at, end], color, width: 2 },
      { id: 'end', at: end, name: 'Glide end', color },
      ...(known && spare !== undefined ? [{ id: 'home', at: known, name: `Home ${signed(spare)}`, color }] : []),
    ] : [])
    hudHome.set(spare === undefined || !flying ? '' : signed(spare), tone)
    hudReach.set(flying ? far(best) : '')
    spareValue.set(spare !== undefined && Number.isFinite(spare) ? spare : undefined)
    reachValue.set(best / 1000)
    screen.update({
      '#state': !flying ? { text: 'On the ground', class: 'big t2' } : tone === undefined ? { text: 'No home yet', class: 'big t2' } : { text: tone === 'bad' ? 'Out of reach' : tone === 'caution' ? 'Barely in reach' : 'In reach', class: `big ${classes[tone]}` },
      '#margin': spare === undefined ? '---' : { text: signed(spare), class: `big n ${tone ? classes[tone] : ''}` },
      '#reach': `${far(best)} / ${far(worst)}`, '#aloft': `${aloft(height, glider).toFixed(0)} s`,
      '#wind': `${wind.speed.toFixed(1)} m/s from ${wind.from.toFixed(0)}°`, '#windfrom': fresh ? 'As the vehicle reports it' : forecast ? 'The forecast' : 'None known: still air',
    })
    // once, as home goes out of reach in flight
    if (flying && tone === 'bad' && was !== undefined && was !== 'bad') {
      host.ui.notify('Home is out of glide range', 'warning')
      host.ui.speak('Home is out of glide range')
    }
    was = flying ? tone : undefined
  }
}
let update: () => void = () => undefined
export const plugin: Plugin = {
  loopRateHz: 2,
  async loaded(host) { update = await start(host) },
  loop: () => { update() },
}

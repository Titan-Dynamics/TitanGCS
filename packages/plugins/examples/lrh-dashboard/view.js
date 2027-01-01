// What the page shows, from the plugin's state (index.js): each tab as its HTML and as the parts of it that change. Nothing here
// keeps or asks for anything, so it is tested without a window.
//
// A view is { kind, parts, html }. `parts` are patches by CSS selector, as `screen.update` takes them; `html` is the tab with those
// parts in it; and while `kind` stays the same the parts are all that changes.
import { CHEMISTRIES, chemistryNames } from './calc/battery.js'
import { bestRangeSpeed, maxAirspeed, minAirspeed } from './calc/pps.js'
import { rangeVerdict, WINDOW } from './calc/range.js'
import { axisOf, mean } from './flight.js'
import { LOGO } from './logo.js'

const MARKS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
/** Text as HTML: an export's names are anybody's. */
const esc = (text) => String(text).replace(/[&<>"]/g, (c) => MARKS[c])
/** The element one of `parts` is, as it is now. */
function slot(parts, id, tag = 'span', more = '') {
  const part = parts[`#${id}`], { text = '', html = esc(text), class: c, attr = {} } = typeof part === 'string' ? { text: part } : part ?? {}
  const attrs = Object.entries(attr).filter(([, v]) => v !== null).map(([k, v]) => ` ${k}="${esc(v)}"`).join('')
  return `<${tag} id="${id}"${c === undefined ? '' : ` class="${c}"`}${attrs}${more}>${html}</${tag}>`
}
const hidden = (is) => ({ attr: { hidden: is ? '' : null } })
const number = (v, digits) => (Number.isFinite(v) ? v.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits }) : '–')
/** With so many decimals and no marks between thousands */
const plain = (v, digits) => (Number.isFinite(v) ? v.toFixed(digits) : '–')
/** With its sign; what rounds to nothing is +0. */
export function signed(v, digits) {
  if (!Number.isFinite(v)) return '–'
  const text = Math.abs(v).toFixed(digits)
  return `${v < 0 && Number(text) !== 0 ? '-' : '+'}${text}`
}
const pct = (v) => (Number.isFinite(v) ? `${v.toFixed(0)}%` : '–')
const volts = (v) => (Number.isFinite(v) && v > 0 ? `${v.toFixed(1)} V` : '–')
const km = (v) => (Number.isFinite(v) ? `${v.toFixed(1)} km` : '–')

const empty = (title, text) => `<div class="empty"><b>${esc(title)}</b><span class="t2">${esc(text)}</span></div>`
const stats = (list, parts, t, more = '') => `<div class="stats${more}">${list.map(([id, name]) => `<div><span class="t2 small">${esc(t(name))}</span>${slot(parts, id, 'span', ` data-stat="${esc(name)}"`)}</div>`).join('')}</div>`
const banner = ({ level, text }, t) => ({ text: t(text), class: `banner ${level}` })

// ---- the top bar

const TABS = [['live', 'Live'], ['bingo', 'Bingo'], ['pps', 'PPS']]
export function top({ t, tab, pps, file, pasting }) {
  const energy = pps && (Number.isFinite(pps.usableWh) ? `${pps.usableWh.toFixed(0)} Wh` : t('battery energy not given'))
  const parts = {
    ...Object.fromEntries(TABS.map(([id]) => [`#tab-${id}`, { attr: { 'aria-selected': String(id === tab) } }])),
    '#export': t(pps ? `PPS: ${file} · ${energy} · ${minAirspeed(pps).toFixed(0)} to ${maxAirspeed(pps).toFixed(0)} m/s` : 'No PPS export loaded: load one for the Bingo and PPS tabs'),
    '#clear': hidden(!pps), '#paste': hidden(!pasting),
  }
  const html = `<div class="top">
<div class="tabs" role="tablist" aria-label="LRH Dashboard">${TABS.map(([id, name]) => `<button id="tab-${id}" role="tab" data-on="tab" data-tab="${id}" aria-selected="${id === tab}">${esc(t(name))}</button>`).join('')}</div>
<span class="grow"></span>${slot(parts, 'export', 'span', ' class="t2 small"')}
<label class="load button">${esc(t('Load PPS'))}<input id="file" type="file" accept=".csv,text/csv" aria-label="${esc(t('Load PPS'))}"></label><button class="plain" data-on="paste">${esc(t('Load PPS'))}</button>
<button id="clear" data-on="clear"${pps ? '' : ' hidden'}>${esc(t('Clear PPS'))}</button>
</div>
<form id="paste" data-on="export" data-reset${pasting ? '' : ' hidden'}><textarea name="text" rows="6" required spellcheck="false" aria-label="${esc(t('Paste the PPS export here'))}" placeholder="${esc(t('Paste the PPS export here'))}"></textarea><button type="submit" class="primary">${esc(t('Load'))}</button></form>`
  return { parts, html }
}

// ---- Live: is there enough left to get home?

const charts = [
  { title: 'Battery Voltage', unit: 'V', lines: [['Voltage', 'volts', 'voltage']], digits: 2, span: 1, fromZero: false },
  { title: 'Current', unit: 'A', lines: [['Current', 'amps', 'current']], digits: 1, span: 2, fromZero: true },
  { title: 'Power', unit: 'W', lines: [['Power', 'watts', 'power']], digits: 0, span: 20, fromZero: true },
  { title: 'Range Left vs Distance to Home', unit: 'km', lines: [['Range', 'range', 'range'], ['Home', 'home', 'home']], digits: 1, span: 1, fromZero: true },
  { title: 'Efficiency', unit: 'Wh/km', lines: [['Wh/km', 'whPerKm', 'energy']], digits: 2, span: 0.5, fromZero: true },
  { title: 'Efficiency', unit: 'mAh/km', lines: [['mAh/km', 'mahPerKm', 'charge']], digits: 0, span: 20, fromZero: true },
  { title: 'Link Quality', unit: '%', lines: [['Link', 'quality', 'down']], digits: 0, span: 10, fromZero: true },
  { title: 'Radio RSSI', unit: '', lines: [['Local', 'rssi', 'local'], ['Remote', 'remrssi', 'remote']], digits: 0, span: 20, fromZero: true },
]
const W = 300, H = 84
const lastOf = (list) => list.at(-1)?.v
const LIVE_STATS = [['s-range', 'Range left'], ['s-home', 'Distance to home'], ['s-margin', 'Margin'], ['s-time', 'Time left'], ['s-efficiency', 'Efficiency (60 s)'], ['s-battery', 'Battery'], ['s-used', 'Used'], ['s-mode', 'Mode']]

export function live({ t, flight, set }) {
  const { estimate: e, aircraft: a, points } = flight, margin = e && e.rangeKm - e.homeKm
  const parts = {
    '#logo': { class: set.margin === 0 ? 'mo' : '' },
    '#s-range': e ? `${number(e.rangeKm, 1)} km` : '–',
    '#s-home': a ? `${number(lastOf(points.home), 1)} km` : '–',
    '#s-margin': Number.isFinite(margin) ? `${margin >= 0 ? '+' : ''}${number(margin, 1)} km` : '–',
    '#s-time': e && Number.isFinite(e.minutesLeft) ? `${number(e.minutesLeft, 0)} min` : '–',
    '#s-efficiency': e ? `${number(e.mahPerKm, 0)} mAh/km` : '–',
    '#s-battery': a ? pct(a.remaining) : '–',
    '#s-used': a ? `${number(a.usedMah, 0)} mAh` : '–',
    '#s-mode': a ? `${a.mode} · ${t(a.armed ? 'Armed' : 'Disarmed')}` : '–',
    '#banner': banner(rangeVerdict(e), t),
  }
  charts.forEach(({ lines, digits, span, fromZero }, c) => {
    const lists = lines.map(([, of]) => points[of]), axis = axisOf(lists, span, fromZero), first = lists[0].map((p) => p.v)
    const at = ({ t: when, v }) => `${(W - ((flight.t - when) / WINDOW) * W).toFixed(1)},${(H - ((v - axis[0]) / (axis[1] - axis[0])) * H).toFixed(1)}`
    lists.forEach((list, i) => {
      parts[`#c${c}-v${i}`] = number(lastOf(list), digits)
      parts[`#c${c}-l${i}`] = { attr: { points: axis ? list.map(at).join(' ') : '' } }
    })
    parts[`#c${c}-foot`] = axis ? { html: [['Low', Math.min(...first)], ['Mean', mean(lists[0])], ['High', Math.max(...first)]].map(([name, v]) => `<span>${esc(t(name))} ${number(first.length ? v : NaN, digits)}</span>`).join('') } : t('No data')
  })
  const chart = ({ title, unit, lines }, c) => `<figure class="chart" aria-label="${esc(`${t(title)} ${unit}`.trim())}"><div><b>${esc(t(title))}</b> <span class="t2 small">${unit}</span></div>
<div class="keys t2 small">${lines.map(([name, of], i) => `<span><i class="dot of-${of}"></i>${esc(t(name))} ${slot(parts, `c${c}-v${i}`, 'span', ' class="t1"')}</span>`).join('')}</div>
<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">${[0.25, 0.5, 0.75].map((f) => `<line x2="${W}" y1="${H * f}" y2="${H * f}"/>`).join('')}<line x1="${W / 2}" x2="${W / 2}" y2="${H}"/>
${lines.map(([, of], i) => slot(parts, `c${c}-l${i}`, 'polyline', ` class="of-${of}"`)).join('')}</svg>
<div class="ends t3 small" aria-hidden="true"><span>−60 s</span><span>−30 s</span><span>${esc(t('now'))}</span></div>${slot(parts, `c${c}-foot`, 'figcaption', ' class="ends t2 small"')}</figure>`
  const html = `<div class="head">${slot({ '#logo': { ...parts['#logo'], html: LOGO } }, 'logo', 'div', ' role="img" aria-label="Long Range Hooligans"')}${stats(LIVE_STATS, parts, t)}</div>
${slot(parts, 'banner', 'div', ' role="status"')}<div class="charts">${charts.map(chart).join('')}</div>`
  return { kind: 'live', parts, html }
}

// ---- Bingo: the battery to turn for home with, at each waypoint

/** The worst first. */
export function bingoBanner(r) {
  const mo = r.moMode ? 'MO MODE  ·  ' : ''
  if (r.problem) return { level: 'unknown', text: r.problem }
  const now = r.now
  if (now && now.status === 'below') return { level: 'short', text: `${mo}BELOW BINGO: ${pct(now.arrival)} left, ${pct(now.bingo)} needed to get home` }
  if (now && now.status === 'unreachable') return { level: 'short', text: `${mo}The wind is stronger than the airspeed: home is out of reach` }
  const p = r.pointOfNoReturn
  if (p) return { level: 'close', text: `${mo}Point of no return at ${p.label}: ${p.status === 'unreachable' ? 'the wind is stronger than the airspeed' : 'arrives below bingo'}` }
  if (r.moMode) return { level: 'mo', text: 'MO MODE: no reserve, no regrets' }
  const last = r.rows.at(-1)
  return last ? { level: 'ok', text: `Every waypoint stays above bingo; ${pct(last.arrival)} left at ${last.label}` } : { level: 'unknown', text: 'The mission has no waypoints' }
}
const statusText = (row, none) => {
  if (row === none) return `POINT OF NO RETURN: ${row.status === 'unreachable' ? 'wind stronger than airspeed' : 'below bingo'}`
  return { below: 'Below bingo', close: 'Close to bingo', unreachable: 'Wind stronger than airspeed' }[row.status] ?? ''
}
const TONES = { passed: 't3', below: 'rd', unreachable: 'rd', close: 'yl' }
function bingoRow(row, none, t) {
  const passed = row.status === 'passed'
  const cells = [esc(row.label), km(row.alongKm), km(row.homeKm), passed ? esc(t('passed')) : pct(row.arrival), passed ? '' : volts(row.arrivalVolts), pct(row.bingo), volts(row.bingoVolts), passed ? '' : pct(row.slack)]
  return `<tr class="${TONES[row.status] ?? ''}">${cells.map((c) => `<td>${c}</td>`).join('')}<td class="l">${esc(t(statusText(row, none)))}</td></tr>`
}
const BINGO_STATS = [['b-now', 'Battery now'], ['b-bingo', 'Bingo from here'], ['b-slack', 'Slack'], ['b-range', 'Range home (still air)'], ['b-none', 'Point of no return']]
const select = (name, label, value, options) => `<select data-on="${name}" aria-label="${esc(label)}">${options.map(([v, text]) => `<option value="${v}"${v === value ? ' selected' : ''}>${esc(text)}</option>`).join('')}</select>`
const upTo = (from, to, text) => Array.from({ length: to - from + 1 }, (_, i) => [i + from, text(i + from)])

/** The fields of numbers in the Bingo tab's bar: what each holds, and its unit. Made again where what was typed is not what was taken. */
const FIELDS = {
  margin: ({ t, set }) => `<input data-on="margin" type="number" min="0" max="50" step="1" value="${set.margin}" aria-label="${esc(t('Margin'))}">%`,
  milliohm: ({ t, set }) => `<input id="milliohm" data-on="milliohm" type="number" min="0" max="200" step="0.5" value="${set.milliohm}"${set.liveR ? ' disabled' : ''} aria-label="${esc(t('Resistance of a cell'))}">${esc(t('mΩ/cell'))}`,
}
export const field = (name, state) => ({ [`#field-${name}`]: { html: FIELDS[name](state) } })

/** `bingo`: aircraftBingo's, undefined without a mission. `mission`: reading, error, and whether there is a vehicle to read it from. */
export function bingo(state) {
  const { t, set, pps, bingo: of, mission, flight } = state
  const r = of?.result
  const parts = {
    '#mo': { text: 'MO MODE', ...hidden(set.margin !== 0) }, '#milliohm': { attr: { disabled: set.liveR ? '' : null } },
    '#read': { text: t(mission.reading ? 'Reading Mission' : 'Read Mission'), attr: { disabled: mission.reading ? '' : null, hidden: flight.aircraft ? null : '' } },
    '#failed': { text: mission.error && t(`Mission not read: ${mission.error}`), ...hidden(!mission.error) },
  }
  const bar = `<div class="bar">
<label>${esc(t('Margin'))}<span id="field-margin" class="field">${FIELDS.margin(state)}</span></label>${slot(parts, 'mo', 'b', ' class="special"')}
<span>${esc(t('Battery'))}</span>${select('chemistry', t('Chemistry'), set.chemistry, CHEMISTRIES.map((c) => [c, chemistryNames[c]]))}${select('cells', t('Cells in series'), set.cells, [[0, t('Auto')], ...upTo(2, 24, (n) => `${n}S`)])}${select('parallel', t('Cells in parallel'), set.parallel, upTo(1, 12, (n) => `${n}P`))}
<label>IR<span id="field-milliohm" class="field">${FIELDS.milliohm(state)}</span></label>
<label title="${esc(t('Use the resistance that steps of the throttle show'))}"><input data-on="liveR" type="checkbox"${set.liveR ? ' checked' : ''}>${esc(t('Live pack resistance'))}</label>
<span class="grow"></span>${slot(parts, 'failed', 'span', ' class="t2 small"')}${slot(parts, 'read', 'button', ' data-on="read"')}</div>`
  if (!pps) return { kind: 'bingo: no export', parts, html: bar + empty(t('No PPS export loaded'), t('Load a PPS export to see the bingo battery level at each waypoint.')) }
  if (!r) return { kind: 'bingo: no mission', parts, html: bar + empty(t('No mission'), t('No mission: plan one on the PLAN screen, or connect to a vehicle with one.')) }
  const details = of.details.split(' · ')
  // the last of them is the notes, one after the other
  if (r.notes.length) details.splice(-1, 1, r.notes.map(t).join(' '))
  Object.assign(parts, {
    '#details': details.map(t).join(' · '),
    '#b-now': r.now ? `${pct(r.now.arrival)} · ${volts(r.now.arrivalVolts)}` : '–',
    '#b-bingo': r.now ? `${pct(r.now.bingo)} · ${volts(r.now.bingoVolts)}` : '–',
    '#b-slack': r.now ? pct(r.now.slack) : '–',
    '#b-range': km(r.rangeHomeKm),
    '#b-none': r.problem ? '–' : r.pointOfNoReturn?.label ?? t('None'),
    '#banner': banner(bingoBanner(r), t),
    '#rows': { html: r.rows.map((row) => bingoRow(row, r.pointOfNoReturn, t)).join('') },
  })
  const html = `${bar}${slot(parts, 'details', 'p', ' class="t2 small"')}${stats(BINGO_STATS, parts, t, ' five')}${slot(parts, 'banner', 'div', ' role="status"')}
<div class="table"><table><thead><tr>${['Waypoint', 'Along route', 'From home', 'Arrival', 'Arrival V', 'Bingo', 'Bingo V', 'Slack'].map((h) => `<th scope="col">${esc(t(h))}</th>`).join('')}<th class="l" scope="col">${esc(t('Status'))}</th></tr></thead>${slot(parts, 'rows', 'tbody')}</table></div>`
  return { kind: 'bingo', parts, html }
}

// ---- PPS: the aircraft beside what PPS said of it

const PW = 560, PH = 260, LEFT = 46, BOTTOM = 34
function polar(pps, steady, t) {
  const low = minAirspeed(pps), high = maxAirspeed(pps)
  const highest = Math.max(...pps.sweep.map((p) => p.power).filter(Number.isFinite), ...steady.map((p) => p.watts)) * 1.08
  const x = (v) => (LEFT + ((v - low) / (high - low)) * (PW - LEFT - 10)).toFixed(1), y = (w) => (PH - BOTTOM - (w / highest) * (PH - BOTTOM - 12)).toFixed(1)
  const step = [50, 100, 200, 500, 1000, 2000].find((s) => highest / s <= 5) ?? 5000
  const marks = [['cruise', pps.cruiseSpeed], ['best range', bestRangeSpeed(pps)]].filter(([, v]) => v >= low && v <= high)
  return `<svg viewBox="0 0 ${PW} ${PH}" role="img" aria-label="${esc(t(`Power in watts against airspeed, ${low.toFixed(0)} to ${high.toFixed(0)} m/s`))}">
${upTo(0, Math.floor(highest / step), (i) => i * step).map(([, w]) => `<line x1="${LEFT}" x2="${PW - 10}" y1="${y(w)}" y2="${y(w)}"/><text x="${LEFT - 6}" y="${Number(y(w)) + 4}" text-anchor="end">${w} W</text>`).join('')}
${upTo(0, 5, (i) => low + ((high - low) * i) / 5).map(([, v]) => `<text x="${x(v)}" y="${PH - BOTTOM + 14}" text-anchor="middle">${v.toFixed(0)}</text>`).join('')}
<text class="faint" x="${PW / 2}" y="${PH - 4}" text-anchor="middle">${esc(t('airspeed, m/s'))}</text>
${marks.map(([name, v], i) => `<line class="mark" x1="${x(v)}" x2="${x(v)}" y1="12" y2="${PH - BOTTOM}"/><text x="${Number(x(v)) + 4}" y="${22 + i * 14}">${esc(t(name))}</text>`).join('')}
<polyline points="${pps.sweep.filter((p) => Number.isFinite(p.power)).map((p) => `${x(p.airspeed)},${y(p.power)}`).join(' ')}"/>
${steady.filter((p) => p.airspeed >= low && p.airspeed <= high).map((p) => `<circle cx="${x(p.airspeed)}" cy="${y(p.watts)}" r="3"/>`).join('')}</svg>`
}
export function compare({ t, pps, flight }) {
  if (!pps) return { kind: 'pps: no export', parts: {}, html: empty(t('No PPS export loaded'), t('Load a PPS export to compare the aircraft with its prediction.')) }
  const d = flight.delta, connected = flight.aircraft !== undefined
  const state = !connected ? 'Not connected' : d.steady ? `Steady at ${d.airspeed.toFixed(1)} m/s: comparing the last 10 s with PPS` : `Not steady: ${d.notSteady}. The table holds until level, straight, steady flight.`
  const about = [
    pps.name, `AUW ${plain(pps.auw, 2)} kg`, `${pps.prop} ${t('on')} ${pps.motor}`, t(`stall ${plain(pps.stallSpeed, 1)}, cruise ${plain(pps.cruiseSpeed, 1)}, best range ${plain(bestRangeSpeed(pps), 1)} m/s`),
    Number.isFinite(pps.usableWh) ? `${pps.usableWh.toFixed(0)} Wh` : t('battery energy not given'),
  ]
  const parts = {
    '#about': about.join(' · '),
    '#state': { text: t(state), class: connected && d.steady ? 'gn' : 't2' },
    '#rows': { html: d.rows.map((r) => `<tr><td>${esc(t(r.name))} <span class="t3">${r.unit}</span></td><td>${plain(r.predicted, r.decimals)}</td><td>${plain(r.actual, r.decimals)}</td><td>${signed(r.delta, r.decimals)}</td><td>${Number.isFinite(r.percent) ? `${signed(r.percent, 0)}%` : '–'}</td></tr>`).join('') },
    '#nothing': { text: t('Nothing to compare yet: this needs 10 s of level, straight, steady flight.'), ...hidden(d.rows.length > 0) },
    '#polar': { html: polar(pps, d.points, t) },
  }
  const html = `${slot(parts, 'about', 'p')}${slot(parts, 'state', 'p', ' role="status"')}<div class="beside">
<div class="table"><table><thead><tr>${['Parameter', 'PPS', 'Actual', 'Δ', 'Δ %'].map((h) => `<th scope="col">${esc(t(h))}</th>`).join('')}</tr></thead>${slot(parts, 'rows', 'tbody')}</table>${slot(parts, 'nothing', 'p', ' class="t3 small"')}</div>
<figure class="chart"><div class="keys"><b>${esc(t('Power vs Airspeed'))}</b><span class="t2 small"><i class="dot sweep"></i>PPS</span><span class="t2 small"><i class="dot steady"></i>${esc(t('steady flight'))}</span></div>${slot(parts, 'polar', 'div')}</figure></div>`
  return { kind: 'pps', parts, html }
}
/** The app gives a page its theme as CSS variables (docs/plugins.md): the short ones and every token as --tk-…. Each line of a chart has its own. */
export const CSS = `
html{--well:color-mix(in srgb,var(--p3),var(--t1) 12%)}
body{display:flex;flex-direction:column;gap:12px;font-variant-numeric:tabular-nums}
p,figure{margin:0}[hidden]{display:none!important}
.small{font-size:11px}.t1{color:var(--t1)}
.top,.bar{display:flex;align-items:center;gap:8px 12px;flex-wrap:wrap}
.tabs{display:flex;gap:2px;padding:3px;border-radius:var(--r3);background:var(--p3);box-shadow:inset 0 0 0 1px var(--well)}
.tabs button{height:28px;padding:0 16px;border:0;border-radius:var(--r2);background:none;color:var(--t2);font-weight:600}
.tabs button:hover{color:var(--t1)}.tabs button[aria-selected=true]{background:var(--cy);color:var(--on-cy);font-weight:700}
/* a file is picked by the page's own script, and pasted where there is none */
.load{display:none;position:relative;overflow:hidden;color:var(--t1);background:var(--p3);border:1px solid var(--line);border-radius:var(--r2);padding:6px 12px;cursor:pointer}
.load:hover{background:var(--p4)}.load:focus-within{outline:2px solid var(--cy);outline-offset:1px}
.load input{position:absolute;inset:0;opacity:0;cursor:pointer;font-size:0}
.scripted .load{display:block}.scripted .plain,.scripted #paste{display:none}
#paste{display:flex;gap:8px;align-items:flex-end}#paste textarea{flex:1}
#view{flex:1;display:flex;flex-direction:column;gap:12px;min-width:0}
.empty{margin:auto;display:flex;flex-direction:column;align-items:center;gap:4px;padding:24px;text-align:center}.empty b{font-size:15px}
.head{display:flex;gap:32px;align-items:center}
#logo{width:280px;flex:none;color:var(--t1)}#logo svg{display:block;width:100%}
#logo.mo{color:var(--tk-banner-special);animation:pulse 1.2s ease-in-out infinite}.special{color:var(--tk-banner-special)}
.stats{flex:1;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px 20px}.stats.five{flex:none;grid-template-columns:repeat(5,minmax(0,1fr))}
.stats>div{display:flex;flex-direction:column;gap:2px;min-width:0}
[data-stat]{font-size:20px;line-height:1.25;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.banner{border-radius:var(--r2);padding:8px 12px;text-align:center;font-weight:600;white-space:pre-wrap;color:var(--tk-banner-text);background:var(--tk-banner-background)}
.banner.unknown{background:var(--p3);color:var(--t2)}
.banner.close{background:var(--tk-banner-close);color:var(--tk-banner-closeText)}
.banner.short{background:var(--tk-banner-short);animation:flash 1s steps(1) infinite}
.banner.mo{background:var(--tk-banner-special);color:var(--tk-banner-specialText)}
.charts{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px}
.chart{background:var(--p2);border-radius:var(--r3);padding:10px 12px;display:flex;flex-direction:column;gap:6px;min-width:0}
.keys{display:flex;gap:12px;align-items:baseline}.keys .t1{font-size:13px;font-weight:600}.ends{display:flex;justify-content:space-between}
.dot{display:inline-block;width:8px;height:3px;border-radius:2px;margin-right:4px;vertical-align:middle}
.dot.sweep{background:var(--tk-chartLine-sweep)}.dot.steady{height:8px;border-radius:50%;background:var(--tk-chartLine-steady)}
.chart svg{width:100%;height:84px;display:block;overflow:visible}#polar svg{height:auto}
.chart line{stroke:var(--sep);vector-effect:non-scaling-stroke}.chart polyline{fill:none;stroke-width:1.6;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.chart text{font-size:11px;fill:var(--t2)}.chart .faint{fill:var(--t3)}.chart .mark{stroke:var(--t3);stroke-dasharray:4 4}
#polar polyline{stroke:var(--tk-chartLine-sweep);stroke-width:2}#polar circle{fill:var(--tk-chartLine-steady)}
.bar label{display:flex;align-items:center;gap:8px}
.field{display:inline-flex;align-items:center;gap:4px;padding-right:8px;border:1px solid var(--line);border-radius:var(--r2);background:var(--p3);color:var(--t2)}
.field input{width:56px;border:0;background:none;text-align:right}.field input:disabled{opacity:.45}
.table{overflow:auto;max-height:420px}.table th,.table td{padding:6px 8px;text-align:right;white-space:nowrap}.table td{font-weight:600}
.table th:first-child,.table td:first-child,.table .l{text-align:left}
.table thead th{position:sticky;top:0;background:var(--k);color:var(--t2);font-weight:400}
.table p{padding:12px}
.beside{display:flex;gap:16px;flex-wrap:wrap;align-items:flex-start}.beside .table{flex:1 1 420px}.beside .chart{flex:1 1 460px}
${charts.flatMap(({ lines }) => lines.map(([, of, color]) => `.of-${of}{background:var(--tk-chartLine-${color});stroke:var(--tk-chartLine-${color})}`)).join('')}
@keyframes flash{50%{background:var(--tk-banner-shortFlash)}}
@keyframes pulse{50%{opacity:.45}}
@media (prefers-reduced-motion:reduce){.banner.short,#logo.mo{animation:none}}
@media (max-width:1100px){.charts,.stats{grid-template-columns:repeat(2,minmax(0,1fr))}#logo{width:180px}}
@media (max-width:640px){.head{flex-direction:column;align-items:stretch}.charts{grid-template-columns:minmax(0,1fr)}.stats.five{grid-template-columns:repeat(2,minmax(0,1fr))}}`

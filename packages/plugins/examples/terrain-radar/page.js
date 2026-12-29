// The radar's picture. This file runs in the page of the Terrain tab, not in the worker: it has the page's DOM and a canvas, and
// nothing of the app. index.js sends it the fan twice a second (`tab.send`): how far the ground is below the aircraft at each cell.
// It draws that with the track up, as terrain displays in aircraft do: a field of dots, larger and closer to red the nearer the
// ground is to the aircraft's height, under an instrument's face of thin lines. The colors are the theme's for the app's own radar.
// Where a page has no script (the browser and Android builds) there is no scope, and the tab shows its tiles alone.

// the theme's tokens are in the page as CSS variables, and follow the theme
const NEAR = '--near', MIDDLE = '--middle', FAR = '--far', GROUND = '--tk-map-radar-ground', LINE = '--tk-map-radar-line'
const RAD = Math.PI / 180
/** px between the dots; each row is set off by half of it from the one before */
const PITCH = 5
let canvas, fan = null

const probe = document.createElement('i')
/** A variable of the page as a color the canvas takes: worked out by the page, so `light-dark()` and other variables in it are too. */
const token = (name) => {
  if (name === '--font') return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
  probe.style.color = `var(${name})`
  if (!probe.isConnected) document.documentElement.append(probe)
  return getComputedStyle(probe).color
}

/**
 * How far the ground is below the aircraft at a place in the fan, between the cells' middles: `across` and `out` count cells from
 * the fan's left and from the aircraft. null where the nearest cell has no data, so that what is not known is not smoothed away.
 */
function clearanceAt(across, out) {
  const { clearances, bearings, bands } = fan
  const u = Math.min(bearings - 1, Math.max(0, across - 0.5)), v = Math.min(bands - 1, Math.max(0, out - 0.5))
  const cell = (i, band) => clearances[band * bearings + i]
  if (cell(Math.round(u), Math.round(v)) === null) return null
  const i = Math.min(bearings - 2, Math.floor(u)), band = Math.min(bands - 2, Math.floor(v)), fu = u - i, fv = v - band
  let sum = 0, weight = 0
  for (const [di, dj, w] of [[0, 0, (1 - fu) * (1 - fv)], [1, 0, fu * (1 - fv)], [0, 1, (1 - fu) * fv], [1, 1, fu * fv]]) {
    const c = cell(i + di, band + dj)
    if (c !== null) { sum += c * w; weight += w }
  }
  return weight ? sum / weight : null
}

function draw() {
  if (!canvas?.isConnected) return
  const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth, h = canvas.clientHeight
  if (!w || !h) return
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr) }
  const ctx = canvas.getContext('2d'), dot = 1 / dpr, rim = Math.max(1, Math.round(1.25 * dpr)) * dot
  const line = token(LINE) || token('--t3'), text = token('--t1'), font = token('--font') || 'system-ui'
  const spread = fan?.spread ?? 110, bearings = fan?.bearings ?? 11, bands = fan?.bands ?? 10, half = (spread / 2) * RAD

  // the aircraft at the foot's middle, on the middle of a pixel so that a line through it is one pixel wide; the track straight up.
  // The largest fan that leaves room for the marks and bearings outside its rim.
  // In the middle of the canvas where that is higher than the fan needs.
  const r = Math.max(40, Math.min(h - 16 - 40, (w / 2 - 36) / Math.sin(half)))
  const x = (Math.floor((w * dpr) / 2) + 0.5) / dpr, y = (Math.floor(((h + r + 40 - 16) / 2) * dpr) + 0.5) / dpr
  ctx.setTransform(dpr, 0, 0, dpr, x * dpr, y * dpr)
  ctx.clearRect(-x, -y, w, h)
  // a place by its angle from the track, clockwise, and how far out
  const at = (deg, away) => [Math.sin(deg * RAD) * away, -Math.cos(deg * RAD) * away]
  const arc = (away, from, to) => ctx.arc(0, 0, away, from * RAD - Math.PI / 2, to * RAD - Math.PI / 2)
  const stroke = (color, alpha, wide = dot) => {
    Object.assign(ctx, { strokeStyle: color, globalAlpha: alpha, lineWidth: wide })
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  const write = (words, px, py, size, color, alpha = 1, align = 'center') => {
    Object.assign(ctx, { font: `700 ${size}px ${font}, sans-serif`, textAlign: align, textBaseline: 'middle', fillStyle: color, globalAlpha: alpha })
    ctx.fillText(words, Math.round(px * dpr) / dpr, Math.round(py * dpr) / dpr)
    ctx.globalAlpha = 1
  }

  // the ground: a dot at each place of a grid, by how far the ground there is below the aircraft. One pass for each color.
  if (fan?.clearances.length) {
    const { caution, warning } = fan.margins, wide = spread / bearings, deep = r / bands
    const dots = { [NEAR]: [], [MIDDLE]: [], [FAR]: [], [GROUND]: [] }
    for (let row = 0, py = -PITCH; py > -r; row++, py -= PITCH * 0.866) {
      for (let px = -Math.ceil(r / PITCH) * PITCH + (row % 2) * PITCH / 2; px < r; px += PITCH) {
        const away = Math.hypot(px, py), deg = Math.atan2(px, -py) / RAD
        if (away > r - 2 || away < 12 || Math.abs(deg) > spread / 2 - 0.6) continue
        const c = clearanceAt((deg + spread / 2) / wide, away / deep)
        // the size says it as the color does: the largest where the ground is at the aircraft's height, none at three caution margins
        if (c === null) dots[GROUND].push(px, py, 0.8)
        else if (c < warning) dots[NEAR].push(px, py, 2.1)
        else if (c < caution) dots[MIDDLE].push(px, py, 1.3 + 0.5 * (caution - c) / Math.max(1, caution - warning))
        else if (c < caution * 3) dots[FAR].push(px, py, 0.45 + 0.65 * (caution * 3 - c) / (caution * 2))
      }
    }
    for (const [name, list] of Object.entries(dots)) {
      ctx.fillStyle = token(name)
      ctx.beginPath()
      for (let k = 0; k < list.length; k += 3) {
        ctx.moveTo(list[k] + list[k + 2], list[k + 1])
        ctx.arc(list[k], list[k + 1], list[k + 2], 0, 2 * Math.PI)
      }
      ctx.fill()
    }
  }

  // the face: a faint line every 10 degrees, a ring at each quarter of the range, and the rim
  ctx.beginPath()
  for (let d = -Math.floor(spread / 20) * 10; d <= spread / 2; d += 10) {
    ctx.moveTo(...at(d, r / 4))
    ctx.lineTo(...at(d, r))
  }
  stroke(line, 0.1)
  for (const part of [0.25, 0.5, 0.75]) {
    ctx.beginPath()
    arc(r * part, -spread / 2, spread / 2)
    stroke(line, 0.22)
  }
  ctx.beginPath()
  ctx.moveTo(...at(-spread / 2, 12))
  ctx.lineTo(...at(-spread / 2, r))
  arc(r, -spread / 2, spread / 2)
  ctx.lineTo(...at(spread / 2, 12))
  stroke(line, 0.9, rim)

  // around the rim the compass: a mark every 5 degrees of bearing, longer at each 10, and the bearing written at each 30
  const track = fan?.track ?? 0
  ctx.beginPath()
  for (let b = Math.ceil((track - spread / 2) / 5) * 5; b <= track + spread / 2; b += 5) {
    ctx.moveTo(...at(b - track, r))
    ctx.lineTo(...at(b - track, r + (b % 30 ? (b % 10 ? 3 : 5) : 8)))
  }
  stroke(line, 0.9)
  if (fan) {
    for (let b = Math.ceil((track - spread / 2) / 30) * 30; b <= track + spread / 2; b += 30) {
      const north = ((b % 360) + 360) % 360
      // not under the track's own box
      if (Math.abs(b - track) > 11) write(north % 90 ? String(north).padStart(3, '0') : 'NESW'[north / 90], ...at(b - track, r + 18), 10, text, 0.75)
    }
    // the track, in a box over the rim's middle, and its mark on the rim
    ctx.beginPath()
    ctx.roundRect(-19, -r - 31, 38, 18, 4)
    // filled, with no line around it, as the tab's other surfaces
    ctx.fillStyle = token('--control') || '#000'
    ctx.fill()
    write(String(Math.round(track) % 360).padStart(3, '0'), 0, -r - 21.5, 12, text)
    ctx.beginPath()
    ctx.moveTo(0, -r + 1)
    ctx.lineTo(4, -r - 6)
    ctx.lineTo(-4, -r - 6)
    ctx.closePath()
    ctx.fillStyle = text
    ctx.fill()
    // how far the half ring and the rim are, outside the fan's right edge
    for (const part of [0.5, 1]) {
      const [px, py] = at(spread / 2, r * part)
      write(`${Number(((fan.range * part) / 1000).toFixed(1))} km`, px + 7, py + 7, 10, line, 1, 'left')
    }
  }

  // where it goes: a dotted line up the track; and where that meets terrain, a bar across it with how far off that is
  ctx.save()
  ctx.setLineDash([0, 4])
  ctx.lineCap = 'round'
  ctx.beginPath()
  ctx.moveTo(0, -11)
  ctx.lineTo(0, -r)
  stroke(text, 0.4, rim)
  ctx.restore()
  if (fan?.reach !== undefined) {
    const away = Math.max(18, (fan.reach / fan.range) * r), words = fan.reachText
    ctx.beginPath()
    arc(away, -spread / bearings, spread / bearings)
    stroke(text, 1, 2)
    // its distance in a box of the warning's color, on the track just short of the bar
    Object.assign(ctx, { font: `700 11px ${font}, sans-serif` })
    const wideBox = ctx.measureText(words).width + 12, top = -away + 7
    ctx.beginPath()
    ctx.roundRect(-wideBox / 2, top, wideBox, 17, 4)
    ctx.fillStyle = token(NEAR)
    ctx.fill()
    write(words, 0, top + 9, 11, token('--tk-text-onStatus') || '#fff')
  }

  // the aircraft, as the app's radar has it
  ctx.beginPath()
  ctx.moveTo(0, -7)
  ctx.lineTo(5.5, 6)
  ctx.lineTo(0, 3)
  ctx.lineTo(-5.5, 6)
  ctx.closePath()
  Object.assign(ctx, { fillStyle: text, globalAlpha: fan ? 1 : 0.4 })
  ctx.fill()
  ctx.globalAlpha = 1
}

const resized = new ResizeObserver(draw)
function find() {
  canvas = document.getElementById('radar')
  resized.disconnect()
  if (canvas) resized.observe(canvas)
  draw()
}

// shows the scope (index.js's CSS hides it until a script is there to draw on it)
document.body.classList.add('live')
find()
// `tab.page` put other HTML in: the canvas is another one
plugin.onRender(find)
plugin.onMessage((data) => { fan = data; draw() })

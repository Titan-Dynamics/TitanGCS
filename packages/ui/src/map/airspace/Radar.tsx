import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { DEG } from '@tgcs/core/mission/geodesy.ts'
import { readUnits, useSelectedKey, useSetting } from '../../stores/index.ts'
import { faded, token } from '../../theme/tokens.ts'
import { useMap } from '../MapView.tsx'
import { posesOf } from '../poses.ts'
import { IconButton } from '../../components/index.ts'
import { blips, type Blip, nextRange, RADAR_RANGE, ringStep, wheeled } from './blips.ts'
import { spriteShape } from './sprites.ts'
import { leavingTraffic, radarColors, sprite, threatColor, TRAFFIC_FADE, useTraffic } from './traffic.ts'
import './airspace.css'

/** room for the four points outside the last ring, and a little past them to the edge, in px */
const RIM = 20
/** an aircraft's picture is this much of its size on the 2D map, and of one on the ground this much of that */
const TINY = 0.36, GROUNDED = 0.7
/** How many of the nearest in the air have a tag, and a tag's room, in px */
const TAGS = 3, TAG = { out: 10, wide: 42, high: 11, text: 10.5 }
/** the size of its texts, in px */
const TEXT = 8
/** in the large one its texts, marks and aircraft are this much larger, the tags' texts less so, and so many more have a tag */
const LARGE = 1.35, LARGE_TAGS = 15
/** how much of the way to another range is left after each frame */
const EASE = 0.8
/** What the radar's face and its aircraft are written and drawn with: `dot` is one of the screen's own pixels, in px. */
interface Pen { ctx: CanvasRenderingContext2D; dot: number; snap(v: number, across: boolean): number; write(text: string, x: number, y: number, o: { size: number; weight?: number; color: string; align?: CanvasTextAlign }): void }
/** `x`, `y`: where the middle of the radar is in the canvas, in its own pixels. Texts are in whole pixels: between two they are blurred. */
function penOf(ctx: CanvasRenderingContext2D, dpr: number, x: number, y: number): Pen {
  const font = token('font.body'), snap = (v: number, across: boolean) => { const from = across ? x : y; return (Math.round(v * dpr + from) - from) / dpr }
  return {
    ctx, dot: 1 / dpr, snap,
    write(text, at, down, { size, weight = 600, color, align = 'center' }) {
      const high = Math.round(size * dpr) / dpr
      Object.assign(ctx, { fillStyle: color, font: `${weight} ${high}px ${font}`, textAlign: 'left', textBaseline: 'alphabetic' })
      // each letter in whole pixels too: one that starts between two is gray at its edges
      const letters = [...text].map((c) => ({ c, wide: Math.round(ctx.measureText(c).width * dpr) / dpr })), wide = letters.reduce((sum, l) => sum + l.wide, 0)
      let from = snap(at - (align === 'center' ? wide / 2 : align === 'right' ? wide : 0), true)
      // a capital is about 0.7 of the size high
      const foot = snap(down + high * 0.35, false)
      for (const l of letters) {
        ctx.fillText(l.c, from, foot)
        from += l.wide
      }
    },
  }
}
/**
 * Beside each of the nearest how much higher than the vehicle it is, on a line from it.
 * On the side away from the middle; one that would lie over another's is left out, the farther one's.
 */
function tags({ ctx, dot, write }: Pen, all: readonly Blip[], r: number, alt: number, color: string, large: boolean): void {
  const unit = readUnits().alt, taken: { x: number; y: number }[] = [], k = large ? LARGE : 1, out = TAG.out * k, wide = TAG.wide * k, high = TAG.high * k
  for (const b of all.filter((b) => !b.plane.onGround).slice(-(large ? LARGE_TAGS : TAGS)).reverse()) {
    const x = b.x * r, y = b.y * r, side = x < 0 ? -1 : 1, down = y < 0 ? -1 : 1
    const left = side > 0 ? x + out : x - out - wide, top = y + down * out - high / 2
    if (taken.some((t) => Math.abs(t.x - left) < wide && Math.abs(t.y - top) < high)) continue
    taken.push({ x: left, y: top })
    Object.assign(ctx, { lineWidth: dot, strokeStyle: faded(color, 0.6) })
    ctx.beginPath()
    ctx.moveTo(x + side * 5 * k, y + down * 5 * k)
    ctx.lineTo(x + side * (out - 3), y + down * (out - 2))
    ctx.stroke()
    const above = Math.round((b.plane.alt - alt) * unit.multiplier), at = x + side * out
    write(`${above < 0 ? '' : '+'}${above} ${unit.name}`, at, top + high / 2, { size: large ? 12 : TAG.text, color, align: side > 0 ? 'left' : 'right' })
  }
}

/**
 * The aircraft all round the vehicle, as on a tower's radar, over FLY's map: the views from behind the vehicle and from it show
 * those ahead alone. The vehicle is in the middle, and its top is the map's, so that what is to the right in the view is to the
 * right here. Each is the map's picture of it, small, in the color of the threat it is, the same in every view. On the theme's glass, as the
 * map's buttons, with thin gray lines, which no aircraft is taken for, and nothing that glows or turns. By the maintainer; there with the ADSB tick, while there is an aircraft.
 *
 * A press on it makes it large, over the map's lower right quarter, with a zoom of its own; its x, Esc or a press beside it
 * makes it the small circle again.
 */
export function Radar() {
  const map = useMap()
  const vehicle = useSelectedKey()
  const [ticked] = useSetting('enableadsb', false)
  // none yet, as while the first are asked for, and it is not there: an empty one says nothing
  const any = useTraffic((s) => s.planes.some((p) => p.obstacle === undefined))
  const on = ticked && vehicle !== undefined && any
  // it goes as the aircraft on the map do
  const [there, setThere] = useState(on)
  if (on && !there) setThere(true)
  useEffect(() => {
    if (on || !there) return
    const timer = setTimeout(() => setThere(false), TRAFFIC_FADE)
    return () => clearTimeout(timer)
  }, [on, there])
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [large, setLarge] = useState(false)
  if (!on && large) setLarge(false)
  // the large one's own range, which it keeps for the next time
  const [range, setRange] = useState(RADAR_RANGE)
  const wanted = useRef({ large, range })
  useEffect(() => { wanted.current = { large, range } }, [large, range])
  useEffect(() => {
    if (!large) return
    const el = box.current!
    // as it comes down, as a menu is closed: the map has seen it before, and does nothing else with that press (FlyMap.tsx closing)
    const down = (e: PointerEvent) => { if (!(e.target instanceof Node && el.contains(e.target))) setLarge(false) }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault()
      setLarge(false)
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      setRange((r) => wheeled(r, e.deltaY * (e.deltaMode === 1 ? 16 : 1) * (e.ctrlKey ? 5 : 1)))
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
      el.removeEventListener('wheel', wheel)
    }
  }, [large])
  useEffect(() => {
    if (!there) return
    const el = canvas.current!, ctx = el.getContext('2d', { colorSpace: 'display-p3' })!, poses = posesOf(map)
    let seen = RADAR_RANGE
    // As many pixels as the screen has for it, which a rounded width isn't: it would be stretched to them, and blurred
    const room = { width: 0, height: 0 }
    const sizes = new ResizeObserver(([e]) => {
      const exact = e?.devicePixelContentBoxSize?.[0]
      if (e) Object.assign(room, exact ? { width: exact.inlineSize, height: exact.blockSize } : { width: Math.round(e.contentRect.width * window.devicePixelRatio), height: Math.round(e.contentRect.height * window.devicePixelRatio) })
    })
    try { sizes.observe(el, { box: 'device-pixel-content-box' }) } catch { sizes.observe(el) } // Safari has no such box
    const off = poses.use(() => {
      const dpr = window.devicePixelRatio, { width, height } = room, w = width / dpr, h = height / dpr
      if (!width || !height) return
      if (el.width !== width || el.height !== height) Object.assign(el, { width, height })
      const { large } = wanted.current, k = large ? LARGE : 1, to = large ? wanted.current.range : RADAR_RANGE
      seen = Math.abs(seen - to) < to * 0.002 ? to : to + (seen - to) * EASE
      const range = seen, r = Math.min(w, h) / 2 - RIM * k, up = map.getBearing(), own = poses.get(vehicle)
      const line = token('map.radar.line'), text = token('map.radar.text')
      // its middle is that of a pixel: a line through it is one pixel wide, and not two that are half as bright
      const x = Math.floor(width / 2) + 0.5, y = Math.floor(height / 2) + 0.5, pen = penOf(ctx, dpr, x, y), { dot, write } = pen
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, width, height)
      ctx.setTransform(dpr, 0, 0, dpr, x, y)
      const turned = (deg: number, away: number) => [Math.sin((deg - up) * DEG) * away, -Math.cos((deg - up) * DEG) * away] as const
      // its face: a faint line every 30 degrees from the first ring out, the rings, and the scale at the last, a mark every 5 degrees
      const step = ringStep(range), each = (step / range) * r
      // the large one has rings and aircraft past its range too, to its corners
      const end = large ? Math.hypot(w, h) / 2 : r
      Object.assign(ctx, { lineWidth: dot, strokeStyle: faded(line, 0.1) })
      ctx.beginPath()
      for (let d = 0; d < 360; d += 30) {
        ctx.moveTo(...turned(d, each))
        ctx.lineTo(...turned(d, end))
      }
      ctx.stroke()
      const ring = (away: number, wide: number, strength: number) => {
        Object.assign(ctx, { lineWidth: wide, strokeStyle: faded(line, strength) })
        ctx.beginPath()
        ctx.arc(0, 0, away, 0, 2 * Math.PI)
        ctx.stroke()
      }
      for (let away = each; away < end; away += each) if (Math.abs(away - r) > 1) ring(away, dot, away < r ? 0.2 : 0.1)
      // the last ring's line, in whole pixels of the screen
      const rim = Math.max(1, Math.round(1.25 * dpr)) * dot
      ring(r, rim, 1)
      Object.assign(ctx, { lineWidth: dot, strokeStyle: line })
      ctx.beginPath()
      for (let d = 0; d < 360; d += 5) {
        ctx.moveTo(...turned(d, r))
        ctx.lineTo(...turned(d, r - (d % 30 ? (d % 10 ? 2 : 3.5) : 6) * k))
      }
      ctx.stroke()
      // outside it the four points, and a mark every 30 degrees between them
      ctx.lineWidth = rim
      ctx.beginPath()
      for (let d = 30; d < 360; d += 30) if (d % 90) {
        ctx.moveTo(...turned(d, r + 6 * k))
        ctx.lineTo(...turned(d, r + 11 * k))
      }
      ctx.stroke()
      for (let d = 0; d < 360; d += 90) write('NESW'[d / 90]!, ...turned(d, r + 8.5 * k), { size: 10 * k, weight: 700, color: text })
      // how many km the rings are, down from the middle, each on its line, which is not seen behind it
      for (let i = large ? 1 : 2; i * each < r - 6 * k; i++) {
        const at = i * each, km = String(Number(((i * step) / 1000).toFixed(1)))
        const wide = km.length * 5 * k + 4
        ctx.clearRect(-wide / 2, at - 4.5 * k, wide, 9 * k)
        write(km, 0, at, { size: TEXT * k, color: line })
      }
      if (!own) return
      // the aircraft, and those that were just turned off for as long as the map has them
      const now = Date.now(), going = leavingTraffic(), colors = radarColors(), reach = (end / r) * range
      for (const { planes, seen: left } of [{ planes: useTraffic.getState().planes, seen: 1 }, ...(going ? [going] : [])])
        for (const b of blips(planes, own, up, now, range, reach)) {
          const color = threatColor(b.plane, b.away, colors)
          const { name, scale } = sprite(b.plane.category), shape = spriteShape(name), size = scale * TINY * k * (b.plane.onGround ? GROUNDED : 1)
          if (!shape) continue
          ctx.save()
          ctx.globalAlpha = left
          ctx.translate(pen.snap(b.x * r, true), pen.snap(b.y * r, false))
          ctx.rotate(b.heads * DEG)
          ctx.scale(size, size)
          ctx.fillStyle = color
          ctx.fill(shape)
          ctx.restore()
        }
      tags(pen, blips(useTraffic.getState().planes, own, up, now, range, reach), r, own.alt, text, large)
      // where the vehicle heads, on the last ring: a dot in the theme's accent, three of that ring's line across (the maintainer's)
      ctx.fillStyle = token('accent.color')
      ctx.beginPath()
      ctx.arc(...turned(own.yaw, r), 1.5 * rim, 0, 2 * Math.PI)
      ctx.fill()
      // the vehicle
      ctx.save()
      ctx.rotate((own.yaw - up) * DEG)
      ctx.scale(k, k)
      ctx.fillStyle = text
      ctx.beginPath()
      ctx.moveTo(0, -5.5)
      ctx.lineTo(4, 4.5)
      ctx.lineTo(0, 2.2)
      ctx.lineTo(-4, 4.5)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    })
    return () => {
      off()
      sizes.disconnect()
    }
  }, [map, there, vehicle])
  if (!there) return null
  const km = `${Number((range / 1000).toFixed(range < 10_000 ? 1 : 0))} km`
  return (
    <div ref={box} className={`radar${on ? ' on' : ''}${large ? ' large' : ''}`} data-part="adsb-radar" role="group" aria-label="ADSB radar" style={{ '--fade': `${TRAFFIC_FADE}ms` } as CSSProperties}>
      <canvas ref={canvas} role="img" aria-label={`Aircraft within ${large ? km : `${RADAR_RANGE / 1000} km`}`} />
      {large
        ? (
          <>
            <IconButton className="close" icon="x" label="Close the radar" onClick={() => setLarge(false)} />
            <div className="zooms">
              <span className="n s12">{km}</span>
              <IconButton icon="minus" label="Radar farther" disabled={nextRange(range, 1) === range} onClick={() => setRange((r) => nextRange(r, 1))} />
              <IconButton icon="plus" label="Radar nearer" disabled={nextRange(range, -1) === range} onClick={() => setRange((r) => nextRange(r, -1))} />
            </div>
          </>
        )
        : <button type="button" className="open" aria-label="Enlarge the radar" onClick={() => setLarge(true)} />}
    </div>
  )
}

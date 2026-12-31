import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react'
import { DEG } from '@tgcs/core/util/math.ts'
import { fastRef, readField, readUnits, useSelectedKey, useSetting } from '../../stores/index.ts'
import { faded, token, useTokens } from '../../theme/tokens.ts'
import { useMap } from '../MapView.tsx'
import { posesOf } from '../poses.ts'
import { isLimited } from '../quality.ts'
import { useScreenShown } from '../../shell/shown.ts'
import { useLinger } from '../../theme/motion.ts'
import { IconButton } from '../../components/index.ts'
import { blips, type Blip, nextRange, RADAR_RANGE, ringStep, wheeled } from './blips.ts'
import { PlaneFacts } from './PlaneFacts.tsx'
import { spriteShape } from './sprites.ts'
import { factsFrom, leavingTraffic, nearestTraffic, radarColors, shownHeading, sprite, threatColor, TRAFFIC_FADE, useTraffic } from './traffic.ts'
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
/** how often it is drawn with Limited, whose map is always north up, in ms: the aircraft on it move by less than a pixel meanwhile */
const FLAT_MS = 250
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
 * A press on it makes it large, over the map's quarter that it is in, with a zoom of its own; its x, Esc or a press beside it
 * makes it the small circle again. The small one is at the map's top or its foot, by the maintainer: dragged up or down, it goes
 * to the nearer of the two once it is let go.
 */
export function Radar() {
  const map = useMap()
  const vehicle = useSelectedKey()
  const [ticked] = useSetting('enableadsb', false)
  // none yet, as while the first are asked for, and it is not there: an empty one says nothing
  const any = useTraffic((s) => s.planes.some((p) => p.obstacle === undefined))
  const on = ticked && vehicle !== undefined && any
  // it goes as the aircraft on the map do
  const there = useLinger(on, TRAFFIC_FADE)
  const box = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null)
  const [large, setLarge] = useState(false)
  if (!on && large) setLarge(false)
  const [top, setTop] = useSetting('ADSB_RadarTop', false)
  /** where the pointer has it, from 0 at the foot to 1 at the top, while it is dragged */
  const [drag, setDrag] = useState<number>()
  const pull = useRef<{ y: number; from: number; way: number; at?: number }>(undefined)
  const grab = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0) return
    const el = box.current!, look = getComputedStyle(el), px = (name: string) => parseFloat(look.getPropertyValue(name)) || 0
    e.currentTarget.setPointerCapture(e.pointerId)
    // from where it is seen, which something over the map can have moved (fly/map/Corners.tsx)
    const way = Math.max(1, el.parentElement!.clientHeight - el.offsetHeight - px('--foot') - px('--top')), at = el.getBoundingClientRect().top - el.parentElement!.getBoundingClientRect().top
    pull.current = { y: e.clientY, from: Math.min(1, Math.max(0, 1 - (at - px('--top')) / way)), way }
  }
  const move = (e: ReactPointerEvent) => {
    const p = pull.current
    // less than that is a press
    if (!p || (p.at === undefined && Math.abs(e.clientY - p.y) <= 4)) return
    setDrag((p.at = Math.min(1, Math.max(0, p.from + (p.y - e.clientY) / p.way))))
  }
  const drop = () => {
    if (pull.current?.at === undefined) return
    setDrag(undefined)
    setTop(pull.current.at > 0.5)
  }
  /** a drag ends with a click too, which enlarges nothing */
  const press = () => {
    if (pull.current?.at === undefined) setLarge(true)
    pull.current = undefined
  }
  /** where each aircraft was drawn last, in px from the radar's corner, and the one under the pointer of the large one */
  const drawn = useRef<{ id: string; x: number; y: number }[]>([])
  const [hover, setHover] = useState<{ id: string; x: number; y: number }>()
  if (!large && hover) setHover(undefined)
  const look = (e: ReactPointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top
    const near = drawn.current.map((d) => ({ ...d, by: Math.hypot(d.x - x, d.y - y) })).filter((d) => d.by < 14).sort((a, b) => a.by - b.by)[0]
    setHover(near && { id: near.id, x, y })
  }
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
    let seen = RADAR_RANGE, faced = '', facedIn: object | undefined, last = -Infinity
    /** its face: the rings, the lines and marks, its four points and how many km the rings are */
    const face = document.createElement('canvas')
    // As many pixels as the screen has for it, which a rounded width isn't: it would be stretched to them, and blurred
    const room = { width: 0, height: 0 }
    const sizes = new ResizeObserver(([e]) => {
      const exact = e?.devicePixelContentBoxSize?.[0]
      if (e) Object.assign(room, exact ? { width: exact.inlineSize, height: exact.blockSize } : { width: Math.round(e.contentRect.width * window.devicePixelRatio), height: Math.round(e.contentRect.height * window.devicePixelRatio) })
    })
    try { sizes.observe(el, { box: 'device-pixel-content-box' }) } catch { sizes.observe(el) } // Safari has no such box
    const off = poses.use((at) => {
      const dpr = window.devicePixelRatio, { width, height } = room, w = width / dpr, h = height / dpr
      if (!width || !height) return
      const { large } = wanted.current, k = large ? LARGE : 1, to = large ? wanted.current.range : RADAR_RANGE
      if (isLimited() && seen === to && el.width === width && el.height === height && !leavingTraffic() && at - last < FLAT_MS) return
      last = at
      if (el.width !== width || el.height !== height) Object.assign(el, { width, height })
      seen = Math.abs(seen - to) < to * 0.002 ? to : to + (seen - to) * EASE
      const range = seen, r = Math.min(w, h) / 2 - RIM * k, up = map.getBearing(), own = poses.get(vehicle)
      const line = token('map.radar.line'), text = token('map.radar.text')
      // its middle is that of a pixel: a line through it is one pixel wide, and not two that are half as bright
      const x = Math.floor(width / 2) + 0.5, y = Math.floor(height / 2) + 0.5, pen = penOf(ctx, dpr, x, y), { dot } = pen
      // the large one has rings and aircraft past its range too, to its corners; the last ring's line is in whole pixels of the screen
      const end = large ? Math.hypot(w, h) / 2 : r, rim = Math.max(1, Math.round(1.25 * dpr)) * dot
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, width, height)
      const turned = (deg: number, away: number) => [Math.sin((deg - up) * DEG) * away, -Math.cos((deg - up) * DEG) * away] as const
      // The face is drawn again only where it changed: its size, its range, the way up, to a tenth of a degree, or the theme. On
      // a map that keeps north up, and above a vehicle that holds its heading, that is once
      const key = [width, height, Math.round(range), Math.round(up * 10), large].join(), theme = useTokens.getState().all
      if (key !== faced || theme !== facedIn) {
        faced = key
        facedIn = theme
        if (face.width !== width || face.height !== height) Object.assign(face, { width, height })
        const fc = face.getContext('2d', { colorSpace: 'display-p3' })!, pen = penOf(fc, dpr, x, y)
        fc.setTransform(1, 0, 0, 1, 0, 0)
        fc.clearRect(0, 0, width, height)
        fc.setTransform(dpr, 0, 0, dpr, x, y)
        // its face: a faint line every 30 degrees from the first ring out, the rings, and the scale at the last, a mark every 5 degrees
        const step = ringStep(range), each = (step / range) * r
        Object.assign(fc, { lineWidth: pen.dot, strokeStyle: faded(line, 0.1) })
        fc.beginPath()
        for (let d = 0; d < 360; d += 30) {
          fc.moveTo(...turned(d, each))
          fc.lineTo(...turned(d, end))
        }
        fc.stroke()
        const ring = (away: number, wide: number, strength: number) => {
          Object.assign(fc, { lineWidth: wide, strokeStyle: faded(line, strength) })
          fc.beginPath()
          fc.arc(0, 0, away, 0, 2 * Math.PI)
          fc.stroke()
        }
        for (let away = each; away < end; away += each) if (Math.abs(away - r) > 1) ring(away, pen.dot, away < r ? 0.2 : 0.1)
        // the last ring's line, in whole pixels of the screen
        ring(r, rim, 1)
        Object.assign(fc, { lineWidth: pen.dot, strokeStyle: line })
        fc.beginPath()
        for (let d = 0; d < 360; d += 5) {
          fc.moveTo(...turned(d, r))
          fc.lineTo(...turned(d, r - (d % 30 ? (d % 10 ? 2 : 3.5) : 6) * k))
        }
        fc.stroke()
        // outside it the four points, and a mark every 30 degrees between them
        fc.lineWidth = rim
        fc.beginPath()
        for (let d = 30; d < 360; d += 30) if (d % 90) {
          fc.moveTo(...turned(d, r + 6 * k))
          fc.lineTo(...turned(d, r + 11 * k))
        }
        fc.stroke()
        for (let d = 0; d < 360; d += 90) pen.write('NESW'[d / 90]!, ...turned(d, r + 8.5 * k), { size: 10 * k, weight: 700, color: text })
        // how many km the rings are, down from the middle, each on its line, which is not seen behind it
        for (let i = large ? 1 : 2; i * each < r - 6 * k; i++) {
          const at = i * each, km = String(Number(((i * step) / 1000).toFixed(1)))
          const wide = km.length * 5 * k + 4
          fc.clearRect(-wide / 2, at - 4.5 * k, wide, 9 * k)
          pen.write(km, 0, at, { size: TEXT * k, color: line })
        }
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.drawImage(face, 0, 0)
      ctx.setTransform(dpr, 0, 0, dpr, x, y)
      drawn.current = []
      if (!own) return
      // the aircraft, and those that were just turned off for as long as the map has them
      const now = Date.now(), going = leavingTraffic(), colors = radarColors(), reach = (end / r) * range
      // turned as the map has them, over a second to each heading they report
      const eased = (p: { id: string; heading: number }) => shownHeading(p.id, p.heading)
      // as many as the map has (Max), the nearest
      const mostNear = nearestTraffic(useTraffic.getState().planes, own, now)
      for (const { planes, seen: left } of [{ planes: mostNear, seen: 1 }, ...(going ? [going] : [])])
        for (const b of blips(planes, own, up, now, range, reach, eased)) {
          const color = threatColor(b.plane, b.away, colors)
          const { name, scale } = sprite(b.plane.category, b.plane.type), shape = spriteShape(name), size = scale * TINY * k * (b.plane.onGround ? GROUNDED : 1)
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
      const shown = blips(mostNear, own, up, now, range, reach, eased)
      drawn.current = shown.map((b) => ({ id: b.plane.id, x: x / dpr + b.x * r, y: y / dpr + b.y * r }))
      tags(pen, shown, r, own.alt, text, large)
      // where the vehicle heads: a faint dotted line from it to the last ring (the maintainer's)
      ctx.save()
      Object.assign(ctx, { lineWidth: rim, strokeStyle: faded(text, 0.35), lineCap: 'round' })
      ctx.setLineDash([0, 4 * k])
      ctx.beginPath()
      ctx.moveTo(...turned(own.yaw, 8 * k))
      ctx.lineTo(...turned(own.yaw, r))
      ctx.stroke()
      ctx.restore()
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
    <div ref={box} className={`radar${on ? ' on' : ''}${large ? ' large' : ''}${top ? ' top' : ''}${drag === undefined ? '' : ' held'}`} data-part="adsb-radar" role="group" aria-label="ADS-B radar" style={{ '--fade': `${TRAFFIC_FADE}ms`, '--up': drag ?? (top ? 1 : 0) } as CSSProperties}>
      <canvas ref={canvas} {...(large && { onPointerMove: look, onPointerLeave: () => setHover(undefined) })} role="img" aria-label={`Aircraft within ${large ? km : `${RADAR_RANGE / 1000} km`}`} />
      {large
        ? (
          <>
            <span className="name">ADS-B</span>
            {hover && <RadarTip {...hover} vehicle={vehicle} right={hover.x > (box.current?.clientWidth ?? 0) / 2} />}
            <IconButton className="close" icon="x" label="Close the radar" onClick={() => setLarge(false)} />
            <div className="zooms">
              <span className="n s12">{km}</span>
              <IconButton icon="minus" label="Radar farther" disabled={nextRange(range, 1) === range} onClick={() => setRange((r) => nextRange(r, 1))} />
              <IconButton icon="plus" label="Radar nearer" disabled={nextRange(range, -1) === range} onClick={() => setRange((r) => nextRange(r, -1))} />
            </div>
          </>
        )
        : <button type="button" className="open" aria-label="Enlarge the radar" onPointerDown={grab} onPointerMove={move} onPointerUp={drop} onPointerCancel={drop} onClick={press} />}
    </div>
  )
}
/** The map's tooltip of an aircraft (AdsbLayer.tsx PlaneTip), beside the pointer on the large radar: on its other side near the right edge. */
function RadarTip({ id, x, y, vehicle, right }: { id: string; x: number; y: number; vehicle: string | undefined; right: boolean }) {
  const plane = useTraffic((s) => s.planes.find((p) => p.id === id))
  // while its screen is in sight, and as it is now when that is back
  const shown = useScreenShown()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!shown) return
    const tick = () => { setNow(Date.now()) }
    tick()
    const timer = setInterval(tick, 250)
    return () => { clearInterval(timer) }
  }, [shown])
  if (!plane) return null
  const fast = vehicle === undefined ? undefined : fastRef(vehicle).current
  const facts = factsFrom(plane, readUnits(), now, fast && { lat: fast.lat, lng: fast.lng, altasl: readField('altasl', vehicle) ?? 0 })
  return (
    <div className="pill ghost plane-tip" role="tooltip" style={{ top: Math.max(8, y - 30), ...(right ? { right: `calc(100% - ${x - 18}px)` } : { left: x + 18 }) }}>
      <PlaneFacts facts={facts} />
    </div>
  )
}

import { MercatorCoordinate } from 'maplibre-gl'
import { useLayoutEffect, useRef, type PointerEvent, type SyntheticEvent } from 'react'
import { easeInOutCubic } from '@tgcs/core/util/math.ts'
import { useMap, type LngLat } from '../map/index.ts'
import { project3, sceneOf } from '../map/scene3d.ts'
import { still } from '../theme/motion.ts'
import { amount } from '../theme/tokens.ts'
import { flat, headingTo, turned, type End } from './locations.ts'

/** From home to the arrow where the map isn't foreshortened, in pixels. */
const REACH = 140
/** a short way on the map, of the world's width: how large that is on the screen gives the way to the arrow */
const SHORT = 1e-6
/** the ring's corners, in degrees apart */
const STEP = 5
// the map, and home's own marker, would take these for a drag of theirs or a click on the map
const keep = (e: SyntheticEvent) => { e.stopPropagation() }

/** The heading as a line on the ground from home, with an arrow at its end to turn it by, as the map is tilted and turned. */
export function HeadingDial({ at: { lat, lng }, alt = 0, heading, onChange }: { at: LngLat; alt?: number | undefined; heading: number; onChange: (heading: number) => void }) {
  const map = useMap()
  const dial = useRef<HTMLDivElement>(null), ring = useRef<SVGPathElement>(null), edge = useRef<SVGLineElement>(null), line = useRef<SVGLineElement>(null), arrow = useRef<HTMLSpanElement>(null)
  /** the heading the arrow is at, on its way to the one that is set; and whether it is being dragged, and there at once */
  const shown = useRef(heading), held = useRef(false)
  /** where each heading's end is on the screen now, from home */
  const ends = (): End => {
    const home = MercatorCoordinate.fromLngLat([lng, lat]), middle = project3(map, { lat, lng, alt })
    const from = (h: number, far: number) => {
      const a = (h * Math.PI) / 180, to = new MercatorCoordinate(home.x + Math.sin(a) * far, home.y - Math.cos(a) * far).toLngLat()
      const p = middle && project3(map, { lat: to.lat, lng: to.lng, alt })
      return p && middle && { x: p.x - middle.x, y: p.y - middle.y }
    }
    // across the screen, where nothing is foreshortened
    const across = from(map.getBearing() + 90, SHORT), size = across && Math.hypot(across.x, across.y)
    // before the first picture
    if (!size) return flat(REACH)
    return (h) => from(h, (REACH / size) * SHORT)
  }
  const redraw = useRef(() => {})
  useLayoutEffect(() => {
    let was = ''
    const draw = () => {
      const end = ends(), to = end(shown.current)
      const d = Array.from({ length: 360 / STEP }, (_, i) => end(i * STEP)).flatMap((p) => (p ? [`${p.x.toFixed(1)} ${p.y.toFixed(1)}`] : [])).join('L')
      const now = `${d} ${to?.x} ${to?.y}`
      if (now === was) return
      was = now
      ring.current!.setAttribute('d', d && `M${d}Z`)
      // behind the eye there is no arrow
      dial.current!.style.visibility = to ? '' : 'hidden'
      if (!to) return
      for (const l of [edge.current!, line.current!]) {
        l.setAttribute('x2', String(to.x))
        l.setAttribute('y2', String(to.y))
      }
      arrow.current!.style.transform = `translate(${to.x}px, ${to.y}px) rotate(${Math.atan2(to.x, -to.y)}rad)`
    }
    draw()
    redraw.current = draw
    const scene = sceneOf(map)
    scene.onDraw.add(draw)
    return () => { scene.onDraw.delete(draw) }
  }, [map, lat, lng, alt])
  // another place's heading, or one that was typed, is turned to; one that is dragged is there at once
  useLayoutEffect(() => {
    const from = shown.current, start = performance.now(), ms = held.current || still() ? 0 : amount('motion.long') * 1000
    let frame = 0
    const step = (now: number) => {
      const t = ms > 0 ? Math.min(1, Math.max(0, now - start) / ms) : 1
      shown.current = turned(from, heading, easeInOutCubic(t))
      redraw.current()
      if (t < 1) frame = requestAnimationFrame(step)
    }
    if (from !== heading) step(start)
    return () => { cancelAnimationFrame(frame) }
  }, [heading])
  const turn = (e: PointerEvent) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
    const { left, top } = dial.current!.getBoundingClientRect()
    held.current = true
    onChange(headingTo(e.clientX - left, e.clientY - top, ends()))
  }
  return (
    <div ref={dial} className="sitl-dial">
      <svg aria-hidden="true">
        <path ref={ring} />
        <line ref={edge} className="edge" />
        <line ref={line} />
      </svg>
      <span ref={arrow} className="sitl-turn" data-tip="Drag to turn the heading"
        onPointerDown={(e) => { if (e.button === 0) e.currentTarget.setPointerCapture(e.pointerId) }} onPointerMove={turn} onLostPointerCapture={() => { held.current = false }}
        onMouseDown={keep} onTouchStart={keep} onClick={keep} onDoubleClick={keep}>
        <svg aria-hidden="true" width="36" height="36" viewBox="-18 -18 36 36"><path d="M0-12 12 10H-12Z" /></svg>
      </span>
    </div>
  )
}

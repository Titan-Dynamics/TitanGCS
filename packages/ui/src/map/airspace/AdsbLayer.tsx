import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { takeClick } from '../clicks.ts'
import { predict } from '@tgcs/core/outputs/adsb/index.ts'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { fastRef, readField, readUnits, useSelectedKey } from '../../stores/index.ts'
import { MapMarker } from '../layers.tsx'
import { project3 } from '../scene3d.ts'
import { useMap, type LngLat } from '../MapView.tsx'
import { IconButton } from '../../components/index.ts'
import { PlaneFacts } from './PlaneFacts.tsx'
import { factsFrom, nearestTraffic, sprite, trafficFrom, useTraffic } from './traffic.ts'
import { ABOVE_GROUND, drawnHalf } from './sprites.ts'
import { pixelsPerMeter } from '../eye.ts'
import { mapMode, rigged } from '../view-mode.ts'
import { frameLoop, mapSight } from '../sight.ts'
import { useScreenShown } from '../../shell/shown.ts'
import { token } from '../../theme/tokens.ts'
import { isFinger, pixelRatio } from '../../stores/form.ts'

/**
 * What goes with the aircraft around, which are drawn in the map's own picture at their height (ModelLayer.tsx): their facts
 * under the mouse and where one was pressed; and what the vehicle's obstacle avoidance sees, as circles on the ground.
 */
export function AdsbLayer() {
  const map = useMap()
  const canvas = useRef<HTMLCanvasElement>(null)
  const [tip, setTip] = useState<string>()
  // a press on a plane keeps its tooltip open, as TP's DisplayICAO does; it is closed by its x, and all of them by Esc and by a press
  // beside the planes: those have moved on when one of them is to be pressed again
  const [kept, setKept] = useState<readonly string[]>([])
  const open = useRef(false)
  useEffect(() => { open.current = kept.length > 0 }, [kept])
  const any = useTraffic((s) => s.planes.length > 0)
  // turned off, the aircraft are forgotten, and the cards that were kept open with them
  const on = useTraffic((s) => s.on)
  const [wasOn, setWasOn] = useState(on)
  if (wasOn !== on) {
    setWasOn(on)
    if (!on && kept.length) setKept([])
  }

  useEffect(() => {
    const el = canvas.current!, ctx = el.getContext('2d')!
    let drawn = false
    const paint = () => {
      const { planes } = useTraffic.getState()
      if (!planes.length && !drawn) return
      const { clientWidth: w, clientHeight: h } = el, dpr = pixelRatio()
      if (el.width !== Math.round(w * dpr) || el.height !== Math.round(h * dpr)) Object.assign(el, { width: Math.round(w * dpr), height: Math.round(h * dpr) })
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, h)
      drawn = planes.length > 0
      const now = Date.now()
      for (const p of planes) {
        if (p.obstacle === undefined) continue
        const at = predict(p, now), { x, y } = map.project([at.lng, at.lat])
        if (x < -60 || y < -60 || x > w + 60 || y > h + 60) continue
        ctx.strokeStyle = token('map.traffic.danger')
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.arc(x, y, Math.max(2, p.obstacle / metersPerPixel(at.lat, map.getZoom())), 0, 2 * Math.PI)
        ctx.stroke()
      }
    }
    // every frame while there are aircraft, or their circles are still to be wiped, and the map is in sight (sight.ts)
    const loop = frameLoop(mapSight(map), paint, () => drawn || useTraffic.getState().planes.length > 0)
    const off = useTraffic.subscribe(loop.wake)
    // with the map as it is drawn, so that a drag does not leave them a frame behind the ground: as VehicleLayer
    map.on('render', paint)
    return () => {
      off()
      loop.stop()
      map.off('render', paint)
    }
  }, [map])

  useEffect(() => {
    if (!any) return
    const at = (e: { point: { x: number; y: number } }) => {
      const now = Date.now(), middle = map.getCenter()
      // those the map shows: as many as Max, the nearest
      return nearestTraffic(useTraffic.getState().planes, trafficFrom({ lat: middle.lat, lng: middle.lng }), now).filter((p) => p.obstacle === undefined).map((p) => {
        // where the map draws it, lifted off the ground as it is (ModelLayer), and on most of its picture: up close that is far
        // wider than the 22 pixels from its middle that are enough from afar
        const at = predict(p, now), ground = map.queryTerrainElevation([at.lng, at.lat]), to = { ...at, alt: Math.max(at.alt, (ground ?? at.alt) + ABOVE_GROUND) }
        const q = project3(map, to), reach = Math.max(isFinger() ? 32 : 22, drawnHalf(sprite(p.category, p.type).scale, pixelsPerMeter(map, to), rigged(mapMode(map))) * 0.7)
        const away = q ? Math.hypot(q.x - e.point.x, q.y - e.point.y) : Infinity
        return { id: p.id, away, near: away < reach }
      }).filter((p) => p.near).sort((a, b) => a.away - b.away)[0]?.id
    }
    let mouse: { point: { x: number; y: number } } | undefined
    const look = () => { setTip(mouse && at(mouse)) }
    const move = (e: { point: { x: number; y: number } }) => {
      mouse = e
      look()
    }
    const leave = () => {
      mouse = undefined
      look()
    }
    // the planes fly out from under a mouse that rests, and in: while the map is in sight
    const sight = mapSight(map)
    const timer = setInterval(() => { if (sight.shown()) look() }, 250)
    const click = (e: { point: { x: number; y: number }; originalEvent: Event }) => {
      const id = at(e)
      // on an aircraft, or one that closes the cards that are open: not a press on the bare map (clicks.ts)
      if (id !== undefined || open.current) takeClick(e.originalEvent)
      setKept((k) => (id === undefined ? (k.length ? [] : k) : k.includes(id) ? k.filter((i) => i !== id) : [...k, id]))
    }
    map.on('mousemove', move)
    map.on('mouseout', leave)
    map.on('click', click)
    return () => {
      clearInterval(timer)
      map.off('mousemove', move)
      map.off('mouseout', leave)
      map.off('click', click)
    }
  }, [map, any])
  const some = kept.length > 0
  useEffect(() => {
    if (!some) return
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape' && !e.defaultPrevented) setKept([]) }
    window.addEventListener('keydown', key)
    return () => { window.removeEventListener('keydown', key) }
  }, [some])

  return (
    <>
      <canvas ref={canvas} aria-hidden style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }} />
      {[...new Set([...kept, ...(tip ? [tip] : [])])].map((id) => <PlaneTip key={id} id={id} {...(kept.includes(id) && { onClose: () => setKept((k) => k.filter((i) => i !== id)) })} />)}
    </>
  )
}

/** A press on it is not one on the map, which would put a waypoint there: the map hears of it before React does. */
const closes = (close: () => void) => (el: HTMLElement | null) => {
  const stop = (e: Event) => { e.stopPropagation() }, click = (e: Event) => {
    e.stopPropagation()
    close()
  }
  const kinds = ['mousedown', 'touchstart', 'dblclick'] as const
  el?.addEventListener('click', click)
  for (const k of kinds) el?.addEventListener(k, stop)
  return () => {
    el?.removeEventListener('click', click)
    for (const k of kinds) el?.removeEventListener(k, stop)
  }
}
/** `onClose`: of one that stays until then. */
function PlaneTip({ id, onClose }: { id: string; onClose?: () => void }) {
  const plane = useTraffic((s) => s.planes.find((p) => p.id === id))
  const vehicle = useSelectedKey()
  // with the plane as it flies, while its screen is in sight, and from where it is as that is back
  const shown = useScreenShown()
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!shown) return
    const tick = () => { setNow(Date.now()) }
    tick()
    const timer = setInterval(tick, 100)
    return () => { clearInterval(timer) }
  }, [shown])
  if (!plane) return null
  const fast = vehicle === undefined ? undefined : fastRef(vehicle).current
  const own = fast && { lat: fast.lat, lng: fast.lng, altasl: readField('altasl', vehicle) ?? 0 }
  const facts = factsFrom(plane, readUnits(), now, own)
  return (
    <Beside at={predict(plane, now)} lifted>{(style) => (
      <div className="pill ghost plane-tip" role="tooltip" style={style}>
        <PlaneFacts facts={facts} />
        {onClose && <span ref={closes(onClose)}><IconButton icon="x" iconSize={13} label={`Close ${facts.name}`} /></span>}
      </div>
    )}</Beside>
  )
}
/** Beside a place, on its other side near the right edge, where it would be cut off. `lifted`: at the place's height on the tilted map. */
function Beside({ at, lifted = false, children }: { at: LngLat & { alt?: number }; lifted?: boolean; children(style: CSSProperties): ReactNode }) {
  const map = useMap()
  const left = map.project(at).x > map.getContainer().clientWidth / 2
  return <MapMarker key={String(left)} at={at} anchor={left ? 'right' : 'left'} z={5} alt={lifted ? at.alt : undefined}>{children({ [left ? 'marginRight' : 'marginLeft']: 26 })}</MapMarker>
}
export const Tip = ({ at, text }: { at: LngLat; text: string }) => (
  <Beside at={at}>{(style) => <div className="pill ghost s12" role="tooltip" style={{ ...style, height: 'auto', padding: '5px 10px', whiteSpace: 'pre-line', pointerEvents: 'none' }}>{text}</div>}</Beside>
)

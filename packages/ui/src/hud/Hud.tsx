import { useEffect, useLayoutEffect, useRef, useState, type MouseEvent } from 'react'
import { defaultHudOptions, type HudData, type HudOptions } from './data.ts'
import { drawHud } from './draw.ts'
import { Frames } from './frames.ts'
import { onIcon } from './legacy/icons.ts'
import type { Zone } from './look.ts'
import { HudEase } from './smooth.ts'
import { amount, useTokens } from '../theme/tokens.ts'
import { flashes, isOpen } from './titan/frame.ts'
import { BLINK_MS } from './titan/rules.ts'

const names: Record<Zone['id'], string> = { ekf: 'EKF Status', vibe: 'Vibration', gps1: 'GPS 1', gps2: 'GPS 2', prearm: 'Prearm Status' }

export interface HudProps {
  data: HudData
  options?: HudOptions
  /** the EKF's mark, the vibration's, a GPS's or the pre-arm text was pressed; `at`: the mark */
  onZone?: (id: Zone['id'], at: Element) => void
  onContextMenu?: (e: MouseEvent) => void
  onDoubleClick?: () => void
  /** the marks are off, over a video; the menu still opens here */
  hidden?: boolean
  /** draws over the HUD, in CSS pixels: the plugins */
  onPaint?: ((ctx: CanvasRenderingContext2D, width: number, height: number) => void) | undefined
  /** drawn every frame, eased between the vehicle's reports as its model on the map is (smooth.ts) */
  smooth?: boolean
  /** whose data it is: another vehicle's is not eased to from the last one's */
  of?: string | undefined
  /** nobody can see it, as its screen is not the one in sight: it draws nothing until it is back, and then at once */
  paused?: boolean
}

/** how the marks come and go where they are hidden and shown, in ms */
const FADE_MS = 250
const FADE = `opacity ${FADE_MS}ms ease`
/**
 * How long the HUD's own sky and ground take to go where a video's picture takes their place, and to come back when it has
 * gone, in ms: twice the theme's long motion, and no time where a theme has none. The picture's own way in and out takes as
 * long (video/HudBackground.tsx).
 */
export const groundFade = (): number => amount('motion.long') * 2000
/** Slow, fast, slow. */
const eased = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/**
 * What of its own sky and ground the HUD draws for how much of them there is, 0 to 1: all, none, or both, the one under the
 * other. By how much there is and not by what is asked for: as they start to go they are all there still, and as they start to
 * come there are none yet. Drawn by what was asked, the first picture of each way had the video bare, or the ground whole.
 */
export const groundDrawn = (amount: number): 'horizon' | 'none' | 'both' => (amount >= 1 ? 'horizon' : amount <= 0 ? 'none' : 'both')
/** The head-up display. It fills its parent; the parent sets the aspect ratio. */
export function Hud({ data, options = defaultHudOptions, onZone, onContextMenu, onDoubleClick, hidden = false, onPaint, smooth = false, of, paused = false }: HudProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const latest = useRef({ data, options, onPaint, smooth, of })
  const [ease] = useState(() => new HudEase())
  const frames = useRef<Frames>(undefined)
  // in sight again: it starts from what it shows now, and not on its way there from what it showed as it went
  const back = useRef(false)
  const [zones, setZones] = useState<Zone[]>([])
  // the marks hidden over a video draw nothing once they have faded out
  const [faded, setFaded] = useState(hidden)
  useEffect(() => {
    if (!hidden) {
      setFaded(false)
      return
    }
    const timer = setTimeout(() => { setFaded(true) }, FADE_MS)
    return () => { clearTimeout(timer) }
  }, [hidden])
  const resting = paused || (hidden && faded)

  useLayoutEffect(() => {
    const el = canvas.current!
    const ctx = el.getContext('2d')!
    let key = ''
    // How much of its own sky and ground it has, 0 to 1, and where that is on its way to: they go and come over a while, by
    // the maintainer, and do not snap. Drawn twice while they do, with them and without, the one under the other.
    let ground = latest.current.options.background === 'horizon' ? 1 : 0, going: { from: number; to: number; start: number } | undefined
    let under: HTMLCanvasElement | undefined
    const draw = () => {
      const { clientWidth: w, clientHeight: h } = el
      if (!w || !h) return
      const dpr = window.devicePixelRatio || 1
      const pw = Math.round(w * dpr), ph = Math.round(h * dpr)
      if (el.width !== pw || el.height !== ph) {
        el.width = pw
        el.height = ph
      }
      const now = latest.current
      if (back.current) {
        back.current = false
        ease.reset()
        going = undefined
        ground = now.options.background === 'horizon' ? 1 : 0
      }
      // between two reports it is on its way from the one to the other
      const between = now.smooth ? ease.update(now.data, performance.now(), now.of) : undefined
      const data = between?.data ?? now.data, time = Date.now()
      const want = now.options.background === 'horizon' ? 1 : 0, took = groundFade()
      if (want !== (going?.to ?? ground)) going = took > 0 ? { from: ground, to: want, start: performance.now() } : undefined
      if (going) {
        const t = (performance.now() - going.start) / took
        ground = t >= 1 ? going.to : going.from + (going.to - going.from) * eased(t)
        if (t >= 1) going = undefined
      } else ground = want
      let next: Zone[]
      const drawn = groundDrawn(ground)
      if (drawn === 'both') {
        under ??= document.createElement('canvas')
        if (under.width !== pw || under.height !== ph) {
          under.width = pw
          under.height = ph
        }
        drawHud(under.getContext('2d')!, w, h, dpr, data, { ...now.options, background: 'horizon' }, time)
        next = drawHud(ctx, w, h, dpr, data, { ...now.options, background: 'none' }, time)
        ctx.setTransform(1, 0, 0, 1, 0, 0)
        ctx.globalCompositeOperation = 'destination-over'
        ctx.globalAlpha = ground
        ctx.drawImage(under, 0, 0)
        ctx.globalAlpha = 1
        ctx.globalCompositeOperation = 'source-over'
      } else next = drawHud(ctx, w, h, dpr, data, { ...now.options, background: drawn }, time)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      now.onPaint?.(ctx, w, h)
      // and is drawn again with the next frame until it is there
      if (between?.moving || going) loop.request()
      const k = next.map((z) => `${z.id},${z.x | 0},${z.y | 0},${z.w | 0}`).join()
      if (k !== key) {
        key = k
        setZones(next)
      }
    }
    const loop = new Frames(draw)
    frames.current = loop
    // a page that comes back after it was put away starts where the vehicle is too
    back.current = true
    // drawn at once: waiting a frame would show the old picture stretched
    const sizes = new ResizeObserver(() => { loop.now() })
    sizes.observe(el)
    const icons = onIcon(() => { loop.request() })
    // text in a font of the theme's own, which may come after the first frame
    const fonts = () => { loop.request() }
    void document.fonts.ready.then(fonts)
    document.fonts.addEventListener('loadingdone', fonts)
    return () => {
      icons()
      document.fonts.removeEventListener('loadingdone', fonts)
      sizes.disconnect()
      loop.stop()
      frames.current = undefined
    }
  }, [])

  const tokens = useTokens((s) => s.all)
  useLayoutEffect(() => {
    latest.current = { data, options, onPaint, smooth, of }
    frames.current?.request()
  }, [data, options, onPaint, tokens, smooth, of])
  // out of sight it draws nothing, and back in sight it draws what is now before the next paint
  useLayoutEffect(() => {
    const loop = frames.current
    if (!loop) return
    if (loop.resting && !resting) back.current = true
    loop.rest(resting)
  }, [resting])

  // ARMED goes 8 s after arming, though nothing else may change by then
  useEffect(() => {
    if (resting || !data.armed || data.armedAt === undefined) return
    const left = data.armedAt + 8000 - Date.now()
    if (left <= 0) return
    const timer = setTimeout(() => frames.current?.request(), left + 20)
    return () => { clearTimeout(timer) }
  }, [data.armed, data.armedAt, resting])

  // a warning goes on flashing though nothing comes any more, which is what it warns of
  const flashing = flashes(data, options)
  useEffect(() => {
    if (!flashing || resting) return
    let timer = 0
    const next = () => {
      frames.current?.request()
      timer = window.setTimeout(next, BLINK_MS - (Date.now() % BLINK_MS) + 1)
    }
    next()
    return () => { clearTimeout(timer) }
  }, [flashing, resting])

  // Snipes' and Legacy's NaN error says the time, to the second, though the attitude stays no number
  const clock = (options.style === 'snipes' || options.style === 'legacy') && [data.roll, data.pitch, data.heading].some(Number.isNaN)
  useEffect(() => {
    if (!clock || resting) return
    let timer = 0
    const next = () => {
      timer = window.setTimeout(() => {
        frames.current?.request()
        next()
      }, 1000 - (Date.now() % 1000) + 1)
    }
    next()
    return () => { clearTimeout(timer) }
  }, [clock, resting])

  return (
    <div className="hud" data-part="hud" style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }} onContextMenu={onContextMenu} onDoubleClick={onDoubleClick}>
      {/* it comes and goes over the video by fading, as it does over the map (fly/map/FlyMap.tsx HUD_FADE): Alt+H */}
      <canvas ref={canvas} role="img" aria-label={describe(data)} style={{ display: 'block', width: '100%', height: '100%', opacity: hidden ? 0 : options.style === 'snipes' && !data.connected ? 0.45 : 1, transition: FADE }} />
      {onZone && !hidden && zones.map((z) => (
        <button key={z.id} type="button" aria-label={names[z.id]} data-tip={names[z.id]} onClick={(e) => { onZone(z.id, e.currentTarget) }} onDoubleClick={(e) => { e.stopPropagation() }}
          style={{ position: 'absolute', left: z.x, top: z.y, width: z.w, height: z.h, background: 'none', border: 0, padding: 0, cursor: 'pointer' }} />
      ))}
    </div>
  )
}

function describe(d: HudData): string {
  if (!isOpen(d)) return 'Head-up display: not connected'
  const n = (v: number) => v.toFixed(0)
  return `Head-up display: ${d.armed ? 'armed' : 'disarmed'}, airspeed ${n(d.airspeed)} ${d.speedUnit}, altitude ${n(d.alt)} ${d.altUnit}, heading ${n(d.heading)} degrees`
}

import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { token } from '../theme/tokens.ts'
import { haltGlide } from './camera.ts'
import { mapMode, note } from './view-mode.ts'

/** the longest the view stays for the pictures of the place to come, in ms */
const WAITS = 250
/** how far it is blurred for each px a millisecond that it goes */
const BLUR = 4, FILTER = 'map-swipe'
function svg(name: string, attributes: Record<string, string | number>, ...children: Element[]): Element {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name)
  for (const [key, value] of Object.entries(attributes)) el.setAttribute(key, String(value))
  el.append(...children)
  return el
}
/** what ends a swipe that is under way */
const under = new WeakMap<GlMap, () => void>()
/** what lets go of the place it went to last */
const held = new WeakMap<GlMap, () => void>()
/**
 * A tilted map has the place in its middle at the ground's height as that is known: that of another place comes a moment later, and
 * the camera stays where it is then. So it goes there again, unless a person has moved the map meanwhile.
 */
function hold(map: GlMap, go: () => void): void {
  if (map.getPitch() === 0) return
  const moves = ['mousedown', 'touchstart', 'wheel'] as const
  const again = () => {
    release()
    go()
  }
  const release = () => {
    map.off('idle', again)
    for (const e of moves) map.off(e, release)
    held.delete(map)
  }
  map.on('idle', again)
  for (const e of moves) map.on(e, release)
  held.set(map, release)
}

/**
 * Goes to a place as a finger would swipe the map there: the view as it was slides out, and that of the place in from the side it
 * lies on, blurred along the way by how fast they go. To one that is in view the map moves. `level`: it is seen in 2D there.
 */
export function swipeTo(map: GlMap, at: { lng: number; lat: number }, zoom: number, level = false): void {
  under.get(map)?.()
  held.get(map)?.()
  const canvas = map.getCanvas(), box = map.getCanvasContainer(), { clientWidth: w, clientHeight: h } = canvas
  const flat = level && (mapMode(map) !== '2d' || map.getPitch() > 0)
  if (flat) {
    haltGlide(map)
    note(map, '2d')
  }
  const to = { center: [at.lng, at.lat] as [number, number], zoom, ...(flat && { pitch: 0, bearing: 0 }) }, duration = parseFloat(token('motion.long')) * 1000, easing = token('motion.easeMove')
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    map.jumpTo(to)
    return hold(map, () => map.jumpTo(to))
  }
  // how far from the middle it is, the shorter way round the world, on the screen of the map as it is turned and seen from above: tilted, what is behind the eye has no place on it
  const middle = map.getCenter(), a = MercatorCoordinate.fromLngLat(middle), b = MercatorCoordinate.fromLngLat([middle.lng + ((at.lng - middle.lng + 540) % 360) - 180, at.lat])
  const size = 512 * 2 ** map.getZoom(), turned = (map.getBearing() * Math.PI) / 180, dx = (b.x - a.x) * size, dy = (b.y - a.y) * size
  const east = dx * Math.cos(turned) + dy * Math.sin(turned), south = dy * Math.cos(turned) - dx * Math.sin(turned)
  if (Math.abs(east) < w / 2 && Math.abs(south) < h / 2 && Math.abs(map.getZoom() - zoom) < 3) return void map.easeTo({ ...to, duration })
  const x = Math.abs(east) > Math.abs(south) ? Math.sign(east) * w : 0, y = x === 0 ? Math.sign(south) * h : 0

  // the view as it is, over the map: what is drawn, which is there only right after, and the markers
  const was = document.createElement('div'), picture = document.createElement('canvas')
  was.className = 'was'
  was.inert = true
  was.style.cssText = `width:${w}px;height:${h}px`
  picture.width = canvas.width
  picture.height = canvas.height
  map.redraw()
  picture.getContext('2d')!.drawImage(canvas, 0, 0)
  was.append(picture, ...[...box.querySelectorAll('.maplibregl-marker')].map((m) => m.cloneNode(true)))
  box.append(was)
  map.jumpTo(to)
  hold(map, () => map.easeTo({ ...to, duration }))

  // over all of both views: the element itself has no height
  const blurred = svg('feGaussianBlur', { stdDeviation: 0 }), filter = svg('filter', { id: FILTER, filterUnits: 'userSpaceOnUse', x: -w, y: -h, width: 3 * w, height: 3 * h, 'color-interpolation-filters': 'sRGB' }, blurred)
  let motion: Animation | undefined, frame = 0, then = 0, gone = 0
  const blur = (now: number) => {
    const part = motion?.effect?.getComputedTiming().progress ?? 1, by = then === 0 ? 0 : (BLUR * (part - gone) * Math.abs(x + y)) / Math.max(1, now - then)
    blurred.setAttribute('stdDeviation', x === 0 ? `0 ${by}` : `${by} 0`)
    then = now
    gone = part
    frame = requestAnimationFrame(blur)
  }
  const go = () => {
    clearTimeout(timer)
    map.off('render', ready)
    // it goes along with the map, beside it
    was.style.translate = `${-x}px ${-y}px`
    motion = box.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration, easing })
    motion.onfinish = end
    was.append(svg('svg', { width: 0, height: 0 }, filter))
    box.style.filter = `url(#${FILTER})`
    blur(performance.now())
  }
  const ready = () => { if (map.areTilesLoaded()) go() }
  const end = () => {
    clearTimeout(timer)
    map.off('render', ready)
    cancelAnimationFrame(frame)
    motion?.cancel()
    box.style.filter = ''
    was.remove()
    under.delete(map)
  }
  const timer = setTimeout(go, WAITS)
  map.on('render', ready)
  under.set(map, end)
}

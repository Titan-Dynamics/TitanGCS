import { AIRCRAFT, drawAircraft, GRID } from './aircraft.ts'
import { token } from '../../theme/tokens.ts'

/** The aircraft's pictures by category, in a color: drawn from their outlines (aircraft.ts), which by the maintainer take the place of TP GMapMarkerADSBPlane's sprites. */
/** a picture's side, in the 2D map's pixels */
export const SIZE = 72
/** half an aircraft's picture is no smaller than this in the air, in meters */
export const SHEET_REAL = 30
/** Half an aircraft's picture as the map draws it, in pixels: its picture's on the 2D map from afar, its own size up close. */
export const drawnHalf = (scale: number, pixelsPerMeter: number): number => Math.max(SHEET_REAL * scale * 2 * pixelsPerMeter, (SIZE * scale) / 2)
/** The picture's lowest height above the ground: it is not drawn into it. */
export const ABOVE_GROUND = 10
/** a picture's side in its own pixels: sharp where the map draws it large up close */
const DRAWN = 256
const colored = new Map<string, HTMLCanvasElement>()

/** An aircraft in a color, with the map's dark edge (aircraft.ts). */
export function spritePicture(name: string, color: string): HTMLCanvasElement {
  const edge = token('map.casing'), key = `${name} ${color} ${edge}`
  const done = colored.get(key)
  if (done) return done
  const el = Object.assign(document.createElement('canvas'), { width: DRAWN, height: DRAWN })
  drawAircraft(el.getContext('2d')!, name, color, edge, DRAWN)
  colored.set(key, el)
  return el
}

const shapes = new Map<string, Path2D>()
/** An aircraft's body as one path from its middle, in a picture's SIZE: sharp at any size and turn. */
export function spriteShape(name: string): Path2D {
  const done = shapes.get(name)
  if (done) return done
  const path = new Path2D(), to = new DOMMatrix().translate(-SIZE / 2, -SIZE / 2).scale(SIZE / GRID)
  for (const d of (AIRCRAFT[name] ?? AIRCRAFT['unknown']!).body) path.addPath(new Path2D(d), to)
  shapes.set(name, path)
  return path
}

export interface Solid { position: Float32Array; normal: Float32Array; uv: Float32Array; index: Uint16Array }
const solids = new Map<string, Solid>()
/** a solid's corners are this many of the picture's pixels apart; it is rounded over this many from its edge, to this height */
const STEP = 2, ROUND = 7, RISE = 6
/**
 * A picture as a low solid, for the map's own picture: its outline blown up like a cushion, rounded at its edges, flatter
 * below than on top, with the picture itself on it, which cuts its outline. From above it is the picture; from the side it has
 * a body. Two long and wide, its nose to the north. By the maintainer.
 */
export function spriteSolid(name: string): Solid {
  const done = solids.get(name)
  if (done) return done
  const pen = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE }).getContext('2d', { willReadFrequently: true })!
  // only where it is matters here, and not its colors
  const solidColor = token('map.traffic.plane')
  drawAircraft(pen, name, solidColor, solidColor, SIZE)
  const { data } = pen.getImageData(0, 0, SIZE, SIZE)
  // how far each pixel of it is from its edge, in pixels: over it there and back
  const far = new Float32Array(SIZE * SIZE)
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= SIZE || y >= SIZE ? 0 : far[y * SIZE + x]!)
  for (let i = 0; i < far.length; i++) far[i] = data[i * 4 + 3]! > 127 ? 1e3 : 0
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (far[y * SIZE + x]!) far[y * SIZE + x] = Math.min(far[y * SIZE + x]!, at(x - 1, y) + 1, at(x, y - 1) + 1, at(x - 1, y - 1) + 1.414, at(x + 1, y - 1) + 1.414)
  for (let y = SIZE - 1; y >= 0; y--) for (let x = SIZE - 1; x >= 0; x--) if (far[y * SIZE + x]!) far[y * SIZE + x] = Math.min(far[y * SIZE + x]!, at(x + 1, y) + 1, at(x, y + 1) + 1, at(x + 1, y + 1) + 1.414, at(x - 1, y + 1) + 1.414)
  const n = SIZE / STEP, across = n + 1, half = SIZE / 2
  const high = (i: number, j: number) => RISE * Math.sin((Math.PI / 2) * Math.min(1, at(Math.min(SIZE - 1, i * STEP), Math.min(SIZE - 1, j * STEP)) / ROUND))
  const position = new Float32Array(across * across * 6), normal = new Float32Array(across * across * 6), uv = new Float32Array(across * across * 4)
  for (let j = 0; j < across; j++) for (let i = 0; i < across; i++) {
    const k = j * across + i, h = high(i, j)
    // the slope there, east and north
    const east = (high(Math.min(n, i + 1), j) - high(Math.max(0, i - 1), j)) / (2 * STEP), north = -(high(i, Math.min(n, j + 1)) - high(i, Math.max(0, j - 1))) / (2 * STEP)
    const x = (i * STEP - half) / half, y = (half - j * STEP) / half
    for (const [side, by] of [[0, 1], [1, -0.6]] as const) {
      const o = (k + side * across * across) * 3, long = Math.hypot(east * by, north * by, 1)
      position.set([x, y, (h * by) / half], o)
      normal.set([(-east * Math.abs(by)) / long, (-north * Math.abs(by)) / long, Math.sign(by) / long], o)
      uv.set([(i * STEP) / SIZE, 1 - (j * STEP) / SIZE], (k + side * across * across) * 2)
    }
  }
  const index: number[] = []
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    // only where some of the picture is
    let some = false
    for (let y = j * STEP; y <= Math.min(SIZE - 1, (j + 1) * STEP) && !some; y++) for (let x = i * STEP; x <= Math.min(SIZE - 1, (i + 1) * STEP); x++) if (at(x, y) > 0) some = true
    if (!some) continue
    const a = j * across + i, b = a + 1, c = a + across, d = c + 1
    for (const o of [0, across * across]) index.push(a + o, c + o, b + o, b + o, c + o, d + o)
  }
  const solid = { position, normal, uv, index: Uint16Array.from(index) }
  solids.set(name, solid)
  return solid
}

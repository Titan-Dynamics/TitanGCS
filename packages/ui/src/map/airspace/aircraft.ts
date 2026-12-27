/**
 * The aircraft of ADSB as the map draws them: from above, the nose up, on a grid of 64 by 64. By the maintainer, in place of TP's
 * pictures (GMapMarkerADSBPlane's sprites): sharp at every size, and in any color. Each has its body, in the aircraft's color
 * with a dark edge, and what is drawn on it in the edge's color: the trucks' windows and signs, the balloon's seams.
 * Every part goes round the same way (clockwise on the screen), so that parts over each other fill as one.
 */
type P = readonly [number, number]
export interface Aircraft {
  /** the parts of its body, as paths */
  body: readonly string[]
  /** filled in the edge's color */
  fill?: readonly string[]
  /** drawn in the edge's color, this wide */
  line?: readonly (readonly [path: string, width: number])[]
}
/** The grid, and how far the edge reaches out of the body. */
export const GRID = 64, EDGE = 1.6

const n = (v: number) => String(Math.round(v * 100) / 100)
const poly = (points: readonly P[]): string => `M${points.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}Z`
/** A part the same on both sides: its right half from the nose down to the tail, both on the middle line. */
const sym = (half: readonly P[]): string => poly([...half, ...half.slice(1, -1).reverse().map(([x, y]): P => [GRID - x, y])])
/** The same part on the left as on the right. */
const both = (right: readonly P[]): string[] => [poly(right), poly(right.map(([x, y]): P => [GRID - x, y]).reverse())]
const ellipse = (cx: number, cy: number, rx: number, ry: number): string =>
  `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 1 ${n(cx - rx)} ${n(cy)}Z`
/** a box with round corners */
const box = (x: number, y: number, w: number, h: number, r: number): string =>
  `M${n(x + r)} ${n(y)}H${n(x + w - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w)} ${n(y + r)}V${n(y + h - r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + w - r)} ${n(y + h)}`
  + `H${n(x + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x)} ${n(y + h - r)}V${n(y + r)}A${n(r)} ${n(r)} 0 0 1 ${n(x + r)} ${n(y)}Z`
/** a straight piece this wide from one point to another */
const bar = ([x1, y1]: P, [x2, y2]: P, w: number): string => {
  const l = Math.hypot(x2 - x1, y2 - y1), ox = (-(y2 - y1) / l) * (w / 2), oy = ((x2 - x1) / l) * (w / 2)
  const a: P = [x1 - ox, y1 - oy], b: P = [x2 - ox, y2 - oy], c: P = [x2 + ox, y2 + oy], d: P = [x1 + ox, y1 + oy]
  // clockwise on the screen, whichever way it goes
  return (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0 ? poly([a, d, c, b]) : poly([a, b, c, d])
}

/** a truck from above, its cab at the front */
const truck = [box(21, 6, 22, 52, 3.5)]
const windscreen = box(24.5, 10, 15, 4.6, 1.6)

export const AIRCRAFT: Readonly<Record<string, Aircraft>> = {
  // a high wing, straight, and a propeller
  light: {
    body: [
      sym([[32, 7.5], [33.6, 8], [34.6, 10.5], [35, 14], [35, 19], [59.6, 19], [61, 20.2], [61, 25.4], [59.6, 26.6], [35, 26.6], [34.4, 34], [33.6, 44],
        [33.4, 47], [42, 47], [43.2, 48.2], [43.2, 51.4], [42, 52.6], [33.2, 52.6], [32.8, 56], [32, 56.6]]),
      bar([25.5, 6.4], [38.5, 6.4], 1.8),
    ],
  },
  // a low wing, narrower at its tips
  small: {
    body: [
      sym([[32, 6.5], [33.8, 7.2], [35.2, 10], [35.8, 16], [36, 21], [58, 23.2], [59.6, 24.4], [59.6, 27.6], [58, 28.8], [36, 30.6], [35.2, 38], [34, 46],
        [33.6, 49], [43, 49.6], [44.4, 50.8], [44.2, 53.6], [43, 54.6], [33.4, 54.8], [33, 57.6], [32, 58]]),
      bar([24.5, 5.6], [39.5, 5.6], 1.8),
    ],
  },
  // an airliner: swept wings, an engine under each
  large: {
    body: [
      sym([[32, 3], [33.4, 3.6], [34.4, 5.4], [34.8, 9], [34.8, 24], [59, 37.4], [59.8, 38.6], [59.2, 40.4], [34.8, 34.4], [34.6, 49], [44.8, 55.4],
        [45.4, 57], [44.6, 58.2], [34, 56.8], [33.4, 60], [32, 61.6]]),
      ...both([[40, 24.4], [43, 24.4], [43.6, 25.4], [43.6, 31.4], [39.6, 31.4], [39.4, 25.4]]),
    ],
  },
  // a wide body: four engines
  heavy: {
    body: [
      sym([[32, 2], [34, 2.8], [35.2, 5], [35.6, 9], [35.6, 22.6], [62, 39.8], [62.6, 41.2], [61.6, 42.8], [35.6, 34], [35.4, 48], [46.6, 55],
        [47.2, 56.8], [46.2, 58], [34.6, 56.4], [33.8, 60], [32, 61.8]]),
      ...both([[41, 24.4], [44, 24.4], [44.6, 25.4], [44.6, 31.8], [40.4, 31.8], [40.4, 25.4]]),
      ...both([[50, 30.2], [53, 30.2], [53.6, 31.2], [53.6, 37.6], [49.4, 37.6], [49.4, 31.2]]),
    ],
  },
  // a fighter: a delta wing, two fins at the back
  highly_manuv: {
    body: [
      sym([[32, 1.5], [33, 5], [34.2, 11], [35, 18], [36, 24], [55, 41.6], [55.6, 44.6], [54.6, 46], [38, 45.6], [37.4, 49], [45, 55.4], [45.4, 58],
        [44.6, 58.8], [36, 57.6], [35.2, 60.6], [33.4, 61], [32, 61]]),
    ],
    line: [['M32 9.5L32 16', 1.4]],
  },
  // a helicopter: its body, its tail and two blades across
  rotocraft: {
    body: [
      ellipse(32, 27, 6.6, 10.6), box(30.8, 34, 2.4, 22, 1.2), box(25.6, 52.6, 12.8, 2.8, 1.4),
      bar([11, 6], [53, 48], 3), bar([53, 6], [11, 48], 3),
    ],
    fill: [ellipse(32, 27, 2.2, 2.2)],
  },
  // a drone: long thin wings, a V at its tail, its propeller behind
  uav: {
    body: [
      sym([[32, 8], [33.6, 9], [34.4, 12], [34.6, 20], [34.4, 40], [33.6, 50], [32, 52]]),
      sym([[32, 21.6], [61, 23], [61.8, 24], [61, 25.2], [32, 26.8]]),
      bar([33.4, 45.6], [43, 53.6], 2.2), bar([30.6, 45.6], [21, 53.6], 2.2), bar([27.4, 53.4], [36.6, 53.4], 1.5),
    ],
  },
  // a balloon from the side: its envelope, its basket and the ropes between
  balloon: {
    body: [
      sym([[32, 5], [38, 5.6], [43, 7.6], [46.6, 11], [48.6, 15.6], [49.2, 20.6], [48.2, 26], [45.6, 31.6], [41.6, 37], [38, 41], [36.6, 44], [32, 44.6]]),
      box(28.4, 49.4, 7.2, 6.2, 1.2), bar([29, 44], [29.6, 49.8], 1.2), bar([35, 44], [34.4, 49.8], 1.2),
    ],
    line: [['M32 5.6L32 44', 1.2], ['M25.6 6.8Q20 24 28.8 44', 1.2], ['M38.4 6.8Q44 24 35.2 44', 1.2]],
  },
  // a parachute's canopy, in cells
  parachute: {
    body: [box(3, 24, 58, 16, 8)],
    line: [11, 18.5, 25.5, 32, 38.5, 45.5, 53].map((x): readonly [string, number] => [`M${x} 25.4L${x} 38.6`, 1.1]),
  },
  // a fire engine: its cab's window, and a flame
  emergency_surface: {
    body: truck,
    fill: [windscreen, 'M32 26.5C36.4 30.6 39.2 34 38.4 39C37.8 43 35.2 45.4 32 45.4C28.8 45.4 26.2 43 25.8 39.4C25.4 35.8 27.6 33.4 29.4 31C29.8 33.6 30.8 35.2 32 35.8C32.8 33 32.8 30 32 26.5Z'],
  },
  // a service truck: its cab's window, and a spanner
  service_surface: {
    body: truck,
    fill: [windscreen],
    line: [['M27.2 44.8L35 37', 3.4], ['M41.39 34.51A3.6 3.6 0 1 1 37.49 30.61', 2.8]],
  },
  // what is not known: a plain aeroplane
  unknown: {
    body: [
      sym([[32, 6], [34.2, 7.6], [35.6, 12], [36, 21], [58.4, 32.4], [59.6, 34.4], [59, 37.6], [36, 34], [35.6, 45.6], [43.2, 51.6], [43.8, 54.8],
        [42.6, 56.4], [34.2, 54.4], [32, 56]]),
    ],
  },
}

/** Draws an aircraft over the canvas's square of `side` pixels from its corner: its edge first, then its body over it. */
export function drawAircraft(c: CanvasRenderingContext2D, name: string, color: string, edge: string, side: number): void {
  const a = AIRCRAFT[name] ?? AIRCRAFT['unknown']!
  c.save()
  c.scale(side / GRID, side / GRID)
  Object.assign(c, { lineJoin: 'round', lineCap: 'round', strokeStyle: edge, fillStyle: edge, lineWidth: EDGE * 2 })
  const body = a.body.map((d) => new Path2D(d))
  // the edge of each part, under the bodies of all: where parts meet there is none
  for (const p of body) c.stroke(p)
  c.fillStyle = color
  for (const p of body) c.fill(p)
  c.fillStyle = edge
  for (const d of a.fill ?? []) c.fill(new Path2D(d))
  for (const [d, w] of a.line ?? []) {
    c.lineWidth = w
    c.stroke(new Path2D(d))
  }
  c.restore()
}

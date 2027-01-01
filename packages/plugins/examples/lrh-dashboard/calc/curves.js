/** The curves a mission flies into its spline and arc waypoints, for how long those legs are. */
import { CMD, endsOnGround, hasLocation, isJump, isLand, isLoiter, isNode, isTakeoff, isTerminal, knownHome } from './commands.js'
import { bearingOf, DEG, distanceOf, EARTH_RADIUS, newpos } from './numbers.js'

// ---- the ways through the mission: on to the next point, and back or ahead by its jumps

// a parameter that isn't a number is far below 0
const int = (x) => (Number.isNaN(x) ? -2147483648 : Math.trunc(x))
/** A delay, or a waypoint or loiter at 0, 0, which is here: the vehicle stops for it at the point before. */
const isStopInPlace = (item) => item.command > 0 && item.command < CMD.LAST && item.command !== CMD.ROI && !isNode(item)

/** The mission's points by their index, each with the ways into and out of it, those of the mission's own order before the jumps. `repeat`: a jump's count, undefined for going on. */
function pointsOf(items) {
  const tags = new Map(), at = new Map()
  items.forEach((item, i) => { if (item.command === CMD.JUMP_TAG && !tags.has(int(item.p1))) tags.set(int(item.p1), i) })
  const targetOf = (item) => {
    const target = item.command === CMD.DO_JUMP ? int(item.p1) - 1 : tags.get(int(item.p1))
    return target !== undefined && target >= 0 && target < items.length ? target : undefined
  }
  items.forEach((item, index) => {
    if (!isNode(item)) return
    let stopsHere = false
    for (let i = index + 1; i < items.length && !isNode(items[i]) && !isJump(items[i].command); i++) stopsHere ||= isStopInPlace(items[i])
    at.set(index, { index, item, incoming: [], outgoing: [], stopsHere })
  })
  // on to the next one, following each jump on the way, through further ones it leads to, and past it unless it repeats
  // forever. A jump to nowhere is passed over.
  const waysFrom = (start) => {
    const found = [], followed = new Set()
    const follow = (index, repeat) => {
      for (let i = index; i < items.length; i++) {
        const node = at.get(i)
        if (node) return void found.push({ node, repeat })
        const count = isJump(items[i].command) ? int(items[i].p2) : 0
        if (count === 0) continue
        const target = targetOf(items[i])
        if (target !== undefined && !followed.has(i)) {
          followed.add(i)
          follow(target, repeat ?? count)
        }
        if (count < 0) return
      }
    }
    follow(start, undefined)
    return found
  }
  const nodes = [...at.values()]
  const ways = nodes.map(({ index, item: { command } }) => {
    // one that never ends has nothing after it, but the vehicle can take off again once it is down
    if (isTerminal(command) && !endsOnGround(command)) return []
    const after = waysFrom(index + 1)
    return endsOnGround(command) ? after.filter((w) => isTakeoff(w.node.item.command)) : after
  })
  for (const jumps of [false, true])
    nodes.forEach((from, i) => {
      for (const { node: to, repeat } of ways[i]) {
        if ((repeat !== undefined) !== jumps || from.outgoing.some((e) => e.to === to)) continue
        const edge = { from, to, repeat }
        from.outgoing.push(edge)
        to.incoming.push(edge)
      }
    })
  return nodes
}
const onward = (node) => node.incoming.find((e) => e.repeat === undefined)
const placeOf = ({ lat, lng, alt }) => ({ lat, lng, alt })
/** Where the vehicle is at a point: its own position; home for a return to launch; and for a takeoff, or a landing without a position, where it comes to it from. */
function locationOf(node, home) {
  const visited = new Set()
  for (let at = node; at && !visited.has(at);) {
    visited.add(at)
    const { command } = at.item
    if (hasLocation(at.item)) return placeOf(at.item)
    if (command === CMD.RETURN_TO_LAUNCH) break
    if (!isTakeoff(command) && !isLand(command)) return undefined
    at = (onward(at) ?? (isLand(command) ? at.incoming[0] : undefined))?.from
  }
  return home && placeOf(home)
}
/** Where a takeoff takes off from, at the height it climbs to. */
function takeoffFrom(node, home) {
  const from = [locationOf(node, home), ...node.incoming.filter((e) => e.repeat !== undefined).map((e) => locationOf(e.from, home))].find(Boolean)
  return from && { ...from, alt: node.item.alt }
}

// ---- loiters: the next leg leaves from their circle

/** A plane's radius where neither the item nor the vehicle has one of 2 m or more. */
const LOITER_RADIUS = 60
function circleOf(node) {
  const { item } = node, { command } = item
  if (!isLoiter(command) || !hasLocation(item)) return undefined
  // kept in whole meters, so anything under 2 is 1 at the most
  const asked = command === CMD.LOITER_TO_ALT ? item.p2 : command === CMD.LOITER_TIME ? (item.p3 < 0 ? -1 : 0) : item.p3
  const radius = Math.abs(asked) >= 2 ? asked : asked < 0 ? -LOITER_RADIUS : LOITER_RADIUS
  const own = { center: placeOf(item), radius: Math.abs(radius), clockwise: radius >= 0 }
  // on round the same circle as the loiter before it
  const edge = onward(node), before = edge && circleOf(edge.from)
  return before && before.radius === own.radius && before.clockwise === own.clockwise && distanceOf(before.center, own.center) < 0.01 * before.radius ? before : own
}
function exitFrom(node, c, to) {
  const meters = distanceOf(c.center, to)
  // to the center itself there is no bearing, and it has to leave somewhere
  const towards = meters > 1e-6 ? bearingOf(c.center, to) : 0
  let change = 0
  // inside the circle there is no tangent
  if (meters < c.radius) change = (2 * Math.asin((c.radius - meters) / c.radius / 2)) / DEG
  // the center, the next point and the exit make a right triangle, with the right angle at the exit
  else if (!isTerminal(node.item.command) && node.item.p4 > 0) change = Math.acos(c.radius / meters) / DEG
  return newpos(c.center, towards + (c.clockwise ? -change : change), c.radius)
}

// ---- arcs

const SAMPLES_PER_TURN = 40
/** An arc waypoint turns so many whole degrees (p1) on its way there: the points on the way, undefined where it is a straight line. */
function arc(item, from, to) {
  const degrees = Math.trunc(item.p1), half = (degrees * Math.PI) / 360
  // on flat ground around the start, half the chord each way from its middle
  const perDegree = EARTH_RADIUS * DEG, perLng = perDegree * Math.max(1e-6, Math.cos(from.lat * DEG))
  const east = ((to.lng - from.lng) * perLng) / 2, north = ((to.lat - from.lat) * perDegree) / 2
  // straight within a degree of whole turns, where the radius has no bounds
  if (!(Math.abs(Math.sin(half)) >= Math.sin(0.5 * DEG) - 1e-12) || east * east + north * north < 1e-4) return undefined
  const offset = 1 / Math.tan(half), centerEast = east + north * offset, centerNorth = north - east * offset
  // it goes round more than once, 540 being a circle and a half; no more than two turns are counted
  let sweep = Math.abs(degrees)
  if (sweep > 720) sweep -= Math.ceil((sweep - 720) / 360) * 360
  const samples = Math.max(2, Math.trunc((SAMPLES_PER_TURN * sweep) / 360) + 2)
  return sample(samples, (t) => {
    const a = Math.sign(degrees) * sweep * DEG * t
    const e = centerEast - centerEast * Math.cos(a) - centerNorth * Math.sin(a), n = centerNorth + centerEast * Math.sin(a) - centerNorth * Math.cos(a)
    return { lat: from.lat + n / perDegree, lng: from.lng + e / perLng }
  })
}
const sample = (n, point) => Array.from({ length: n + 1 }, (_, i) => point(i / n))

// ---- splines

/** Meters in a degree of latitude, as ArduPilot works its splines out */
const SPLINE_METERS_PER_DEGREE = 111_319.5
const combine = (...terms) => [0, 1, 2].map((i) => terms.reduce((sum, [k, v]) => sum + k * v[i], 0))
/** Whether a copter comes to a stop there, which a spline starts or ends with. */
function stops({ item: { command, p1 }, stopsHere }) {
  if (stopsHere) return true
  if (command === CMD.WAYPOINT || command === CMD.SPLINE_WAYPOINT || command === CMD.LOITER_TIME) return p1 > 0
  return command === CMD.LOITER_TURNS || command === CMD.PAYLOAD_PLACE || isTakeoff(command) || isLand(command)
}
/** How a spline starts or ends: with a stop, in line with a straight leg next to it, or on a curve through both. `by`: what the leg on that side leads to. */
const splineEnd = (node, by, neighbor) => (!neighbor || stops(node) ? { type: 'stop' } : { type: by.item.command === CMD.SPLINE_WAYPOINT ? 'spline' : 'straight', neighbor })
/** ArduPilot's curve from one waypoint to the next. */
function spline({ from: start, to: end }, from, home) {
  const before = start.incoming[0], after = end.outgoing[0]
  const came = before && locationOf(before.from, home)
  const a0 = before ? splineEnd(start, start, came && { ...came, alt: before.from.item.alt }) : { type: 'stop' }
  const b0 = after ? splineEnd(end, after.to, hasLocation(after.to.item) ? placeOf(after.to.item) : undefined) : { type: 'stop' }
  const local = (p) => [(p.lat - from.lat) * SPLINE_METERS_PER_DEGREE, (p.lng - from.lng) * SPLINE_METERS_PER_DEGREE * Math.cos(from.lat * DEG), p.alt - from.alt]
  const span = local(placeOf(end.item))
  let a = a0.type === 'stop' ? combine([0.1, span]) : a0.type === 'straight' ? combine([-1, local(a0.neighbor)]) : combine([1, span], [-1, local(a0.neighbor)])
  let b = b0.type === 'stop' ? combine([0.1, span]) : b0.type === 'straight' ? combine([1, local(b0.neighbor)], [-1, span]) : local(b0.neighbor)
  // by their lengths together, as those of a hairpin nearly cancel as vectors
  const tangents = Math.hypot(...a) + Math.hypot(...b)
  if (tangents > 1e-6) {
    const scale = Math.min(1, (4 * Math.hypot(...span)) / tangents)
    a = combine([scale, a])
    b = combine([scale, b])
  }
  const c2 = combine([-2, a], [3, span], [-1, b]), c3 = combine([1, a], [-2, span], [1, b])
  return sample(40, (t) => {
    const [north, east] = combine([t, a], [t * t, c2], [t * t * t, c3])
    return { lat: from.lat + north / SPLINE_METERS_PER_DEGREE, lng: from.lng + east / (SPLINE_METERS_PER_DEGREE * Math.cos(from.lat * DEG)) }
  })
}

/** The points between the start and the end of each leg that is a curve, by the index of the item it leads to. */
export function curvesInto(given, items) {
  const curves = new Map(), home = knownHome(given)
  if (!items.some(({ command }) => command === CMD.SPLINE_WAYPOINT || command === CMD.ARC_WAYPOINT)) return curves
  for (const node of pointsOf(items)) {
    const { command } = node.item, edge = onward(node)
    if ((command !== CMD.SPLINE_WAYPOINT && command !== CMD.ARC_WAYPOINT) || !edge) continue
    const start = edge.from, circle = circleOf(start)
    let from = isTakeoff(start.item.command) ? takeoffFrom(start, home) : hasLocation(start.item) ? placeOf(start.item) : undefined
    if (!from) continue
    if (circle) from = exitFrom(start, circle, node.item)
    const path = command === CMD.ARC_WAYPOINT ? arc(node.item, from, node.item) : spline(edge, from, home)
    if (path) curves.set(node.index, path.slice(1, -1))
  }
  return curves
}

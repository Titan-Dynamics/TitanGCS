/**
 * A mission as the route a plane flies from home: each point of it with its meters along the route and its altitude above sea
 * level. Without the ground under it, which the bingo sums don't need: where an altitude counts from the ground, it counts from home.
 */
import { CMD, isTakeoff, knownHome } from './commands.js'
import { curvesInto } from './curves.js'
import { distanceOf } from './numbers.js'

const onRoute = new Set([
  CMD.WAYPOINT, CMD.SPLINE_WAYPOINT, CMD.ARC_WAYPOINT, CMD.PAYLOAD_PLACE, CMD.LOITER_UNLIM, CMD.LOITER_TURNS, CMD.LOITER_TIME, CMD.LOITER_TO_ALT,
  CMD.TAKEOFF, CMD.VTOL_TAKEOFF, CMD.LAND, CMD.VTOL_LAND, CMD.RETURN_TO_LAUNCH,
])
/** MAV_FRAME_GLOBAL and GLOBAL_INT: an altitude above sea level. Any other counts from home. */
const ABSOLUTE = [0, 5]

/**
 * `{ waypoints }`, home ("H") first where it is known: each with its label ("RTL", else the item's number), item (its index, -1 for home
 * and RTL), lat, lng, distance and altitude. Undefined when nothing is flown.
 */
export function missionRoute({ home: given, items }) {
  const home = knownHome(given), route = []
  // what relative altitudes count from: home's, or 0 without one
  const reference = home ? home.alt : 0
  if (home) route.push({ lat: home.lat, lng: home.lng, altitude: reference, label: 'H', item: -1 })
  items.forEach((item, i) => {
    const { command } = item
    if (!onRoute.has(command)) return
    const last = route.at(-1), label = String(i + 1)
    if (command === CMD.RETURN_TO_LAUNCH) {
      // back to home at the altitude it is flying at
      if (home && last) route.push({ lat: home.lat, lng: home.lng, altitude: last.altitude, label: 'RTL', item: -1 })
      return
    }
    // takeoffs climb where the vehicle is, and items at 0, 0 mean here
    const located = !isTakeoff(command) && (item.lat !== 0 || item.lng !== 0), at = located ? item : last
    if (!at) return
    const { lat, lng } = at
    if (command === CMD.LAND || command === CMD.VTOL_LAND) {
      // a vertical landing flies there first, then comes straight down
      if (command === CMD.VTOL_LAND && last && located) route.push({ lat, lng, altitude: last.altitude, item: i })
      route.push({ lat, lng, altitude: reference, label, item: i })
      return
    }
    route.push({ lat, lng, altitude: ABSOLUTE.includes(item.frame) ? item.alt : reference + item.alt, label, item: i })
  })
  if (route.length < 2) return undefined

  // the legs into spline and arc waypoints are as long as their curves
  const curves = curvesInto(home, items)
  let distance = 0
  route.forEach((p, i) => {
    const line = i ? [route[i - 1], ...((p.label !== undefined && curves.get(p.item)) || []), p] : []
    p.distance = distance += line.reduce((sum, q, k) => (k ? sum + distanceOf(line[k - 1], q) : 0), 0)
  })
  return distance > 0 ? { waypoints: route.filter((p) => p.label !== undefined) } : undefined
}

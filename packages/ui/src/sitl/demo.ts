/**
 * The mission of the demo flight: a circuit over the valley floor at Mt.Si View Park, the mountain beside it. The ground
 * under all of it is within 50 m of the park's; the mountain's foot is a kilometer east of its eastern leg.
 */
import { MAV_CMD, MAV_FRAME } from '@tgcs/core/mavlink/generated/enums.ts'
import { fromNorthEast } from '@tgcs/core/mission/geodesy.ts'
import type { MissionItem } from '@tgcs/core/mission/item.ts'
import { valleyPlace } from './locations.ts'

const { Lat: lat, Lng: lng, Heading: heading } = valleyPlace
export const demoHome = { lat, lng, heading }
/** `ahead` along the runway and `right` of it, in meters. */
function at(ahead: number, right: number): { lat: number; lng: number } {
  const h = (heading * Math.PI) / 180, north = ahead * Math.cos(h) - right * Math.sin(h), east = ahead * Math.sin(h) + right * Math.cos(h)
  return fromNorthEast({ lat, lng }, north, east)
}
const item = (command: number, alt: number, o: Partial<MissionItem> = {}): MissionItem => ({ command, frame: MAV_FRAME.GLOBAL_RELATIVE_ALT, p1: 0, p2: 0, p3: 0, p4: 0, lat: 0, lng: 0, alt, ...o })
/** Takeoff, and a circuit to the left of the runway that comes back over it, again and again. */
export const demoMission: readonly MissionItem[] = [
  item(MAV_CMD.TAKEOFF, 50, { p1: 15 }),
  item(MAV_CMD.WAYPOINT, 90, at(800, 0)), item(MAV_CMD.WAYPOINT, 120, at(1300, -500)), item(MAV_CMD.WAYPOINT, 130, at(1100, -1400)),
  item(MAV_CMD.WAYPOINT, 130, at(-300, -1400)), item(MAV_CMD.WAYPOINT, 110, at(-600, -400)), item(MAV_CMD.WAYPOINT, 90, at(-400, 0)),
  // to the first waypoint, which with home before it is the second item, for ever
  item(MAV_CMD.DO_JUMP, 0, { p1: 2, p2: -1 }),
]
/** As the vehicle keeps it: home first. */
export const withHome = (alt: number): MissionItem[] => [item(MAV_CMD.WAYPOINT, alt, { frame: MAV_FRAME.GLOBAL, lat, lng }), ...demoMission]

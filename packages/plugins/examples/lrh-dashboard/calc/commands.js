/** The mission commands the sums tell apart, by MAVLink's numbers (MAV_CMD), and what they have the vehicle do. */
export const CMD = {
  WAYPOINT: 16, LOITER_UNLIM: 17, LOITER_TURNS: 18, LOITER_TIME: 19, RETURN_TO_LAUNCH: 20, LAND: 21, TAKEOFF: 22, LAND_LOCAL: 23, TAKEOFF_LOCAL: 24,
  CONTINUE_AND_CHANGE_ALT: 30, LOITER_TO_ALT: 31, DO_FOLLOW: 32, DO_FOLLOW_REPOSITION: 33, ARC_WAYPOINT: 36, ROI: 80, SPLINE_WAYPOINT: 82, ALTITUDE_WAIT: 83,
  VTOL_TAKEOFF: 84, VTOL_LAND: 85, GUIDED_ENABLE: 92, DELAY: 93, PAYLOAD_PLACE: 94, LAST: 95, DO_JUMP: 177, DO_CHANGE_SPEED: 178, DO_FLIGHTTERMINATION: 185,
  DO_RALLY_LAND: 190, JUMP_TAG: 600, DO_JUMP_TAG: 601, FENCE_POLYGON_VERTEX_INCLUSION: 5001, FENCE_POLYGON_VERTEX_EXCLUSION: 5002,
}
const oneOf = (...ids) => {
  const set = new Set(ids)
  return (command) => set.has(command)
}
export const isLoiter = oneOf(CMD.LOITER_UNLIM, CMD.LOITER_TIME, CMD.LOITER_TURNS, CMD.LOITER_TO_ALT)
export const isTakeoff = oneOf(CMD.TAKEOFF, CMD.TAKEOFF_LOCAL, CMD.VTOL_TAKEOFF)
export const isLand = oneOf(CMD.LAND, CMD.VTOL_LAND, CMD.LAND_LOCAL)
export const isJump = oneOf(CMD.DO_JUMP, CMD.DO_JUMP_TAG)
/** It ends the flight's path: nothing after it in the mission is flown. */
export const isTerminal = oneOf(CMD.DO_RALLY_LAND, CMD.RETURN_TO_LAUNCH, CMD.DO_FLIGHTTERMINATION, CMD.LOITER_UNLIM)
/** The vehicle is on the ground after it, which only a takeoff can follow. */
export const endsOnGround = (command) => isLand(command) || command === CMD.RETURN_TO_LAUNCH
const isFenceCorner = oneOf(CMD.FENCE_POLYGON_VERTEX_INCLUSION, CMD.FENCE_POLYGON_VERTEX_EXCLUSION)
/** Of those under LAST and those that end the path: the ones whose position says nothing. A command not known here is taken to have one. */
const withoutPlace = oneOf(CMD.RETURN_TO_LAUNCH, CMD.CONTINUE_AND_CHANGE_ALT, CMD.DO_FOLLOW, CMD.DO_FOLLOW_REPOSITION, CMD.ALTITUDE_WAIT, CMD.GUIDED_ENABLE, CMD.DELAY, CMD.DO_FLIGHTTERMINATION, CMD.DO_RALLY_LAND)

/** At 0, 0 an item has no position. */
export const isLocated = (p) => !(p.lat === 0 && p.lng === 0) && !Number.isNaN(p.lat) && !Number.isNaN(p.lng)
/** Whether it has a position that counts. Not a takeoff's: ArduPilot takes off from where the vehicle is. */
export const hasLocation = (item) => isLocated(item) && !isTakeoff(item.command) && !withoutPlace(item.command)
/** Home, or undefined until it is known: one at 0, 0 isn't. */
export const knownHome = (home) => (home && isLocated(home) ? home : undefined)
/** Whether it is a point of a route: what is flown to, and a fence polygon's corners; takeoffs, landings and what ends the flight too, though they may have no position. */
export function isNode(item) {
  const { command } = item
  // an old one that isn't flown to, for all that it is among the ones that are
  if (command === CMD.ROI) return false
  if (isFenceCorner(command) || isTerminal(command) || isTakeoff(command) || isLand(command)) return true
  return command < CMD.LAST && hasLocation(item)
}

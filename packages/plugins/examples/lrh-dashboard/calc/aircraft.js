/**
 * The bingo levels of the aircraft as it is: which mission, cruise speed, RTL altitude, wind and battery go into
 * bingoPlan, and what to say about them.
 */
import { cellsFrom, chemistryNames, meanCellVoltage } from './battery.js'
import { bingoPlan } from './bingo.js'
import { formatFixed } from './numbers.js'
import { STEPS_NEEDED } from './resistance.js'

const isSet = (p) => p !== undefined && (p.lat !== 0 || p.lng !== 0)
/**
 * The mission downloaded from the vehicle, home apart; undefined when there is none. ArduPilot's list starts with home,
 * any other's with the first item.
 */
export function vehicleMission(items, ardupilot, reportedHome) {
  if (items.length < 2) return undefined
  const first = items[0]
  return {
    home: ardupilot && isSet(first) ? { lat: first.lat, lng: first.lng, alt: first.alt } : isSet(reportedHome) ? reportedHome : undefined,
    items: ardupilot ? items.slice(1) : items,
  }
}

/**
 * `o.source`: "Vehicle mission" or "PLAN screen". `o.mission`: its home and items, and `o.profile` its route (route.js).
 * `o.ardupilot`: whether it is an ArduPilot's own, so wpno counts home. `o.battery`: chemistry, cells (0: worked out from the
 * voltage), parallel, cellMilliohm, liveResistance (use what the throttle steps give once there is one). `o.param`: a parameter by
 * its name. `o.live`: the aircraft, undefined while not connected or without a position: lat, lng, altasl (meters above sea level),
 * volts, watts, usedWh, usedMah, wpno, windSpeed, windFrom. `o.resistance`: what the throttle steps say, ohm and steps.
 */
export function aircraftBingo(o) {
  const { pps, live, battery: set } = o
  const param = (name) => o.param(name) ?? NaN
  const above = (values) => values.find((v) => v > 0)
  const cruise = above([param('AIRSPEED_CRUISE'), param('TRIM_ARSPD_CM') / 100]) ?? pps.cruiseSpeed
  const rtl = above([param('RTL_ALTITUDE'), param('ALT_HOLD_RTL') / 100]) ?? NaN
  const radius = Math.abs(param('WP_LOITER_RAD'))
  const windSpeed = live?.windSpeed ?? 0
  const windFrom = live?.windFrom ?? 0
  const usedWh = live ? (live.usedWh > 0 ? live.usedWh : (live.usedMah / 1000) * live.volts) : 0

  // the pack: its cells as set, else from the live voltage against the charge PPS says is left, else 6S
  const cellOhm = set.cellMilliohm / 1000
  const detected = live ? cellsFrom(live.volts, ((pps.usableWh - usedWh) / pps.usableWh) * 100, live.watts, set.chemistry, (6 * cellOhm) / set.parallel) : 0
  const cells = set.cells || detected || 6
  const cellsText = set.cells ? '' : detected ? ' (from the live voltage)' : ' (assumed; set the cells or connect)'
  // its resistance: the cells' in series over the strings in parallel, or the live estimate once it has one
  const fromCells = (cells * cellOhm) / set.parallel
  const useLive = set.liveResistance && !Number.isNaN(o.resistance.ohm)
  const battery = { chemistry: set.chemistry, cells, resistanceOhm: useLive ? o.resistance.ohm : fromCells }
  const waiting = set.liveResistance ? `; live: ${o.resistance.steps} of ${STEPS_NEEDED} throttle steps` : ''
  const resistanceText = useLive ? `${formatFixed(o.resistance.ohm * 1000, 0)} mΩ pack (live, ${o.resistance.steps} throttle steps)`
    : `${formatFixed(fromCells * 1000, 0)} mΩ pack (${formatFixed(set.cellMilliohm, 1, 1)} mΩ/cell)${waiting}`

  const home = o.profile?.waypoints[0]
  const result = bingoPlan({
    pps, cruise, windSpeed, windFrom, battery, profile: o.profile, mission: o.mission.items, margin: o.margin,
    rtlAlt: (home?.altitude ?? NaN) + rtl, loiterRadius: radius > 1 ? radius : 60,
    live: live && {
      lat: live.lat, lng: live.lng, alt: live.altasl, usedWh, volts: live.volts > 1 ? live.volts : NaN,
      nextItem: o.source === 'Vehicle mission' && live.wpno >= 1 ? live.wpno - (o.ardupilot ? 1 : 0) : -1,
    },
  })
  // the autopilot's battery against the energy PPS flies on, at the chemistry's mean voltage
  const capacity = param('BATT_CAPACITY')
  if (live && capacity > 0 && live.volts > 1) {
    const wh = (capacity / 1000) * cells * meanCellVoltage(set.chemistry)
    if (Math.abs(wh - pps.usableWh) > pps.usableWh * 0.1) result.notes.unshift(`BATT_CAPACITY (about ${formatFixed(wh, 0)} Wh) differs from PPS's ${formatFixed(pps.usableWh, 0)} Wh.`)
  }
  const wind = windSpeed > 0.5 ? `wind ${formatFixed(windSpeed, 1)} m/s from ${formatFixed(windFrom, 0).padStart(3, '0')}°` : 'no wind'
  const details = [o.source, `${cells}S${set.parallel}P ${chemistryNames[set.chemistry]}${cellsText}, ${resistanceText}`, `cruise ${formatFixed(cruise, 1)} m/s`, wind, result.notes.join(' ')]
  return { result, details: details.filter(Boolean).join(' · ') }
}

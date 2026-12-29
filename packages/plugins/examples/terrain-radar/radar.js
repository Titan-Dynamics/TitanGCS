// The sums of Terrain Radar, apart from the plugin so that they can be read and tested alone: the fan of ground ahead of the
// aircraft as cells, and how each is told by how far the ground is below it.

const EARTH = 6371000, rad = (d) => (d * Math.PI) / 180, deg = (r) => (r * 180) / Math.PI

/** The fan: this many cells across, this many from the aircraft out to the range, over this many degrees around the track. */
export const BEARINGS = 11, BANDS = 10, SPREAD = 110

/** The place `meters` from `at` along a bearing in degrees. */
export function offset(at, bearing, meters) {
  const d = meters / EARTH, b = rad(bearing), lat1 = rad(at.lat)
  const lat = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(b))
  return { lat: deg(lat), lng: at.lng + deg(Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat))) }
}

/**
 * Where the aircraft is and where it goes, from GLOBAL_POSITION_INT: degrees, meters above sea level, m/s over the ground, and the
 * track in degrees. Too slow to have a track (a hover), it is the heading; 65535 there says the vehicle does not know it.
 */
export function motion(m) {
  const north = m.vx / 100, east = m.vy / 100, speed = Math.hypot(north, east)
  const track = speed > 2 ? (deg(Math.atan2(east, north)) + 360) % 360 : m.hdg === 65535 ? 0 : m.hdg / 100
  return { lat: m.lat / 1e7, lng: m.lon / 1e7, alt: m.alt / 1000, speed, track }
}

/**
 * The fan's cells, the nearest band first and each band from left to right: the cell's middle, where the ground is asked for, and
 * its corners, which is what the map draws.
 */
export function fan(at, track, range) {
  const cells = [], wide = SPREAD / BEARINGS, deep = range / BANDS
  for (let band = 0; band < BANDS; band++) {
    for (let i = 0; i < BEARINGS; i++) {
      const left = track - SPREAD / 2 + i * wide, right = left + wide, near = band * deep, far = near + deep
      cells.push({
        at: offset(at, (left + right) / 2, (near + far) / 2),
        polygon: [offset(at, left, near), offset(at, left, far), offset(at, right, far), offset(at, right, near)],
      })
    }
  }
  return cells
}

/**
 * A cell by the meters between the aircraft and the ground there: 'warning' within the warning margin (or above the aircraft),
 * 'caution' within the caution margin, 'clear' up to three times that, 'none' beyond it (not drawn). 'unknown' where the app has
 * no elevation data: never taken for clear.
 */
export function levelOf(clearance, margins) {
  if (clearance === null) return 'unknown'
  if (clearance < margins.warning) return 'warning'
  if (clearance < margins.caution) return 'caution'
  return clearance < margins.caution * 3 ? 'clear' : 'none'
}

/** Meters along the track to the first ground within the warning margin; undefined when the track is free of it. */
export function ahead(levels, range) {
  const middle = (BEARINGS - 1) / 2
  for (let band = 0; band < BANDS; band++) if (levels[band * BEARINGS + middle] === 'warning') return (band * range) / BANDS
  return undefined
}

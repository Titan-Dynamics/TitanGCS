/** Positions on the ground as TP works them out: PointLatLngAlt.cs, utmpos.cs, LineOffset.cs, ProjNet's and GeoUtility's UTM, MGRS. */
import { DEG, wrap360 } from '../util/math.ts'
import { FormatError, formatFixed, roundEven } from './dotnet.ts'

export { DEG }
export interface LatLng {
  lat: number
  lng: number
}
/** Degrees and meters. */
export interface LatLngAlt {
  lat: number
  lng: number
  alt: number
  tag?: string
}

// ---- the earth's numbers, m ----

/** WGS 84's semi-major axis: the equator's radius. */
export const WGS84_A = 6_378_137
/** WGS 84's inverse flattening, 1 / f. */
export const WGS84_INVERSE_FLATTENING = 298.257223563
/** WGS 84's flattening. */
export const WGS84_F = 1 / WGS84_INVERSE_FLATTENING
/** The sphere `distance` and `bearing` measure on, as pymavlink's distance_two does. */
export const EARTH_RADIUS = 6_371_000
/**
 * The sphere `newpos` and `greatCirclePoint` move on. It is not EARTH_RADIUS: a distance measured back is 0.1 % short, and
 * waypoints laid out by these keep their places.
 */
export const NEWPOS_RADIUS = 6_378_100
/** The IUGG mean radius, which MapLibre measures on (its earthRadius). */
export const MEAN_RADIUS = 6_371_008.8
/** Meters in a degree of latitude, for the flat-earth moves and distances. */
export const METERS_PER_DEGREE = 111_320
/**
 * Meters in a degree of latitude as ArduPilot's former LOCATION_SCALING_FACTOR has it (0.01113195 m a 1e-7 degree), which
 * the distance from home, the flight record's farthest point and spline waypoints are worked out with.
 */
export const ARDUPILOT_METERS_PER_DEGREE = 111_319.5

// ---- on the sphere ----

/** a place this near 0, 0 is that of a vehicle without a fix, which can drift about there, in degrees */
const NOWHERE = 0.01
/** Whether there is such a place: nothing is further north than the pole, and a map throws at a place there. East goes on round, as the map does. */
export const onEarth = (p: LatLng): boolean => Math.abs(p.lat) <= 90 && Number.isFinite(p.lng)
/** Whether a vehicle that says it is there knows where it is. */
export const isPlaced = (p: LatLng): boolean => onEarth(p) && Math.abs(p.lng) <= 180 && (Math.abs(p.lat) >= NOWHERE || Math.abs(p.lng) >= NOWHERE)

/** Meters over the ground between two points on a sphere of EARTH_RADIUS, whatever their altitudes. */
export function distance(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * DEG
  const lat2 = b.lat * DEG
  const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(((b.lng - a.lng) * DEG) / 2) ** 2
  // in kilometers, then meters: the order of the products sets the last bit of the result
  return (EARTH_RADIUS / 1000) * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 1000
}
/** The initial bearing from a to b along the great circle, degrees from 0 to under 360. */
export function bearing(a: LatLng, b: LatLng): number {
  const lat1 = a.lat * DEG
  const lat2 = b.lat * DEG
  const dLng = (b.lng - a.lng) * DEG
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return wrap360(Math.atan2(y, x) / DEG)
}
/** Meters over the ground between two points, whatever their altitudes (TP GetDistance). */
export const distanceOf = (a: LatLng, b: LatLng): number => distance(a, b)
/** Degrees, 0 to 360 (TP GetBearing). */
export const bearingOf = (a: LatLng, b: LatLng): number => bearing(a, b)
/**
 * Meters between two points on a sphere of `radius`, in the arcsine form, which holds to the antipodes. The radius sets the
 * unit: MEAN_RADIUS / 1000 gives kilometers.
 */
export function haversine(a: LatLng, b: LatLng, radius = EARTH_RADIUS): number {
  const h = Math.sin(((b.lat - a.lat) * DEG) / 2) ** 2 + Math.cos(a.lat * DEG) * Math.cos(b.lat * DEG) * Math.sin(((b.lng - a.lng) * DEG) / 2) ** 2
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)))
}

/**
 * A point so many meters away (TP PointLatLngAlt.newpos). On an earth of 6378100 m, where distance has 6371000: as TP has
 * it, so a distance measured back is 0.1 % short. `radius` puts it on another sphere (WGS84_A for one of the equator's).
 */
export function newpos<T extends LatLng>(p: T, bearingDeg: number, meters: number, radius = NEWPOS_RADIUS): T {
  const lat1 = p.lat * DEG
  const lon1 = p.lng * DEG
  const brng = bearingDeg * DEG
  const dr = meters / radius
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dr) + Math.cos(lat1) * Math.sin(dr) * Math.cos(brng))
  const lon2 = lon1 + Math.atan2(Math.sin(brng) * Math.sin(dr) * Math.cos(lat1), Math.cos(dr) - Math.sin(lat1) * Math.sin(lat2))
  return { ...p, lat: lat2 / DEG, lng: lon2 / DEG }
}
/** TP gps_offset */
export const gpsOffset = <T extends LatLng>(p: T, east: number, north: number): T =>
  newpos(p, Math.atan2(east, north) / DEG, Math.hypot(east, north))

// ---- on a flat earth about a point: the longitude's meters by the cosine of the first point's latitude, nothing wrapped ----

/**
 * The point `meters` away along a bearing in degrees, on a flat earth of `perDegree` meters a degree of latitude. A new
 * { lat, lng }: other fields are not copied.
 */
export const offsetFlat = (p: LatLng, bearingDeg: number, meters: number, perDegree = METERS_PER_DEGREE): LatLng =>
  ({ lat: p.lat + (Math.cos(bearingDeg * DEG) * meters) / perDegree, lng: p.lng + (Math.sin(bearingDeg * DEG) * meters) / (perDegree * Math.cos(p.lat * DEG)) })
/** The point so many meters north and east, on a flat earth as offsetFlat's. A new { lat, lng }: other fields are not copied. */
export const fromNorthEast = (p: LatLng, north: number, east: number, perDegree = METERS_PER_DEGREE): LatLng =>
  ({ lat: p.lat + north / perDegree, lng: p.lng + east / (perDegree * Math.cos(p.lat * DEG)) })
/** Meters north and east from one point to another on a flat earth about `from`: fromNorthEast's inverse. */
export const northEastOf = (from: LatLng, to: LatLng, perDegree = METERS_PER_DEGREE): { north: number; east: number } =>
  ({ north: (to.lat - from.lat) * perDegree, east: (to.lng - from.lng) * perDegree * Math.cos(from.lat * DEG) })
/**
 * Meters between two points on a flat earth about `a`: near enough within a few kilometers. With heights,
 * Math.hypot(north, east, b.alt - a.alt) of northEastOf.
 */
export const flatDistance = (a: LatLng, b: LatLng, perDegree = METERS_PER_DEGREE): number => {
  const { north, east } = northEastOf(a, b, perDegree)
  return Math.hypot(north, east)
}
/** The heading of a vector north and east, degrees from 0 to under 360: 0 north, 90 east. */
export const headingOf = (north: number, east: number): number => wrap360(Math.atan2(east, north) / DEG)

/** TP GetGreatCirclePathPoint: the point a share `f` of the way along. */
export function greatCirclePoint(a: LatLng, b: LatLng, f: number): LatLng {
  const angle = distanceOf(a, b) / NEWPOS_RADIUS
  const k = Math.sin((1 - f) * angle) / Math.sin(angle)
  const l = Math.sin(f * angle) / Math.sin(angle)
  const x = k * Math.cos(a.lat * DEG) * Math.cos(a.lng * DEG) + l * Math.cos(b.lat * DEG) * Math.cos(b.lng * DEG)
  const y = k * Math.cos(a.lat * DEG) * Math.sin(a.lng * DEG) + l * Math.cos(b.lat * DEG) * Math.sin(b.lng * DEG)
  const z = k * Math.sin(a.lat * DEG) + l * Math.sin(b.lat * DEG)
  return { lat: Math.atan2(z, Math.hypot(x, y)) / DEG, lng: Math.atan2(y, x) / DEG }
}

/**
 * Where a location moving at a velocity (north, east, down in m/s) is after so many seconds.
 * TP LocationProjection.Project.
 */
export function project(p: LatLngAlt, velocity: { x: number; y: number; z: number }, seconds: number): LatLngAlt {
  const d = newpos(p, Math.atan2(velocity.y, velocity.x) / DEG, Math.hypot(velocity.x * seconds, velocity.y * seconds))
  return { ...d, alt: d.alt - velocity.z * seconds }
}

/** TP LineOffset.GetPolygon: the band so many meters either side of a line of more than three points. */
export function lineToPolygon(line: readonly LatLng[], meters: number): LatLng[] {
  if (line.length <= 3) return []
  const left: LatLng[] = []
  const right: LatLng[] = []
  let prev = line[0]!
  for (const p of line) {
    if (distanceOf(prev, p) < meters * 1.1) continue
    const b = bearingOf(prev, p)
    left.push(newpos(p, b - 90, meters))
    right.push(newpos(p, b + 90, meters))
    prev = p
  }
  return left.length <= 1 ? [] : [...left, ...right.reverse()]
}

// ---- transverse Mercator: ProjNet TransverseMercator.cs and MapProjection.cs ----

export interface TransverseMercator {
  forward(lngDeg: number, latDeg: number): [x: number, y: number]
  inverse(x: number, y: number): [lngDeg: number, latDeg: number]
}
export interface TransverseMercatorParams {
  semiMajor: number
  inverseFlattening: number
  centralMeridian: number
  latitudeOfOrigin?: number
  scale: number
  falseEasting: number
  falseNorthing: number
}
// taken off at once: one turn after the other never ends for a number so large that a turn doesn't change it
const adjustLng = (x: number): number => (Math.abs(x) <= Math.PI ? x : x - 2 * Math.PI * Math.round(x / (2 * Math.PI)))
export function transverseMercator(o: TransverseMercatorParams): TransverseMercator {
  const a = o.semiMajor
  const f = o.inverseFlattening === 0 ? 0 : 1 / o.inverseFlattening
  const es = 2 * f - f * f
  const esp = es / (1 - es)
  const en0 = 1 - es * (0.25 + es * (0.046875 + es * (0.01953125 + es * 0.01068115234375)))
  const en1 = es * (0.75 - es * (0.046875 + es * (0.01953125 + es * 0.01068115234375)))
  const en2 = es * es * (0.46875 - es * (0.013020833333333334 + es * 0.007120768229166667))
  const en3 = es ** 3 * (0.3645833333333333 - es * 0.005696614583333333)
  const en4 = es ** 4 * 0.3076171875
  const mlfn = (phi: number, s: number, c: number): number => {
    const cs = c * s
    const ss = s * s
    return en0 * phi - cs * (en1 + ss * (en2 + ss * (en3 + ss * en4)))
  }
  const invMlfn = (arg: number): number => {
    const k = 1 / (1 - es)
    let phi = arg
    for (let i = 0; i < 20; i++) {
      const s = Math.sin(phi)
      let t = 1 - es * s * s
      t = (mlfn(phi, s, Math.cos(phi)) - arg) * (t * Math.sqrt(t)) * k
      phi -= t
      if (Math.abs(t) < 1e-11) return phi
    }
    throw new Error('No convergence')
  }
  const lng0 = o.centralMeridian * DEG
  const lat0 = (o.latitudeOfOrigin ?? 0) * DEG
  const ml0 = mlfn(lat0, Math.sin(lat0), Math.cos(lat0))
  const k0 = o.scale
  return {
    forward(lngDeg, latDeg) {
      const x = adjustLng(lngDeg * DEG - lng0)
      const y = latDeg * DEG
      const s = Math.sin(y)
      const c = Math.cos(y)
      let t = Math.abs(c) > 1e-6 ? s / c : 0
      t *= t
      let al = c * x
      const als = al * al
      al /= Math.sqrt(1 - es * s * s)
      const n = esp * c * c
      const north = mlfn(y, s, c) - ml0 + s * al * x * 0.5 * (1 + (als / 12) * (5 - t + n * (9 + 4 * n)
        + (als / 30) * (61 + t * (t - 58) + n * (270 - 330 * t) + (als / 56) * (1385 + t * (t * (543 - t) - 3111)))))
      const east = al * (1 + (als / 6) * (1 - t + n + (als / 20) * (5 + t * (t - 18) + n * (14 - 58 * t)
        + (als / 42) * (61 + t * (t * (179 - t) - 479)))))
      return [k0 * a * east + o.falseEasting, k0 * a * north + o.falseNorthing]
    },
    inverse(px, py) {
      const x = (px - o.falseEasting) / a
      const y = (py - o.falseNorthing) / a
      const phi = invMlfn(ml0 + y / k0)
      if (Math.abs(phi) >= Math.PI / 2) return [0, y < 0 ? -90 : 90]
      const s = Math.sin(phi)
      const c = Math.cos(phi)
      let t = Math.abs(c) > 1e-6 ? s / c : 0
      const n = esp * c * c
      let con = 1 - es * s * s
      const d = (x * Math.sqrt(con)) / k0
      con *= t
      t *= t
      const ds = d * d
      const lat = phi - ((con * ds) / (1 - es)) * 0.5 * (1 - (ds / 12) * (5 + t * (3 - 9 * n) + n * (1 - 4 * n)
        - (ds / 30) * (61 + t * (90 - 252 * n + 45 * t) + 46 * n - (ds / 56) * (1385 + t * (3633 + t * (4095 + 1574 * t))))))
      const lng = adjustLng(lng0 + (d * (1 - (ds / 6) * (1 + 2 * t + n - (ds / 20) * (5 + t * (28 + 24 * t + 8 * n) + 6 * n
        - (ds / 42) * (61 + t * (662 + t * (1320 + 720 * t))))))) / c)
      return [lng / DEG, lat / DEG]
    },
  }
}

// ---- UTM: a zone is negative in the south, as TP has it ----

export interface Utm {
  x: number
  y: number
  zone: number
}
/** Whether numbers that were typed can be a place in UTM: further out than its zone they are none, or one at the pole. */
export const isUtm = (u: Utm): boolean => u.x > 0 && u.x < 1e6 && u.y >= 0 && u.y <= 1e7 && Number.isInteger(u.zone) && Math.abs(u.zone) >= 1 && Math.abs(u.zone) <= 60
const zones = new Map<number, TransverseMercator>()
function zoneProjection(zone: number): TransverseMercator {
  let p = zones.get(zone)
  if (!p) {
    p = transverseMercator({
      semiMajor: WGS84_A, inverseFlattening: WGS84_INVERSE_FLATTENING, centralMeridian: Math.abs(zone) * 6 - 183, scale: 0.9996,
      falseEasting: 500000, falseNorthing: zone < 0 ? 10000000 : 0,
    })
    zones.set(zone, p)
  }
  return p
}
/** TP GetUTMZone: without the exceptions around Norway. */
export function utmZone(p: LatLng): number {
  const zone = Math.trunc((p.lng + 186) / 6)
  return p.lat < 0 ? -zone : zone
}
/** TP PointLatLngAlt.ToUTM */
export function toUtm(p: LatLng, zone = utmZone(p)): Utm {
  const z = p.lat < 0 && zone > 0 ? -zone : zone
  const [x, y] = zoneProjection(z).forward(p.lng, p.lat)
  return { x, y, zone: z }
}
/** TP PointLatLngAlt.ToUTM(zone, list): all in the first one's hemisphere. */
export function listToUtm(points: readonly LatLng[], zone = points[0] ? utmZone(points[0]) : 0): Utm[] {
  const first = points[0]
  if (!first) return []
  const z = first.lat < 0 && zone > 0 ? -zone : zone
  const projection = zoneProjection(z)
  return points.map((p) => {
    const [x, y] = projection.forward(p.lng, p.lat)
    return { x, y, zone: z }
  })
}
/** TP utmpos.ToLLA */
export function fromUtm(u: Utm): LatLng {
  const [lng, lat] = zoneProjection(u.zone).inverse(u.x, u.y)
  return { lat, lng }
}

// ---- MGRS: GeoUtility's WGSUTM.cs, UTMMGR.cs, MGRUTM.cs, UTMWGS.cs and MGRS.cs ----

const BANDS = 'CDEFGHJKLMNPQRSTUVWXX'
const EAST = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const NORTH = 'ABCDEFGHJKLMNPQRSTUV'
// MGRS has WGS84_F rounded to 15 digits: kept, so that grid references come out as they did
const POLE = WGS84_A / (1 - 3.35281066474748e-3)
const E2 = (2 * 3.35281066474748e-3 - 3.35281066474748e-3 ** 2) / (1 - 3.35281066474748e-3) ** 2
const ARC0 = POLE * DEG * (1 - (3 * E2) / 4 + (45 * E2 ** 2) / 64 - (175 * E2 ** 3) / 256 + (11025 * E2 ** 4) / 16384)

/** "11SMU2133670884", a meter each way, shorter where both end in 0; '' where UTM doesn't reach. TP GetMGRS. */
export function toMgrs(p: LatLng): string {
  const { lat, lng } = p
  if (!(lng > -180 && lng <= 180 && lat >= -80 && lat <= 84)) return ''
  let zone = Math.trunc((lng + 180) / 6) + 1
  if (lat >= 56 && lat < 64 && lng >= 3 && lng < 12) zone = 32
  else if (lat >= 72) {
    if (lng >= 0 && lng < 9) zone = 31
    else if (lng >= 9 && lng < 21) zone = 33
    else if (lng >= 21 && lng < 33) zone = 35
    else if (lng >= 33 && lng < 42) zone = 37
  }
  const band = BANDS[Math.trunc(1 + (lat + 80) / 8) - 1]!
  const phi = lat * DEG
  const t1 = Math.tan(phi)
  const t2 = t1 ** 2
  const c1 = Math.cos(phi)
  const eta = E2 * c1 ** 2
  const n = POLE / Math.sqrt(1 + eta)
  const arc = ARC0 * lat
    + POLE * ((-3 * E2) / 8 + (15 * E2 ** 2) / 32 - (525 * E2 ** 3) / 1024 + (2205 * E2 ** 4) / 4096) * Math.sin(2 * phi)
    + POLE * ((15 * E2 ** 2) / 256 - (105 * E2 ** 3) / 1024 + (2205 * E2 ** 4) / 16384) * Math.sin(4 * phi)
    + POLE * ((-35 * E2 ** 3) / 3072 + (315 * E2 ** 4) / 12288) * Math.sin(6 * phi)
  const l = (lng - ((zone - 30) * 6 - 3)) * DEG
  const north = roundEven(((lat < 0 ? 1e7 : 0)
    + 0.9996 * (arc + (n * c1 ** 2 * t1 * l ** 2) / 2 + (n * c1 ** 4 * t1 * (5 - t2 + 9 * eta) * l ** 4) / 24)) * 1000) / 1000
  const east = roundEven((0.9996 * (n * c1 * l + (n * c1 ** 3 * (1 - t2 + eta) * l ** 3) / 6
    + (n * c1 ** 5 * (5 - 18 * t2 + t2 ** 2) * l ** 5) / 120) + 500000) * 1000) / 1000

  const eastPlan = Number(formatFixed(east, 0).padStart(6, '0')[0])
  const northPlan = Number(formatFixed(north, 0).padStart(7, '0').slice(0, 2))
  const eastGrid = eastPlan + [15, -1, 7][zone % 3]!
  const northGrid = ((zone % 2 === 1 ? 0 : 5) + (northPlan % 20)) % 20
  let e = String(roundEven(east) % 100000).padStart(5, '0')
  let m = String(roundEven(north) % 100000).padStart(5, '0')
  while (e.endsWith('0') && m.endsWith('0')) {
    e = e.slice(0, -1)
    m = m.slice(0, -1)
  }
  return `${zone}${band}${EAST[eastGrid]}${NORTH[northGrid]}${e}${m}`
}

/** @throws FormatError where it isn't one */
export function fromMgrs(text: string): LatLng {
  const m = /^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/.exec(text.replaceAll(' ', '').toUpperCase())
  if (!m || m[5]!.length % 2 || m[5]!.length < 2) throw new FormatError(`Not an MGRS position: ${text}`)
  const zone = Number(m[1])
  if (zone < 1 || zone > 60) throw new FormatError(`Not an MGRS position: ${text}`)
  const band = m[2]!
  const half = m[5]!.length / 2
  const rest = (s: string) => Number(s.slice(0, 5).padEnd(5, '0'))
  // the column's letters are three zones' worth, eight each
  const set = [16, 0, 8][zone % 3]!
  const column = EAST.indexOf(m[3]!) - set + 1
  if (column < 1 || column > 8) throw new FormatError(`Not an MGRS position: ${text}`)
  let row = (NORTH.indexOf(m[4]!) + (zone % 2 === 0 ? 15 : 0)) % 20
  // the rows come round every 2000 km: which of them the band says
  const from = (least: string, also?: string) => {
    if (band === also ? row < BAND_ROW[also]! : band >= least) row += 20
  }
  if (band >= 'N') {
    from('R', 'Q')
    from('T', 'S')
    from('V', 'U')
    from('X', 'W')
  } else {
    from('D', 'C')
    from('G', 'F')
    from('J', 'H')
    from('L', 'K')
  }
  return utmToWgs(zone, band < 'N', column * 100000 + rest(m[5]!.slice(0, half)), row * 100000 + rest(m[5]!.slice(half)))
}
const BAND_ROW: Readonly<Record<string, number>> = { Q: 10, S: 30, U: 50, W: 70, C: 10, F: 30, H: 50, K: 70 }

function utmToWgs(zone: number, south: boolean, east: number, north: number): LatLng {
  if (south && north > 0) north -= 1e7
  const sig = north / 0.9996 / ARC0
  const r = sig * DEG
  const phi = (sig + ((3 * E2) / 8 - (3 * E2 ** 2) / 16 + (213 * E2 ** 3) / 2048 - (255 * E2 ** 4) / 4096) / DEG * Math.sin(2 * r)
    + ((21 * E2 ** 2) / 256 - (21 * E2 ** 3) / 256 + (533 * E2 ** 4) / 8192) / DEG * Math.sin(4 * r)
    + ((151 * E2 ** 3) / 6144 - (453 * E2 ** 4) / 12288) / DEG * Math.sin(6 * r)) * DEG
  const t1 = Math.tan(phi)
  const t2 = t1 * t1
  const c1 = Math.cos(phi)
  const eta = E2 * c1 * c1
  const n = POLE / Math.sqrt(1 + eta)
  const d = (east - 500000) / 0.9996
  const lat = phi + ((-t1 * (1 + eta)) / (2 * n ** 2)) * d ** 2
    + ((t1 * (5 + 3 * t2 + 6 * eta * (1 - t2))) / (24 * n ** 4)) * d ** 4
    + ((-t1 * (61 + 90 * t2 + 45 * t2 ** 2)) / (720 * n ** 6)) * d ** 6
  const lng = d / (n * c1) - ((1 + 2 * t2 + eta) / (6 * n ** 3 * c1)) * d ** 3 + ((5 + 28 * t2 + 24 * t2 ** 2) / (120 * n ** 5 * c1)) * d ** 5
  return { lat: lat / DEG, lng: (zone - 30) * 6 - 3 + lng / DEG }
}

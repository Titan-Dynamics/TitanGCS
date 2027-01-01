/** Numbers as text, and distances and bearings on the ground. */

/** With so many decimals, the last `optional` of them only where they aren't 0; halves away from zero, at 15 significant digits. */
export function formatFixed(x, decimals, optional = 0) {
  if (!Number.isFinite(x)) return String(x)
  const [m, e] = Math.abs(x).toExponential(14).split('e')
  const digits = m.replace('.', '').replace(/0+$/, '')
  // as a whole number of the last decimal
  const keep = (digits === '' ? 0 : Number(e) + 1) + decimals
  const source = digits.padEnd(Math.max(keep + 1, digits.length), '0')
  let n = keep < 0 ? 0n : BigInt(source.slice(0, keep) || '0')
  if (keep >= 0 && source.charCodeAt(keep) >= 53) n++
  const all = n.toString().padStart(decimals + 1, '0'), whole = all.slice(0, all.length - decimals)
  let rest = decimals ? all.slice(-decimals) : ''
  for (let i = 0; i < optional && rest.endsWith('0'); i++) rest = rest.slice(0, -1)
  return `${x < 0 && n !== 0n ? '-' : ''}${whole}${rest ? `.${rest}` : ''}`
}

/** Radians in a degree */
export const DEG = Math.PI / 180
/** The sphere distances and bearings are measured on, m */
export const EARTH_RADIUS = 6_371_000
/** The one `newpos` moves on: a distance measured back is 0.1 % short. */
const NEWPOS_RADIUS = 6_378_100

/** Meters over the ground between two points, whatever their altitudes. */
export function distanceOf(a, b) {
  const lat1 = a.lat * DEG
  const lat2 = b.lat * DEG
  const h = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(((b.lng - a.lng) * DEG) / 2) ** 2
  // in kilometers, then meters: the order of the products sets the last bit of the result
  return (EARTH_RADIUS / 1000) * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h)) * 1000
}
/** The initial bearing from a to b along the great circle, degrees from 0 to under 360. */
export function bearingOf(a, b) {
  const lat1 = a.lat * DEG
  const lat2 = b.lat * DEG
  const dLng = (b.lng - a.lng) * DEG
  const y = Math.sin(dLng) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng)
  return (((Math.atan2(y, x) / DEG) % 360) + 360) % 360
}
/** The point so many meters away along a bearing in degrees. */
export function newpos(p, bearing, meters) {
  const lat1 = p.lat * DEG
  const lon1 = p.lng * DEG
  const brng = bearing * DEG
  const dr = meters / NEWPOS_RADIUS
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(dr) + Math.cos(lat1) * Math.sin(dr) * Math.cos(brng))
  const lon2 = lon1 + Math.atan2(Math.sin(brng) * Math.sin(dr) * Math.cos(lat1), Math.cos(dr) - Math.sin(lat1) * Math.sin(lat2))
  return { ...p, lat: lat2 / DEG, lng: lon2 / DEG }
}

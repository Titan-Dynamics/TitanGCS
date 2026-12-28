/** TP PointLatLngAlt.cs, as far as the state needs it. Degrees and meters. */
import type { LatLngAlt } from '../mission/geodesy.ts'

export { bearing, distance, type LatLngAlt } from '../mission/geodesy.ts'

type Point = LatLngAlt
const orientation = (p: Point, q: Point, r: Point): 0 | 1 | 2 => {
  const v = (q.lat - p.lat) * (r.lng - q.lng) - (q.lng - p.lng) * (r.lat - q.lat)
  return v === 0 ? 0 : v > 0 ? 1 : 2
}
const onSegment = (p: Point, q: Point, r: Point): boolean =>
  q.lng <= Math.max(p.lng, r.lng) && q.lng >= Math.min(p.lng, r.lng) && q.lat <= Math.max(p.lat, r.lat) && q.lat >= Math.min(p.lat, r.lat)

function doIntersect(p1: Point, q1: Point, p2: Point, q2: Point): boolean {
  const o1 = orientation(p1, q1, p2)
  const o2 = orientation(p1, q1, q2)
  const o3 = orientation(p2, q2, p1)
  const o4 = orientation(p2, q2, q1)
  return (o1 !== o2 && o3 !== o4)
    || (o1 === 0 && onSegment(p1, p2, q1)) || (o2 === 0 && onSegment(p1, q2, q1))
    || (o3 === 0 && onSegment(p2, p1, q2)) || (o4 === 0 && onSegment(p2, q1, q2))
}

/** TP PolygonTools.isInside: crossings of a ray from `p` to longitude 360. */
export function isInside(polygon: readonly Point[], p: Point): boolean {
  const n = polygon.length
  if (n < 3) return false
  const extreme = { lat: p.lat, lng: 360, alt: 0 }
  let count = 0
  for (let i = 0; i < n; i++) {
    const a = polygon[i]!
    const b = polygon[(i + 1) % n]!
    if (!doIntersect(a, b, p, extreme)) continue
    if (orientation(a, p, b) === 0) return onSegment(a, p, b)
    count++
  }
  return count % 2 === 1
}

/** Plain numbers: degrees and radians, angles wrapped round, clamps and easings. Shared by core, the services and the interface. */

/** Radians in a degree: degrees * DEG is radians, radians / DEG is degrees. */
export const DEG = Math.PI / 180

/** `v` held within lo..hi. Where lo > hi it is lo; NaN stays NaN. */
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v))

/** The remainder of a / n taking the sign of n: 0 <= mod(a, n) < n for n > 0, so -1 is n - 1. */
export const mod = (a: number, n: number): number => ((a % n) + n) % n

/** Degrees from 0 to under 360. */
export const wrap360 = (deg: number): number => mod(deg, 360)

/** Degrees over -180 to 180: 180 stays 180, and -180 becomes 180. */
export const wrap180 = (deg: number): number => {
  const a = mod(deg, 360)
  return a > 180 ? a - 360 : a
}

/**
 * How far a is from b in degrees the short way round, -180 to 180, positive where a is clockwise of b. A difference of exactly
 * 180 keeps its sign, so a mark on a tape stays at the end it was at.
 */
export const angleDiff = (a: number, b: number): number => {
  const d = (a - b) % 360
  return d > 180 ? d - 360 : d < -180 ? d + 360 : d
}

/** Radians over -PI to PI: PI stays PI, and -PI becomes PI. */
export const wrapPi = (rad: number): number => rad - 2 * Math.PI * Math.ceil((rad - Math.PI) / (2 * Math.PI))

// ---- easings: 0 at t = 0 and 1 at t = 1, for t from 0 to 1 ----

/** Slow, fast, slow (cubic). */
export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/** Fast, then slow (cubic). */
export const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3
/** Slow, then fast (square). */
export const easeInQuad = (t: number): number => t * t
/** 0 up to a, 1 from b, and smoothly between: GLSL's smoothstep. */
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}
/** Smoother still: no change of slope or of curvature at either end (Perlin's fade). Not clamped: t is taken as 0 to 1. */
export const smootherstep = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10)

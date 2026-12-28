/** Where a map is: its middle and its zoom, as MapLibre counts it. */
export interface Place { lat: number; lng: number; zoom: number }

/**
 * Where a map that stayed while another screen was open goes as its own is back (Shell.tsx keeps FLY's and PLAN's): where the
 * last map was left, so that PLAN opens where FLY was looked at and the other way round. FLY's map with a vehicle goes with that
 * one and `stays`, by the maintainer. Undefined: it stays where it is.
 *
 * TP FlightPlanner.cs Activate has PLAN's map take DATA's place whenever it is opened, with a vehicle or without.
 */
export const placeOnReturn = (now: Place, left: Place, stays: boolean): Place | undefined =>
  stays || (Math.abs(now.lat - left.lat) < 1e-6 && Math.abs(now.lng - left.lng) < 1e-6 && Math.abs(now.zoom - left.zoom) < 0.01) ? undefined : left

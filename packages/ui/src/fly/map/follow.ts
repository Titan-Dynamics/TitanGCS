/**
 * The FLY map's free views, which go with the vehicle (Director.tsx): the vehicle itself in the middle, at its height, until
 * the map is moved away from it.
 */
import { useSyncExternalStore } from 'react'
import { LngLat, type Map as GlMap } from 'maplibre-gl'
import { METERS_PER_DEGREE, offsetFlat } from '@tgcs/core/mission/geodesy.ts'
import { DEG } from '@tgcs/core/util/math.ts'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { fit, setViewZoom } from '../../map/camera.ts'
import type { Pose } from '../../map/poses.ts'
import { eyeOf, middleAt, offMiddle, onMap, zoomOf, type View } from '../../map/views.ts'
import { heightOf, viewOf } from './show.ts'

/** the map that follows a vehicle closes a gap to it with this time constant, in s */
const CLOSES = 0.22
/**
 * A map that goes with its vehicle and is moved by less than this comes back at once when it is let go; moved further it
 * is the person's, until they move it back to within this and let go, or the button brings it back: the vehicle seen within a
 * circle about the picture's middle, whose radius is this much of its shorter side.
 */
const RING = 0.2
/** how many of the screen's pixels a way over the ground is at a zoom */
const across = (by: { lat: number; lng: number }, lat: number, zoom: number): number => Math.hypot(by.lat * METERS_PER_DEGREE, by.lng * METERS_PER_DEGREE * Math.cos(lat * DEG)) / metersPerPixel(lat, zoom)

/** Whether each map goes with its vehicle, and who is told when that changes: it does until it is moved away. */
const withVehicle = new WeakMap<GlMap, { on: boolean; heard: Set<() => void> }>()
const goingWith = (map: GlMap) => {
  let s = withVehicle.get(map)
  if (!s) withVehicle.set(map, (s = { on: true, heard: new Set() }))
  return s
}
const tell = (map: GlMap, on: boolean): void => {
  const s = goingWith(map)
  if (s.on === on) return
  s.on = on
  for (const heard of s.heard) heard()
}
/** Whether a FLY map goes with its vehicle: the button that brings it back says so (FlyMap.tsx Recenter). */
export function useCentered(map: GlMap): boolean {
  return useSyncExternalStore((heard) => {
    const s = goingWith(map)
    s.heard.add(heard)
    return () => { s.heard.delete(heard) }
  }, () => goingWith(map).on)
}

/** How far the middle of the map is from the vehicle: north and east in degrees, and up in meters. */
interface Gap { lat: number; lng: number; alt: number }

/** The middle of the map's view on the ground, where the look meets it, the camera staying where it is. */
function toGround(map: GlMap): void {
  const v = viewOf(map), eye = eyeOf(v)
  if (v.pitch < 85) {
    let to = { lat: v.lat, lng: v.lng }, ground = map.queryTerrainElevation([to.lng, to.lat]) ?? 0
    // the ground is not level: a few steps along the look
    for (let i = 0; i < 3; i++) {
      to = onMap(offsetFlat(eye, v.bearing, Math.max(0, eye.alt - ground) * Math.tan(v.pitch * DEG)))
      ground = map.queryTerrainElevation([to.lng, to.lat]) ?? 0
    }
    if (eye.alt - ground > 1) map.jumpTo({ ...map.calculateCameraOptionsFromTo(new LngLat(eye.lng, eye.lat), eye.alt, new LngLat(to.lng, to.lat), ground), bearing: v.bearing, pitch: v.pitch, roll: 0 })
  }
}

/** The other way: the middle of the map's view at a height, where the look comes down to it, the camera staying where it is. */
function toHeight(map: GlMap, alt: number): void {
  const v = middleAt(viewOf(map), alt)
  if (v) map.jumpTo({ center: [v.lng, v.lat], elevation: v.alt, zoom: zoomOf(v.d, v.fov, v.lat, heightOf(map)) })
}
/** A FLY map's free views, from frame to frame, while the camera is not driven (Director.tsx). */
export function followOf(map: GlMap) {
  /** how far the middle of the free view is from the vehicle, which goes to nothing; whether it is held to it; whether a zoom is about the middle */
  let gap: Gap = { lat: 0, lng: 0, alt: 0 }, held = false, middle = false
  /** the person took the map away from the vehicle, and has it until they bring it back; they were moving it at the last look */
  let apart = !goingWith(map).on, panning = false
  /** the middle was let down to the ground, and goes back up along the look as the map is held to the vehicle again: or each time would leave it a little further off */
  let lowered = false
  /** where the map's middle was at the last look; a move of the person's own since */
  let put: { lat: number; lng: number } | undefined, touched = false
  const part = (on: boolean) => {
    apart = on
    tell(map, !on)
  }
  // MapLibre says of a move whose it is: one by a drag, its glide on, the keys or a pan has the event that caused it
  const moved = (e: { originalEvent?: unknown }) => { if (e.originalEvent) touched = true }

  /** The wheel and two fingers zoom about the middle, where the vehicle is, while the map is with it. */
  const about = (mid: boolean) => {
    middle = mid
    const options = mid ? { around: 'center' as const } : undefined
    // MapLibre's enable() leaves the wheel's as it is while it is enabled
    if (map.scrollZoom.isEnabled()) {
      map.scrollZoom.disable()
      map.scrollZoom.enable(options)
    }
    map.touchZoomRotate.enable(options)
    map.touchZoomRotate.disableRotation()
  }
  /** The same, where it is another than it was. */
  const aim = (to: boolean) => {
    if (to === middle) return
    about(to)
  }
  /**
   * The map is its own again: its middle is on the ground, where the look meets it, and not at the vehicle's height. The
   * camera stays where it is, so that nothing is seen of it.
   */
  const release = () => {
    if (!held) return
    held = false
    lowered = true
    try { toGround(map) } catch { /* as it is */ }
    map.setCenterClampedToGround(true)
    aim(false)
  }
  /** The map goes with the vehicle again, from wherever it is. */
  const rejoin = () => {
    part(false)
    put = undefined
    lowered = false
  }
  /** The map has its own camera again, as the view is (Director.tsx land): held to the vehicle while it goes with it (`on`). */
  const land = (v: View | undefined, on: boolean) => {
    held = on
    map.setCenterClampedToGround(!held)
    // the zoom is the map's own again, which is the one the flight showed last
    setViewZoom(map, undefined)
    if (v) {
      map.setVerticalFieldOfView(v.fov)
      map.jumpTo({ center: [v.lng, v.lat], elevation: v.alt, zoom: zoomOf(v.d, v.fov, v.lat, heightOf(map)), bearing: v.bearing, pitch: v.pitch, roll: 0 })
    }
    about(held)
    fit(map)
    gap = { lat: 0, lng: 0, alt: 0 }
    // a flight ends at the vehicle: the map is with it
    rejoin()
  }
  const gapTo = (p: Pose): Gap => {
    const c = map.getCenter()
    return { lat: c.lat - p.lat, lng: c.lng - p.lng, alt: map.getCenterElevation() - p.alt }
  }
  /**
   * Whether the map is the person's at this look: moved and still near the vehicle, it is until it is let go; moved further,
   * until they bring it back near and let go. `c`: the map's middle, `at` its gap to the vehicle.
   */
  const theirs = (taken: boolean, near: boolean, ended: boolean, c: { lat: number; lng: number }, at: Gap): boolean => {
    if (taken && !apart) {
      if (!near) part(true)
      else {
        put = { lat: c.lat, lng: c.lng }
        if (held) gap = at
        return true
      }
    }
    if (apart) {
      if (ended && near) {
        part(false)
        lowered = true
      }
      else {
        release()
        const stays = map.getCenter()
        put = { lat: stays.lat, lng: stays.lng }
        return true
      }
    }
    return false
  }
  /** The map's middle held to the vehicle, at its height, by what is left of the gap to it, which closes. */
  const close = (p: Pose, dt: number) => {
    if (!held) {
      held = true
      map.setCenterClampedToGround(false)
      if (lowered) toHeight(map, p.alt)
      lowered = false
      gap = gapTo(p)
    }
    const at = gapTo(p)
    aim(true)
    const keeps = Math.exp(-dt / CLOSES)
    gap = { lat: gap.lat * keeps, lng: gap.lng * keeps, alt: gap.alt * keeps }
    // from more than a few screens away it is there at once: a first fix far from where the map was left is not flown to
    if (across(gap, p.lat, map.getZoom()) > 3 * Math.max(map.getContainer().clientWidth, heightOf(map)) || (Math.hypot(gap.lat, gap.lng) < 1e-8 && Math.abs(gap.alt) < 0.02)) gap = { lat: 0, lng: 0, alt: 0 }
    if (Math.abs(gap.lat - at.lat) > 1e-9 || Math.abs(gap.lng - at.lng) > 1e-9 || Math.abs(gap.alt - at.alt) > 0.01) map.jumpTo({ center: [p.lng + gap.lng, p.lat + gap.lat], elevation: p.alt + gap.alt })
    // where it is now, as the map has it: what is elsewhere at the next look was moved by another
    const here = map.getCenter()
    put = { lat: here.lat, lng: here.lng }
  }
  /** A free view at a look, `dt` seconds after the last. `on`: the vehicle may move the map now. */
  const follow = (p: Pose, dt: number, on: boolean) => {
    // A free view. While the vehicle is not to move it, a finger's ring being open, it is the map's own
    if (!on) {
      release()
      put = undefined
      return
    }
    const c = map.getCenter(), at = gapTo(p)
    // The map goes with the vehicle, which is in its middle, at its height. Moved, by a drag, its glide on, the keys or a
    // pan, or by something that shows another place, it goes where it is taken. While the vehicle is still near the middle
    // (RING) the map comes back to it as soon as it is let go; once it is further, the person went to look at another place
    // and the map is theirs, until they move it back so that the vehicle is as near the middle again and let go, or the
    // button brings it back (Director.tsx back). A turn, a tilt or a zoom moves nothing and changes nothing of that: while
    // the map is with the vehicle a zoom is about it, and else about the pointer
    const elsewhere = put !== undefined && (Math.abs(c.lat - put.lat) > 1e-9 || Math.abs(c.lng - put.lng) > 1e-9)
    // the middle of a map of its own is on the ground, and shifts with the heights that come in: there only the person's moves count
    const taken = map.dragPan.isActive() || (elsewhere && (held || touched))
    touched = false
    // How far from the middle the vehicle is seen by now: near it or not. As it is seen, and not over the ground: tilted, the
    // middle of a map of its own is on the ground far behind a vehicle in the air that is seen right there
    const near = offMiddle(viewOf(map), p) * heightOf(map) <= RING * Math.min(map.getContainer().clientWidth, heightOf(map))
    // a move of the person's that is no zoom has just ended
    const pans = taken && !map.isZooming(), ended = panning && !taken
    panning = pans
    if (theirs(taken, near, ended, c, at)) return
    close(p, dt)
  }

  return {
    /** the map's middle is held to the vehicle, at its height */
    get held(): boolean { return held },
    /** the person took the map away from the vehicle */
    get apart(): boolean { return apart },
    about, part, release, land, rejoin, follow, moved,
  }
}

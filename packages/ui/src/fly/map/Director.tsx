import { useEffect, useRef } from 'react'
import type { Map as GlMap } from 'maplibre-gl'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { isPlaced } from '@tgcs/core/mission/geodesy.ts'
import { deepest, depthRange, fit, haltGlide, setDriven, settle, zoomTo } from '../../map/camera.ts'
import { useMap } from '../../map/MapView.tsx'
import { posesOf, type Pose } from '../../map/poses.ts'
import { mapMode, rigged, setInside, setMapMode, type MapMode } from '../../map/view-mode.ts'
import { eyeOf, type View } from '../../map/views.ts'
import { useMap3D } from '../../map3d/settings.ts'
import { fastRef, useVehicles } from '../../stores/vehicles.ts'
import { chaseControls, chaseOf } from './chase.ts'
import { chaseView, flightAcross, flightBack, flightBetween, fpvView, freeView, step, type Flight } from './flight.ts'
import { followOf } from './follow.ts'
import { showView, viewOf } from './show.ts'

export { FLIGHT, HUD_FADE } from './flight.ts'
export { useCentered } from './follow.ts'

/**
 * The button that brings the map back to the vehicle puts it at this zoom, as the map's bar has it, one more than MapLibre's,
 * from above and north up: the map's view at rest, as that of a map on a phone.
 */
export const RECENTER = 15
const centering = new WeakMap<GlMap, () => void>()
/** Brings a FLY map back to its vehicle: from above and north up, its view at rest, but in 3D as it is tilted and turned (back). */
export const recenter = (map: GlMap): void => centering.get(map)?.()

/** No vehicle is connected. While others are, one of them is next, and the view stays for it. */
const none = (s: { vehicles: object }): boolean => Object.keys(s.vehicles).length === 0
/** One that says where it is and does not know it: before its first fix, or started again. */
const lost = (key: VehicleKey | undefined): boolean => { const f = key === undefined ? undefined : fastRef(key).current; return f !== undefined && !isPlaced(f) }
/** With none, or one that is nowhere, there is nothing for Chase and FPV to go with: the map is seen from above again. */
const leave = (map: GlMap): void => { if (rigged(mapMode(map))) setMapMode(map, '2d') }

/** What the director reads of the component as it is at the moment. */
interface Latest { settings: ReturnType<typeof useMap3D>; vehicle: VehicleKey | undefined; follow: boolean }

/**
 * Directs a FLY map's camera (Director). What it gives back is wired to the map: `frame` to each frame, once the vehicles'
 * places are worked out; `back` to the button that brings the map back to the vehicle (recenter); `chase` to the drags and
 * the wheel (chase.ts); `moved` to the map's moves; `sized` to its size; and `stop` to
 * the screen's end.
 */
function direct(map: GlMap, latest: { readonly current: Latest }) {
  const el = map.getCanvasContainer(), poses = posesOf(map)
  const handlers = [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.keyboard, map.boxZoom]
  const rest = { maxPitch: map.getMaxPitch() }
  /** the model's length, in meters; before it is drawn, TP's models at their scale */
  const span = () => poses.spans.get(latest.current.vehicle ?? '') ?? latest.current.settings.scale * 1.4
  const chase = chaseOf(span, () => el.clientHeight / Math.max(1, el.clientWidth))
  /** the free views, which go with the vehicle until the map is moved away */
  const free = followOf(map)
  /** the map's view (2D, 3D, Chase or FPV) at the last look, and the flight on its way, if one is (flight.ts) */
  let was = mapMode(map), flight: Flight | undefined
  /** the view last put up while the camera is driven from here; none while the map has its own */
  let shown: View | undefined, driven = false
  /** the zoom a flight to a free view lands at, where it is not the one the map had */
  let lands: number | undefined
  /** when the last look was */
  let last = 0
  /** where the vehicle was last seen: a flight out of Chase or FPV goes to over there once it is disconnected */
  let left: Pose | undefined
  /** the vehicle the camera was with at the last look, while any is connected */
  let whose: VehicleKey | undefined

  /** The map's own ways of moving it are off while the camera is driven; its limits are those of a camera that can be anywhere. */
  const drive = (on: boolean) => {
    if (driven === on) return
    driven = on
    setDriven(map, on)
    for (const h of handlers) {
      if (on) h.disable()
      else h.enable()
    }
    // A finger on the picture is this camera's too: with the map's own ways off MapLibre lets the browser have a touch
    // again, which takes a swipe for its own scroll after a moment and ends the finger's presses here
    for (const picture of [el, map.getCanvas()]) picture.style.touchAction = on ? 'none' : ''
    if (on) {
      map.stop()
      haltGlide(map)
      map.setMaxPitch(180)
      // low over the ground the middle of the view is a meter away
      map.setMaxZoom(32)
      map.setCenterClampedToGround(false)
      return
    }
    map.keyboard.disableRotation()
    // the map's own, as it is now: the provider may have changed meanwhile (camera.ts deepest)
    map.setMaxZoom(deepest(map))
    map.setMaxPitch(rest.maxPitch)
    depthRange(map, undefined)
    free.about(free.held)
  }
  /** Puts a view up (show.ts), the one a flight from here starts at. */
  const show = (v: View) => {
    showView(map, v)
    shown = v
  }
  /** The view a mode has of a vehicle now. `from`: where a flight to it began, whose bearing the tilted view keeps. */
  const target = (m: MapMode, p: Pose, from?: View): View => {
    const s = latest.current.settings
    if (m === 'chase') {
      // over the ground where it is, and once more where that takes it
      for (let i = 0; i < 2; i++) {
        const eye = eyeOf(chaseView(p, chase.place, s.fov)), under = map.queryTerrainElevation([eye.lng, eye.lat])
        chase.ground(under === null ? -Infinity : under - p.alt)
      }
      return chaseView(p, chase.place, s.fov)
    }
    if (m === 'fpv') return fpvView(p, s.fov)
    return freeView(map, m, p, latest.current.follow, lands, from)
  }
  /** The map has its own camera again, as the view is. */
  const land = (v: View | undefined) => {
    drive(false)
    free.land(v, latest.current.follow)
    fit(map)
    lands = undefined
    shown = flight = undefined
  }
  /**
   * The map's view at rest: the vehicle in the middle, from above, north up, at RECENTER. Always flown to, by the maintainer:
   * as a change of view is from where the camera goes with the vehicle, and from a view of the map's own, which can be far
   * from it, out, over the ground and in again, for longer the further it is. A 3D view stays one, as it is turned and tilted:
   * one that was moved away comes back as near as it is, and the next press takes it to RECENTER. With no vehicle: the same,
   * where the map is.
   */
  const back = () => {
    const p = poses.get(latest.current.vehicle), m = mapMode(map), to = m === '3d' ? '3d' : '2d', away = free.apart
    free.rejoin()
    if (!p) {
      if (m === '3d') return zoomTo(map, RECENTER - 1)
      if (m !== '2d') setMapMode(map, '2d')
      return settle(map)
    }
    const from = shown ?? viewOf(map)
    lands = to === '3d' && away ? map.getZoom() : RECENTER - 1
    drive(true)
    // the flight is begun here: at the next look the view is not a new one
    if (m !== to) setMapMode(map, to)
    was = to
    flight = flightBack(map, from, () => target(to, p, from), !rigged(m), flight !== undefined)
  }
  /** Another vehicle was selected: the camera flies to it, in the view it has of this one. */
  const across = (m: MapMode, p: Pose) => {
    free.rejoin()
    const from = shown ?? viewOf(map), via = m === 'fpv' ? 'chase' : m
    // as near as it is, and as it is turned and tilted
    if (!flight) lands = rigged(m) ? undefined : map.getZoom()
    if (m === 'fpv') chase.reset()
    setInside(map, false)
    drive(true)
    flight = flightAcross(map, from, m, () => target(via, p, from), flight !== undefined)
  }
  /** The camera is taken from the map, and flown from `from` to the view of `m`. */
  const take = (from: MapMode, m: MapMode, now: number) => {
    flight = flightBetween(from, m, shown ?? viewOf(map), now, flight !== undefined)
    // by way of Chase's place: behind the vehicle, as Chase starts
    if (flight.via) chase.reset()
    setInside(map, false)
    drive(true)
  }
  /** The map's view was changed to `m` since the last look. */
  const change = (m: MapMode, p: Pose | undefined, now: number) => {
    lands = undefined
    // Between two free views the map tilts by itself (camera.ts); any other change is flown. One that comes while a flight is
    // on its way starts a new one from where the camera is: the old one's end has changed under it
    if (p && (rigged(m) || rigged(was) || flight)) take(was, m, now)
    // it was never seen, and the camera is still the map's
    else if (!p && rigged(was) && !rigged(m)) settle(map)
    if (m === 'chase') chase.reset()
    // behind the vehicle and from it the camera is with it
    if (p && rigged(m)) free.part(false)
    was = m
  }
  /** The vehicle is gone: the map is left where it is, and is its own. The next one has it again. */
  const gone = (m: MapMode) => {
    setInside(map, false)
    if (driven) land(undefined)
    else if (!rigged(m)) free.release()
    free.rejoin()
  }
  /** A flight on its way: the view it has come to; at its end, on to the next, or the map's own camera. */
  const fly = (now: number, m: MapMode, p: Pose, f: Flight) => {
    const { view, inside, next } = step(map, f, now, m, (to, from) => target(to, p, from))
    show(view)
    if (inside !== undefined) setInside(map, inside)
    flight = next
    if (!next && !rigged(m)) land(view)
  }
  /** A look, each frame, once the vehicles' places are worked out (poses.ts). */
  const frame = (now: number) => {
    const alone = none(useVehicles.getState()), seen = poses.get(latest.current.vehicle)
    if (alone || lost(latest.current.vehicle)) leave(map)
    if (seen || !(flight || rigged(was))) left = seen
    const m = mapMode(map), p = seen ?? (alone ? left : undefined)
    const dt = last ? Math.min(1, (now - last) / 1000) : 0
    last = now
    if (alone) whose = undefined
    if (m !== was) change(m, p, now)
    else if (seen && whose !== undefined && whose !== latest.current.vehicle) across(m, seen)
    if (seen) whose = latest.current.vehicle
    if (!p) return gone(m)
    // In Chase or FPV and the camera is still the map's: the vehicle was not there as the view was chosen, or it was gone for a
    // while and is back. The map's own limits, ways of moving it and depth would work against the view that is put up
    if (rigged(m) && !driven) {
      take('3d', m, now)
      free.part(false)
    }
    if (flight) return fly(now, m, p, flight)
    setInside(map, m === 'fpv')
    if (rigged(m)) return show(target(m, p))
    free.follow(p, dt, latest.current.follow)
  }
  /**
   * The map has another size, and is drawn in it at once (MapView.tsx), before the next look. How far the camera is goes by the
   * zoom and the picture's height: at the same zoom it was meters off, past the vehicle or far behind it, for that frame.
   */
  const sized = () => { if (driven && shown) show(shown) }
  /** The screen goes: the map is its own again. */
  const stop = () => {
    // the map is gone when the screen is
    try {
      if (driven) land(undefined)
      map.setCenterClampedToGround(true)
      free.about(false)
    } catch { /* gone */ }
  }
  return { chase, frame, back, moved: free.moved, sized, stop }
}

/**
 * The map's camera in FLY. It goes with the vehicle in Chase, where a drag goes round it, the wheel comes closer and a double
 * click puts it behind again, and in FPV, rolled and pitched as the vehicle is (TP Scene/VehicleTracker.cs CameraRig,
 * Map3D.Input.cs). By the maintainer Chase starts at the same place behind the vehicle every time, by the model's size: TP
 * keeps the place it was left at in its Camera Dist and Camera Height. Between any of those and the free views it flies, the
 * view going over from the one into the other. And the free views keep the vehicle itself in the middle, at its height: a
 * map moved a little comes back at once when it is let go, and one moved further (follow.ts RING) is the person's from then, until
 * they move it back so that the vehicle is as near the middle again, which in 3D changes nothing, or the button brings it back (recenter), which says
 * whether the map goes with the vehicle. A zoom changes none of that. To another vehicle that is selected it flies too, in
 * the view it has, also a map that was moved away. By
 * the maintainer: TP's map follows the vehicle while its Follow button is on, which any drag turns off (FlightData.cs
 * SetFollow, MainMap_MouseMove).
 * `follow`: the vehicle may move the map now; not while a finger holds a place on it.
 */
export function Director({ vehicle, follow }: { vehicle: VehicleKey | undefined; follow: boolean }) {
  const map = useMap()
  const settings = useMap3D()
  const latest = useRef({ settings, vehicle, follow })
  useEffect(() => { latest.current = { settings, vehicle, follow } })
  // also while the map is out of sight, where the director doesn't look
  const alone = useVehicles(none)
  useEffect(() => { if (alone) leave(map) }, [map, alone])
  useEffect(() => {
    const director = direct(map, latest)
    map.on('move', director.moved)
    map.on('resize', director.sized)
    centering.set(map, director.back)
    // every frame while the map is in sight, and not while it is out of it; as it is back, at once, where the vehicle is then (poses.ts)
    const off = posesOf(map).use(director.frame)
    const controls = chaseControls(map, director.chase)
    return () => {
      off()
      map.off('move', director.moved)
      map.off('resize', director.sized)
      controls()
      centering.delete(map)
      director.stop()
    }
  }, [map])
  return null
}

import { useEffect, useRef, useSyncExternalStore } from 'react'
import { LngLat, type Map as GlMap } from 'maplibre-gl'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { deepest, depthRange, fit, fovFor, freeZoom, fromWheel, haltGlide, mapMode, rigged, setDriven, setInside, setMapMode, setOverGround, settle, setViewZoom, TILT, TRACKPAD, type MapMode } from '../../map/camera.ts'
import { useMap } from '../../map/MapView.tsx'
import { posesOf, type Pose } from '../../map/poses.ts'
import { arc, away, blend, distanceOf, ease, eyeOf, onMap, straight, zoomOf, type View } from '../../map/views.ts'
import { useMap3D } from '../../map3d/settings.ts'
import { readSetting } from '../../stores/index.ts'

const RAD = Math.PI / 180
/** The wheel's notch, in pixels */
const NOTCH = 100
/** how near the ground the camera may come, in meters */
const CLEAR = 0.3
/** how far the map is drawn, and how far ahead of a camera that looks level the middle of MapLibre's view is, in meters */
const FAR = 300_000, AHEAD = 600
/** a change of view takes this long, in ms; the map that follows a vehicle closes a gap to it with this time constant, in s */
/** how long the camera takes from one view to another, in ms */
export const FLIGHT = 1100
/** how long the HUD over the view from the vehicle takes to come and go, in ms: it is there as the camera arrives */
export const HUD_FADE = 250
/**
 * Into the vehicle from a view of the map's own, the camera goes behind it first, where Chase is, and is near there early in
 * that flight (early), which the ground's finer heights there come in meanwhile; it waits there for them for at most WAIT, in
 * ms, and then goes in, for INTO. TO: how long the flight to that place is
 */
const TO = 850, WAIT = 250, INTO = 500
/** the vehicle's height above the ground under which it is gone into by way of Chase, in meters */
const SWOOP_UNDER = 10
/** Slow, fast at a quarter of the way, and a long slowing down after: most of the way is gone at half the time. */
const early = (k: number): number => 1 - (1 - k) ** 4 * (1 + 4 * k)
const CLOSES = 0.22
/** FPV looks at a point this far before the vehicle's nose, in meters: near, so that the way there from behind it is short */
const NOSE = 2
/**
 * Chase starts this many of the model's lengths behind the vehicle and this many degrees above it, so that the model is a
 * quarter of the picture's height; the wheel brings it as near and takes it as far as these, a tenth of the way with each
 * notch. A drag turns the camera about the vehicle by these degrees for a pixel, round it and up; two fingers by theirs.
 */
const BEHIND = 3.4, ABOVE = 5.7, NEAREST = 0.9, FARTHEST = 60, NOTCH_BY = 1.1, ROUND = 0.4, UP = 0.3, FINGERS = 0.7
/** how low under the vehicle and how high over it the chase camera goes, in degrees */
const LOWEST = -25, HIGHEST = 85
/** Where the chase camera is from the vehicle: how far, how far round from behind it, and how high, in degrees. */
interface Place { range: number; angle: number; lift: number }
/**
 * The button that brings the map back to the vehicle puts it at this zoom, as the map's bar has it, one more than MapLibre's,
 * from above and north up: the map's view at rest, as that of a map on a phone.
 */
export const RECENTER = 15
/**
 * A map that goes with its vehicle and is moved by less than this comes back at once when it is let go; moved further it
 * is the person's, until they move it back to within this and let go, or the button brings it back: the vehicle within a
 * circle about the map's middle, whose radius is this much of the map's shorter side.
 */
const RING = 0.2
/** how many of the screen's pixels a way over the ground is at a zoom */
const across = (by: { lat: number; lng: number }, lat: number, zoom: number): number => (Math.hypot(by.lat, by.lng * Math.cos(lat * RAD)) * 111_320 * 512 * 2 ** zoom) / (40075016.686 * Math.cos(lat * RAD))
const centering = new WeakMap<GlMap, () => void>()
/** Brings a FLY map back to its vehicle, from above and north up: its view at rest. */
export const recenter = (map: GlMap): void => centering.get(map)?.()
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
/** an angle as -180 to 180 degrees */
const signed = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180

/**
 * The map's camera in FLY. It goes with the vehicle in Chase, where a drag goes round it, the wheel comes closer and a double
 * click puts it behind again, and in FPV, rolled and pitched as the vehicle is (TP Scene/VehicleTracker.cs CameraRig,
 * Map3D.Input.cs). By the maintainer Chase starts at the same place behind the vehicle every time, by the model's size: TP
 * keeps the place it was left at in its Camera Dist and Camera Height. Between any of those and the free views it flies, the
 * view going over from the one into the other. And the free views keep the vehicle itself in the middle, at its height: a
 * map moved a little comes back at once when it is let go, and one moved further (RING) is the person's from then, until
 * they move it back so that the vehicle is as near the middle again, or the button brings it back (recenter), which says
 * whether the map goes with the vehicle. A zoom changes none of that. By
 * the maintainer: TP's map follows the vehicle while its Follow button is on, which any drag turns off (FlightData.cs
 * SetFollow, MainMap_MouseMove).
 * `follow`: the vehicle may move the map now; not while a finger holds a place on it.
 */
export function Director({ vehicle, follow }: { vehicle: VehicleKey | undefined; follow: boolean }) {
  const map = useMap()
  const settings = useMap3D()
  const latest = useRef({ settings, vehicle, follow })
  useEffect(() => { latest.current = { settings, vehicle, follow } })
  useEffect(() => {
    const el = map.getCanvasContainer(), poses = posesOf(map)
    const handlers = [map.dragPan, map.scrollZoom, map.touchZoomRotate, map.keyboard, map.boxZoom]
    const rest = { maxPitch: map.getMaxPitch() }
    const height = () => map.getContainer().clientHeight || 1
    /** the model's length, in meters; before it is drawn, TP's models at their scale */
    const span = () => poses.spans.get(latest.current.vehicle ?? '') ?? latest.current.settings.scale * 1.4
    const behind = (): Place => ({ range: BEHIND * span(), angle: 0, lift: ABOVE })
    /** Round the vehicle and over it, as far as a drag of that many pixels goes. */
    const turn = (dx: number, dy: number) => { place = { ...place, angle: place.angle + dx * ROUND, lift: Math.max(LOWEST, Math.min(HIGHEST, place.lift + dy * UP)) } }
    const closer = (by: number) => { place = { ...place, range: Math.max(NEAREST * span(), Math.min(FARTHEST * span(), place.range * by)) } }
    let place = behind()
    /**
     * A flight from a view, begun then; `moving`: it took over from one that was on its way, so it starts at speed and only
     * slows in. `far`: it may have a long way over the ground, and goes out, over and in (views.ts arc), for `ms`.
     */
    let was = mapMode(map), flight: { from: View; start: number; moving: boolean; far?: boolean; ms?: number; via?: MapMode; waits?: number; straight?: boolean; fromMode?: MapMode } | undefined
    /** the picture's width in its heights, and the most meters across its height on a long flight: the world twice over */
    const wide = () => map.getContainer().clientWidth / height()
    const most = () => (height() * 40075016.686) / (512 * 2 ** 1.5)
    /** the view last put up while the camera is driven from here; none while the map has its own */
    let shown: View | undefined, driven = false
    /** how far the middle of the free view is from the vehicle, which goes to nothing; whether it is held to it; whether a zoom is about the middle */
    let gap = { lat: 0, lng: 0, alt: 0 }, held = false, last = 0, middle = false
    /** the person took the map away from the vehicle, and has it until they bring it back; they were moving it at the last look */
    let apart = !goingWith(map).on, panning = false
    const part = (on: boolean) => {
      apart = on
      tell(map, !on)
    }
    /** where the map's middle was at the last look; a move of the person's own since */
    let put: { lat: number; lng: number } | undefined, touched = false
    /** the zoom a flight to a free view lands at, where it is not the one the map had */
    let lands: number | undefined
    // MapLibre says of a move whose it is: one by a drag, its glide on, the keys or a pan has the event that caused it
    const moved = (e: { originalEvent?: unknown }) => { if (e.originalEvent) touched = true }
    map.on('move', moved)

    /** The wheel and two fingers zoom about the middle, where the vehicle is, while the map is with it. */
    const about = (mid: boolean) => {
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
      middle = to
      about(to)
    }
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
      about((middle = held))
    }
    const viewOf = (): View => {
      const c = map.getCenter(), fov = map.getVerticalFieldOfView()
      return { lat: c.lat, lng: c.lng, alt: map.getCenterElevation(), d: distanceOf(map.getZoom(), fov, c.lat, height()), bearing: map.getBearing(), pitch: map.getPitch(), roll: map.getRoll(), fov }
    }
    /**
     * Puts a view up. The middle of MapLibre's own view, by which it chooses the ground's detail near and far, is as far along
     * the look whichever way it looks: AHEAD, or thrice the eye's height. Where the look met the ground it was there, nearer as
     * the nose went down, and the far ground and its hills came and went with the nose (and camera.ts holdDetail). At the
     * vehicle, a meter away, it drew the far hills now and then, and with MapLibre's own choice for a level look, 10 km on, no
     * ground at all. How near the picture starts is set apart from that (depthRange).
     */
    const show = (v: View) => {
      const eye = eyeOf(v), slope = v.pitch - 90
      const under = map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0
      eye.alt = Math.max(eye.alt, under + CLEAR)
      const over = Math.max(1, eye.alt - under), most = Math.max(AHEAD, over * 3)
      // the ground's detail by the camera's own height over it, whichever way it looks (camera.ts holdDetail)
      setOverGround(map, over, eye.lat)
      const reach = most
      const to = onMap(away(eye, v.bearing, Math.cos(slope * RAD) * reach))
      // with MapLibre's own start of the picture, not the last view's: see fit() (camera.ts)
      if (Math.abs(map.getVerticalFieldOfView() - v.fov) > 0.005) {
        depthRange(map, undefined)
        map.setVerticalFieldOfView(v.fov)
      }
      // the zoom of this view, for what shows it: MapLibre's own is of the place before the camera, and another (camera.ts
      // viewZoom). Before the map is moved, which those hear of
      setViewZoom(map, zoomOf(v.d, v.fov, v.lat, height()))
      map.jumpTo({ ...map.calculateCameraOptionsFromTo(new LngLat(eye.lng, eye.lat), eye.alt, new LngLat(to.lng, to.lat), eye.alt + Math.sin(slope * RAD) * reach), bearing: v.bearing, pitch: v.pitch, roll: v.roll })
      depthRange(map, { near: Math.max(0.05, Math.min(v.d * 0.15, over * 0.3)), far: Math.max(FAR, v.d * 4) })
      shown = v
    }
    /** The view a mode has of a vehicle now. `from`: where a flight to it began, whose bearing the tilted view keeps. */
    const target = (m: MapMode, p: Pose, from?: View): View => {
      const s = latest.current.settings
      if (m === 'chase') {
        return { lat: p.lat, lng: p.lng, alt: p.alt, d: place.range, bearing: p.yaw + place.angle, pitch: 90 - place.lift, roll: 0, fov: s.fov }
      }
      if (m === 'fpv') {
        // a nose a little down is said as 355 degrees
        const nose = signed(p.pitch)
        return { ...away(p, p.yaw, Math.cos(nose * RAD) * NOSE), alt: p.alt + Math.sin(nose * RAD) * NOSE, d: NOSE, bearing: p.yaw, pitch: 90 + nose, roll: signed(p.roll), fov: s.fov }
      }
      // over the vehicle, at the zoom the map had or the one it is brought back to: at its height while it goes with it, else on the ground under it
      const pitch = m === '2d' ? 0 : TILT, fov = fovFor(pitch)
      const alt = latest.current.follow ? p.alt : map.queryTerrainElevation([p.lng, p.lat]) ?? 0
      return { lat: p.lat, lng: p.lng, alt, d: distanceOf(lands ?? freeZoom(map) ?? map.getZoom(), fov, p.lat, height()), bearing: m === '2d' ? 0 : from?.bearing ?? map.getBearing(), pitch, roll: 0, fov }
    }
    /** The map has its own camera again, as the view is. */
    const land = (v: View | undefined) => {
      drive(false)
      held = latest.current.follow
      map.setCenterClampedToGround(!held)
      // the zoom is the map's own again, which is the one the flight showed last
      setViewZoom(map, undefined)
      if (v) {
        map.setVerticalFieldOfView(v.fov)
        map.jumpTo({ center: [v.lng, v.lat], elevation: v.alt, zoom: zoomOf(v.d, v.fov, v.lat, height()), bearing: v.bearing, pitch: v.pitch, roll: 0 })
      }
      about((middle = held))
      fit(map)
      gap = { lat: 0, lng: 0, alt: 0 }
      // a flight ends at the vehicle: the map is with it
      part(false)
      put = undefined
      lands = undefined
      shown = flight = undefined
    }
    /**
     * The map is its own again: its middle is on the ground, where the look meets it, and not at the vehicle's height. The
     * camera stays where it is, so that nothing is seen of it.
     */
    const release = () => {
      if (!held) return
      held = false
      try {
        const v = viewOf(), eye = eyeOf(v)
        if (v.pitch < 85) {
          let to = { lat: v.lat, lng: v.lng }, ground = map.queryTerrainElevation([to.lng, to.lat]) ?? 0
          // the ground is not level: a few steps along the look
          for (let i = 0; i < 3; i++) {
            to = onMap(away(eye, v.bearing, Math.max(0, eye.alt - ground) * Math.tan(v.pitch * RAD)))
            ground = map.queryTerrainElevation([to.lng, to.lat]) ?? 0
          }
          if (eye.alt - ground > 1) map.jumpTo({ ...map.calculateCameraOptionsFromTo(new LngLat(eye.lng, eye.lat), eye.alt, new LngLat(to.lng, to.lat), ground), bearing: v.bearing, pitch: v.pitch, roll: 0 })
        }
      } catch { /* as it is */ }
      map.setCenterClampedToGround(true)
      aim(false)
    }
    /**
     * The map's view at rest: the vehicle in the middle, from above, north up, at RECENTER. Always flown to, by the maintainer:
     * as a change of view is from where the camera goes with the vehicle, and from a view of the map's own, which can be far
     * from it, out, over the ground and in again, for longer the further it is. With no vehicle: from above and north up,
     * where the map is.
     */
    const back = () => {
      const p = poses.get(latest.current.vehicle), m = mapMode(map)
      part(false)
      put = undefined
      if (!p) {
        if (m !== '2d') setMapMode(map, '2d')
        return settle(map)
      }
      const from = shown ?? viewOf()
      drive(true)
      // the flight is begun here: at the next look the view is not a new one
      if (m !== '2d') setMapMode(map, '2d')
      was = '2d'
      lands = RECENTER - 1
      const far = !rigged(m)
      // as long as MapLibre's own flights are, at their speed; no shorter than a change of view, nor more than thrice that
      const ms = far ? Math.min(3 * FLIGHT, Math.max(FLIGHT, (1000 * arc(from, target('2d', p), wide(), most()).long) / 1.2)) : FLIGHT
      flight = { from, start: performance.now(), moving: flight !== undefined, far, ms }
    }
    centering.set(map, back)

    const off = poses.use((now) => {
      const m = mapMode(map), p = poses.get(latest.current.vehicle)
      const dt = last ? Math.min(1, (now - last) / 1000) : 0
      last = now
      if (m !== was) {
        lands = undefined
        // Between two free views the map tilts by itself (camera.ts); any other change is flown. One that comes while a flight is
        // on its way starts a new one from where the camera is: the old one's end has changed under it
        if (p && (rigged(m) || rigged(was) || flight)) {
          // Into the vehicle from a view of the map's own, near the ground: by way of the place behind it, where Chase is (WAIT).
          // Flown straight in, the camera arrived before the ground's finer heights did, and the ground jumped under it as they
          // came. Higher, the ground is far below the look and does not, and it is flown straight in (by the maintainer)
          const low = p.alt - (map.queryTerrainElevation([p.lng, p.lat]) ?? 0) < SWOOP_UNDER
          const swoop = m === 'fpv' && !rigged(was) && low
          if (swoop) place = behind()
          // Chase to FPV and back: the eye goes straight there (views.ts straight), from the view it leaves as it goes on with the
          // vehicle. From where that view was when it left, the camera stood still as the vehicle flew on, and sprang after it
          const between = rigged(m) && rigged(was)
          flight = { from: shown ?? viewOf(), start: now, moving: flight !== undefined, ...(swoop && { via: 'chase' as const, ms: TO }), ...(between && { straight: true }), ...(between && !flight && { fromMode: was }) }
          setInside(map, false)
          drive(true)
        }
        if (m === 'chase') place = behind()
        // behind the vehicle and from it the camera is with it
        if (p && rigged(m)) part(false)
        was = m
      }
      // the vehicle is gone: the map is left where it is, and is its own. The next one has it again
      if (!p) {
        setInside(map, false)
        if (driven) land(undefined)
        else if (!rigged(m)) release()
        part(false)
        put = undefined
        return
      }
      if (flight) {
        const k = Math.min(1, (now - flight.start) / (flight.ms ?? FLIGHT)), by = flight.moving ? 1 - (1 - k) ** 3 : flight.via ? early(k) : ease(k)
        // behind the vehicle until the ground there has come in, and then into it
        if (flight.waits !== undefined) {
          show(target(flight.via ?? m, p))
          const waited = now - flight.waits
          if (waited < WAIT && !map.areTilesLoaded()) return
          flight = { from: shown ?? viewOf(), start: now, moving: false, ms: INTO, straight: true, fromMode: 'chase' }
          return
        }
        const from = flight.fromMode ? target(flight.fromMode, p) : flight.from, to = target(flight.via ?? m, p, from)
        const v = flight.far ? arc(from, to, wide(), most()).at(by) : flight.straight ? straight(from, to, by) : blend(from, to, by)
        show(v)
        if (m === 'fpv' && !flight.via) setInside(map, now - flight.start >= (flight.ms ?? FLIGHT) - HUD_FADE)
        if (k < 1) return
        if (flight.via) {
          flight = { ...flight, waits: now }
          return
        }
        flight = undefined
        if (!rigged(m)) land(v)
        return
      }
      setInside(map, m === 'fpv')
      if (rigged(m)) return show(target(m, p))
      // A free view. While the vehicle is not to move it, a finger's ring being open, it is the map's own
      if (!latest.current.follow) {
        release()
        put = undefined
        return
      }
      const c = map.getCenter(), at = { lat: c.lat - p.lat, lng: c.lng - p.lng, alt: map.getCenterElevation() - p.alt }
      // The map goes with the vehicle, which is in its middle, at its height. Moved, by a drag, its glide on, the keys or a
      // pan, or by something that shows another place, it goes where it is taken. While the vehicle is still near the middle
      // (RING) the map comes back to it as soon as it is let go; once it is further, the person went to look at another place
      // and the map is theirs, until they move it back so that the vehicle is as near the middle again and let go, or the
      // button brings it back (back). A turn, a tilt or a zoom moves nothing and changes nothing of that: while the map is
      // with the vehicle a zoom is about it, and else about the pointer
      const elsewhere = put !== undefined && (Math.abs(c.lat - put.lat) > 1e-9 || Math.abs(c.lng - put.lng) > 1e-9)
      // the middle of a map of its own is on the ground, and shifts with the heights that come in: there only the person's moves count
      const taken = map.dragPan.isActive() || (elsewhere && (held || touched))
      touched = false
      // how far from the middle the vehicle is by now, in the screen's pixels: near it or not
      const near = across(at, p.lat, map.getZoom()) <= RING * Math.min(map.getContainer().clientWidth, height())
      // a move of the person's that is no zoom has just ended
      const pans = taken && !map.isZooming(), ended = panning && !taken
      panning = pans
      if (taken && !apart) {
        if (!near) part(true)
        else {
          put = { lat: c.lat, lng: c.lng }
          if (held) gap = at
          return
        }
      }
      if (apart) {
        if (ended && near) part(false)
        else {
          release()
          const stays = map.getCenter()
          put = { lat: stays.lat, lng: stays.lng }
          return
        }
      }
      if (!held) {
        held = true
        map.setCenterClampedToGround(false)
        gap = at
      }
      aim(true)
      const keeps = Math.exp(-dt / CLOSES)
      gap = { lat: gap.lat * keeps, lng: gap.lng * keeps, alt: gap.alt * keeps }
      // from more than a few screens away it is there at once: a first fix far from where the map was left is not flown to
      if (across(gap, p.lat, map.getZoom()) > 3 * Math.max(map.getContainer().clientWidth, height()) || (Math.hypot(gap.lat, gap.lng) < 1e-8 && Math.abs(gap.alt) < 0.02)) gap = { lat: 0, lng: 0, alt: 0 }
      if (Math.abs(gap.lat - at.lat) > 1e-9 || Math.abs(gap.lng - at.lng) > 1e-9 || Math.abs(gap.alt - at.alt) > 0.01) map.jumpTo({ center: [p.lng + gap.lng, p.lat + gap.lat], elevation: p.alt + gap.alt })
      // where it is now, as the map has it: what is elsewhere at the next look was moved by another
      const here = map.getCenter()
      put = { lat: here.lat, lng: here.lng }
    })

    // Chase: a drag with the left or the middle button, or with a finger, goes round the vehicle, the wheel comes closer; on a trackpad two fingers go round it and a pinch comes closer, as they turn and zoom
    // the free views, and so does a pinch of two fingers on a screen
    const fingers = new Map<number, { x: number; y: number }>()
    /** how far apart the first two are, in pixels */
    const spread = (): number => {
      const [a, b] = [...fingers.values()]
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    }
    const chasing = (e: Event) => mapMode(map) === 'chase' && e.target instanceof HTMLCanvasElement
    const down = (e: PointerEvent) => {
      if ((e.button !== 0 && e.button !== 1) || !chasing(e)) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    }
    const move = (e: PointerEvent) => {
      const from = fingers.get(e.pointerId)
      if (!from) return
      const before = spread()
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      // two of them: nearer as they part, and further as they close
      if (fingers.size > 1) {
        const now = spread()
        if (before > 0 && now > 0) closer(before / now)
        return
      }
      turn(e.clientX - from.x, e.clientY - from.y)
    }
    const up = (e: PointerEvent) => { fingers.delete(e.pointerId) }
    const wheel = (e: WheelEvent) => {
      if (!chasing(e)) return
      e.preventDefault()
      // a pinch says it is the wheel with Ctrl held, and by a few pixels
      if (e.ctrlKey || e.metaKey) return closer(Math.exp(e.deltaY * 0.01))
      // the fingers' own way is the other than the scroll's
      if (!fromWheel(e) && readSetting(TRACKPAD, true)) return turn(-e.deltaX * FINGERS, -e.deltaY * FINGERS)
      closer(NOTCH_BY ** (e.deltaY / NOTCH))
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    return () => {
      off()
      map.off('move', moved)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      centering.delete(map)
      // the map is gone when the screen is
      try {
        if (driven) land(undefined)
        map.setCenterClampedToGround(true)
        about(false)
      } catch { /* gone */ }
    }
  }, [map])
  return null
}

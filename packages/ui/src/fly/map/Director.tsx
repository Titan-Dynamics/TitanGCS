import { useEffect, useRef } from 'react'
import { LngLat, type Map as GlMap } from 'maplibre-gl'
import type { VehicleKey } from '@tgcs/core/api/link.ts'
import { deepest, depthRange, fit, fovFor, freeZoom, fromWheel, haltGlide, inSight, mapMode, setDriven, setMapMode, settle, setViewZoom, TILT, TRACKPAD, type MapMode } from '../../map/camera.ts'
import { useMap } from '../../map/MapView.tsx'
import { posesOf, type Pose } from '../../map/poses.ts'
import { arc, away, blend, distanceOf, ease, eyeOf, onMap, zoomOf, type View } from '../../map/views.ts'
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
const RECENTER = 15
/** a map that was moved rests where it was left this long before it goes back to the vehicle, in ms */
const REST = 2000
/** how many of the screen's pixels a way over the ground is at a zoom */
const across = (by: { lat: number; lng: number }, lat: number, zoom: number): number => (Math.hypot(by.lat, by.lng * Math.cos(lat * RAD)) * 111_320 * 512 * 2 ** zoom) / (40075016.686 * Math.cos(lat * RAD))
const centering = new WeakMap<GlMap, () => void>()
/** Brings a FLY map back to its vehicle, from above and north up: its view at rest. */
export const recenter = (map: GlMap): void => centering.get(map)?.()
const rigged = (m: MapMode): boolean => m === 'chase' || m === 'fpv'
/** an angle as -180 to 180 degrees */
const signed = (deg: number): number => ((((deg + 180) % 360) + 360) % 360) - 180

/**
 * The map's camera in FLY. It goes with the vehicle in Chase, where a drag goes round it, the wheel comes closer and a double
 * click puts it behind again, and in FPV, rolled and pitched as the vehicle is (TP Scene/VehicleTracker.cs CameraRig,
 * Map3D.Input.cs). By the maintainer Chase starts at the same place behind the vehicle every time, by the model's size: TP
 * keeps the place it was left at in its Camera Dist and Camera Height. Between any of those and the free views it flies, the
 * view going over from the one into the other. And the free views keep the vehicle itself in the middle, at its height: the
 * map can be moved away, and comes back a while after it is let go (REST), unless the vehicle was out of sight then, when the
 * map stays the person's. A button brings it back from anywhere (recenter). By the maintainer (F-116): TP's map follows the
 * vehicle while its Follow button is on, which a drag turns off (FlightData.cs SetFollow, MainMap_MouseMove).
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
    let was = mapMode(map), flight: { from: View; start: number; moving: boolean; far?: boolean; ms?: number } | undefined
    /** the picture's width in its heights, and the most meters across its height on a long flight: the world twice over */
    const wide = () => map.getContainer().clientWidth / height()
    const most = () => (height() * 40075016.686) / (512 * 2 ** 1.5)
    /** the view last put up while the camera is driven from here; none while the map has its own */
    let shown: View | undefined, driven = false
    /** how far the middle of the free view is from the vehicle, which goes to nothing; whether it is held to it; whether a zoom is about the middle */
    let gap = { lat: 0, lng: 0, alt: 0 }, held = false, last = 0, middle = false
    /**
     * The person took the map to where the vehicle is out of sight, and has it until they bring it back; until when a map that
     * was moved rests where it was left; whether the vehicle was in sight when it was last moved, until that is acted on.
     */
    let apart = false, resting = 0, seen: boolean | undefined
    /** where the map's middle was at the last look; a move of the person's own since */
    let put: { lat: number; lng: number } | undefined, touched = false
    /** the zoom a flight to a free view lands at, where it is not the one the map had */
    let lands: number | undefined
    // MapLibre says of a move whose it is: one by a drag, its glide on, the keys or a pan has the event that caused it
    const moved = (e: { originalEvent?: unknown }) => { if (e.originalEvent) touched = true }
    map.on('move', moved)

    /** The wheel and two fingers zoom about the middle, where the vehicle is, while the map is with it (F-60). */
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
     * Puts a view up. The middle of MapLibre's own view, by which it chooses the ground's detail near and far, is where the
     * look meets the ground, and no further than AHEAD or thrice the eye's height for a look that never does: at the vehicle, a
     * meter away, it drew the far hills now and then, and with its own choice for a level look, 10 km on, no ground at all. How
     * near the picture starts is set apart from that (depthRange).
     */
    const show = (v: View) => {
      const eye = eyeOf(v), slope = v.pitch - 90
      const under = map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0
      eye.alt = Math.max(eye.alt, under + CLEAR)
      const over = Math.max(1, eye.alt - under), most = Math.max(AHEAD, over * 3)
      const reach = slope < -0.5 ? Math.min(most, over / Math.sin(-slope * RAD)) : most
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
      // a flight ends at the vehicle: nothing rests, and the map is with it
      apart = false
      seen = undefined
      resting = 0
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
      apart = false
      seen = undefined
      resting = 0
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
          flight = { from: shown ?? viewOf(), start: now, moving: flight !== undefined }
          drive(true)
        }
        if (m === 'chase') place = behind()
        was = m
      }
      // the vehicle is gone: the map is left where it is, and is its own. The next one has it again
      if (!p) {
        if (driven) land(undefined)
        else if (!rigged(m)) release()
        apart = false
        seen = undefined
        resting = 0
        put = undefined
        return
      }
      if (flight) {
        const k = Math.min(1, (now - flight.start) / (flight.ms ?? FLIGHT)), by = flight.moving ? 1 - (1 - k) ** 3 : ease(k)
        const to = target(m, p, flight.from)
        const v = flight.far ? arc(flight.from, to, wide(), most()).at(by) : blend(flight.from, to, by)
        show(v)
        if (k < 1) return
        flight = undefined
        if (!rigged(m)) land(v)
        return
      }
      if (rigged(m)) return show(target(m, p))
      // A free view. While the vehicle is not to move it, a finger's ring being open, it is the map's own
      if (!latest.current.follow) {
        release()
        put = undefined
        return
      }
      const c = map.getCenter(), at = { lat: c.lat - p.lat, lng: c.lng - p.lng, alt: map.getCenterElevation() - p.alt }
      // The map goes with the vehicle, which is in its middle, at its height. Moved, by a drag, its glide on, the keys or a
      // pan, or by something that shows another place, it goes where it is taken, and rests there for a while once it is let go,
      // the vehicle going on (REST); moved again in that while, or on its way back, it rests anew from then. Then it comes
      // back, if the vehicle was in sight when it was last moved. If not, the person went to look at another place, and the map
      // is theirs: until they move it so that the vehicle is in sight again, or press the button that brings it back (back).
      // A turn or a tilt moves nothing, and neither does a zoom about the vehicle: they start no rest. A zoom while the map is
      // not at the vehicle is about the pointer, and is a move as any other
      const zooming = map.isZooming()
      const elsewhere = put !== undefined && (Math.abs(c.lat - put.lat) > 1e-9 || Math.abs(c.lng - put.lng) > 1e-9)
      // the middle of a map of its own is on the ground, and shifts with the heights that come in: there only the person's moves count
      const taken = map.dragPan.isActive() || (elsewhere && (held || touched))
      touched = false
      if (taken || (zooming && (apart || now < resting))) {
        resting = now + REST
        seen = inSight(map, p)
        aim(false)
      }
      if (taken || zooming || now < resting) {
        put = { lat: c.lat, lng: c.lng }
        if (held) gap = at
        return
      }
      if (seen !== undefined) {
        apart = !seen
        seen = undefined
      }
      if (apart) {
        release()
        const stays = map.getCenter()
        put = { lat: stays.lat, lng: stays.lng }
        return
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

    // Chase: a drag with the left or the middle button goes round the vehicle, the wheel comes closer, a double click goes behind
    // it again; on a trackpad two fingers go round it and a pinch comes closer, as they turn and zoom the free views
    let from: { x: number; y: number } | undefined
    const chasing = (e: Event) => mapMode(map) === 'chase' && e.target instanceof HTMLCanvasElement
    const down = (e: PointerEvent) => {
      if ((e.button !== 0 && e.button !== 1) || !chasing(e)) return
      e.preventDefault()
      el.setPointerCapture(e.pointerId)
      from = { x: e.clientX, y: e.clientY }
    }
    const move = (e: PointerEvent) => {
      if (!from) return
      turn(e.clientX - from.x, e.clientY - from.y)
      from = { x: e.clientX, y: e.clientY }
    }
    const up = () => { from = undefined }
    const wheel = (e: WheelEvent) => {
      if (!chasing(e)) return
      e.preventDefault()
      // a pinch says it is the wheel with Ctrl held, and by a few pixels
      if (e.ctrlKey || e.metaKey) return closer(Math.exp(e.deltaY * 0.01))
      // the fingers' own way is the other than the scroll's
      if (!fromWheel(e) && readSetting(TRACKPAD, true)) return turn(-e.deltaX * FINGERS, -e.deltaY * FINGERS)
      closer(NOTCH_BY ** (e.deltaY / NOTCH))
    }
    const again = (e: Event) => { if (chasing(e)) place = behind() }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('dblclick', again)
    return () => {
      off()
      map.off('move', moved)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('dblclick', again)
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

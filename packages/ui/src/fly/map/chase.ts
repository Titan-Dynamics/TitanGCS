/**
 * Chase's place behind the vehicle, and the ways a person moves it round the vehicle and nearer (TP Scene/VehicleTracker.cs
 * CameraRig, Map3D.Input.cs).
 */
import type { Map as GlMap } from 'maplibre-gl'
import { DEG } from '@tgcs/core/util/math.ts'
import { fromWheel, TRACKPAD } from '../../map/camera.ts'
import { mapMode } from '../../map/view-mode.ts'
import { readSetting } from '../../stores/index.ts'
import { CLEAR } from './show.ts'

/** The wheel's notch, in pixels, and how far a press goes that is still a click, as MapLibre has it (clickTolerance) */
const NOTCH = 100, CLICK = 3
/**
 * Chase starts behind the vehicle, by the maintainer: so near that the model is this much as long as the picture is high,
 * or this much of its width where that is less, and this many degrees above it. The two to change for nearer or further.
 */
const OF_HEIGHT = 0.4, OF_WIDTH = 0.32, ABOVE = 5.7
/** how high the picture is at a camera 1 away, which sees 60 degrees */
const HIGH = 2 * Math.tan(30 * DEG)
/**
 * The wheel brings the camera as near and takes it as far as these, in the model's lengths, a tenth of the way with each notch.
 * A drag turns it about the vehicle by these degrees for a pixel, round it and up; two fingers by theirs.
 */
const NEAREST = 0.8, FARTHEST = 60, NOTCH_BY = 1.1, ROUND = 0.4, UP = 0.3, FINGERS = 0.7
/** how low under the vehicle and how high over it the chase camera goes, in degrees */
const LOWEST = -25, HIGHEST = 85
/** how high over the ground it stays: show.ts CLEAR, or this much of its distance where that is more */
const OVER = 0.12
/** How far from the vehicle Chase starts, in meters. `span`: the model's length; `tall`: how high the picture is for its width. */
export const chaseRest = (span: number, tall: number): number => (Math.max(1 / OF_HEIGHT, tall / OF_WIDTH) * span) / HIGH
/** Where the chase camera is from the vehicle: how far, how far round from behind it, and how high, in degrees. */
export interface Place { range: number; angle: number; lift: number }

/**
 * Chase's place, which starts behind the vehicle. `span`: the model's length, in meters, which its distances are by; `tall`: how
 * high the picture is for its width.
 */
export function chaseOf(span: () => number, tall: () => number) {
  // how far, in the model's lengths: before the model is there its length is a guess, and it is as far behind the real one after
  const behind = (): Place => ({ range: chaseRest(1, tall()), angle: 0, lift: ABOVE })
  let place = behind(), least = LOWEST
  const range = () => place.range * span()
  /** as it is shown: over the ground, whatever it was put at */
  const lift = () => Math.max(least, place.lift)
  return {
    get place(): Place { return { ...place, range: range(), lift: lift() } },
    /**
     * Keeps it over the ground under it, which is so many meters over the vehicle (under it: less than 0): it goes higher round
     * the vehicle, which stays in the middle. As the vehicle climbs it comes back down to where it was put.
     */
    ground: (over: number): void => { least = Math.max(LOWEST, Math.min(HIGHEST, Math.asin(Math.max(-1, Math.min(1, (over + Math.max(CLEAR, OVER * range())) / range()))) / DEG)) },
    /** Behind the vehicle again, where Chase starts. */
    reset: (): void => { place = behind() },
    /** Round the vehicle and over it, as far as a drag of that many pixels goes. */
    turn: (dx: number, dy: number): void => { place = { ...place, angle: place.angle + dx * ROUND, lift: dy ? Math.max(LOWEST, Math.min(HIGHEST, lift() + dy * UP)) : place.lift } },
    /** Nearer by that much, or further: from NEAREST to FARTHEST of the model's lengths. */
    closer: (by: number): void => { place = { ...place, range: Math.max(NEAREST, Math.min(FARTHEST, place.range * by)) } },
  }
}
export type Chase = ReturnType<typeof chaseOf>

/**
 * Chase: a drag with any button of the mouse (right-button.ts), or with a finger, goes round the vehicle, the wheel comes closer; on a
 * trackpad two fingers go round it and a pinch comes closer, as they turn and zoom the free views, and so does a pinch of two
 * fingers on a screen. A press that is no drag stays the map's: it opens its menu and selects what is under it, as in the
 * other views.
 */
export function chaseControls(map: GlMap, chase: Chase): () => void {
  const el = map.getCanvasContainer()
  const fingers = new Map<number, { x: number; y: number }>()
  /** the press has gone further than a click does */
  let dragged = false
  /** how far apart the first two are, in pixels */
  const spread = (): number => {
    const [a, b] = [...fingers.values()]
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
  const chasing = (e: Event) => mapMode(map) === 'chase' && e.target instanceof HTMLCanvasElement
  const down = (e: PointerEvent) => {
    if ((e.button !== 0 && e.button !== 1) || !chasing(e)) return
    // the browser's own scroll with the middle button. Not for the left one: the map would hear of no press, and take none for a click
    if (e.button === 1) e.preventDefault()
    // the first of them: none is left of a press whose end was not heard of
    if (e.isPrimary) {
      fingers.clear()
      dragged = false
    }
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  }
  const move = (e: PointerEvent) => {
    const from = fingers.get(e.pointerId)
    if (!from) return
    if (!dragged && fingers.size < 2 && Math.hypot(e.clientX - from.x, e.clientY - from.y) < CLICK) return
    dragged = true
    // from here on, and not with the press: a click is then of what holds the pointer, and not of what is under it
    if (!el.hasPointerCapture(e.pointerId)) el.setPointerCapture(e.pointerId)
    const before = spread()
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // two of them: nearer as they part, and further as they close
    if (fingers.size > 1) {
      const now = spread()
      if (before > 0 && now > 0) chase.closer(before / now)
      return
    }
    chase.turn(e.clientX - from.x, e.clientY - from.y)
  }
  const up = (e: PointerEvent) => { fingers.delete(e.pointerId) }
  const wheel = (e: WheelEvent) => {
    if (!chasing(e)) return
    e.preventDefault()
    // a pinch says it is the wheel with Ctrl held, and by a few pixels
    if (e.ctrlKey || e.metaKey) return chase.closer(Math.exp(e.deltaY * 0.01))
    // the fingers' own way is the other than the scroll's
    if (!fromWheel(e) && readSetting(TRACKPAD, true)) return chase.turn(-e.deltaX * FINGERS, -e.deltaY * FINGERS)
    chase.closer(NOTCH_BY ** (e.deltaY / NOTCH))
  }
  el.addEventListener('pointerdown', down)
  el.addEventListener('pointermove', move)
  el.addEventListener('pointerup', up)
  el.addEventListener('pointercancel', up)
  el.addEventListener('wheel', wheel, { passive: false })
  return () => {
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('pointermove', move)
    el.removeEventListener('pointerup', up)
    el.removeEventListener('pointercancel', up)
    el.removeEventListener('wheel', wheel)
  }
}

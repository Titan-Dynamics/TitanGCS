/**
 * Where each vehicle is for what the map draws in 3D, eased as TP's 3D map eases it (Scene/VehicleTracker.cs). One for a map:
 * the models and the camera that goes with a vehicle read the same place, worked out once a frame, so that neither trembles
 * against the other.
 */
import type { Map as GlMap } from 'maplibre-gl'
import type { SceneVehicle } from '@tgcs/core/api/map3d.ts'
import { WorldFrame } from '@tgcs/core/map3d/frame.ts'
import { modelFor, type ModelName } from '@tgcs/core/map3d/model.ts'
import { VehicleTracker } from '@tgcs/core/map3d/tracker.ts'
import { flatDistance, isPlaced, onEarth, type LatLngAlt } from '@tgcs/core/mission/geodesy.ts'
import { angleDiff, clamp, DEG } from '@tgcs/core/util/math.ts'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { fastRef, readField, readParam, readSetting } from '../stores/index.ts'
import { groundOf } from './heights.ts'
import { isLimited, SEEN_PX } from './quality.ts'
import { frameLoop, mapSight, type FrameLoop } from './sight.ts'
import { drawnOn, type Flown } from './track-math.ts'
import { useLinks, useVehicles } from '../stores/vehicles.ts'

export interface Pose {
  key: string
  lat: number
  lng: number
  /** meters above sea level, never under the ground that is drawn */
  alt: number
  roll: number
  pitch: number
  yaw: number
  /** to its waypoint, to its target, and its course over the ground, in degrees, eased as its heading is */
  bearing: number
  target: number
  course: number
  /** the turn it is in, eased too: degrees in the next 100 m, right more than 0 */
  turn: number
  /** the model's own turns: other than the above for a tailsitter only */
  model: { roll: number; pitch: number; yaw: number; noseUp: number }
  name: ModelName
}
/** `way`: where it was drawn while it was armed, `alt` above home */
interface View { tracker: VehicleTracker; way: Flown[]; place: string; at: number; pose: Pose | undefined }

/**
 * What a vehicle's heights above home count from, above sea level: the ground at home, as TP's 3D map has it
 * (Map3D.Vehicles.cs), or what the vehicle itself says until that is known.
 */
export function baseOf(key: string): number {
  const f = fastRef(key).current
  const home = readField<LatLngAlt>('HomeLocation', key)
  const reference = home && (home.lat !== 0 || home.lng !== 0) ? groundOf(home) : undefined
  return reference === undefined ? (f ? f.altasl - f.alt : 0) : reference + (readField('altoffsethome', key) ?? 0)
}

/** The turn a bank makes at a speed, as degrees in 100 m: how much of a circle, and not its radius, which has no end as the wings are level (core state/current-state.ts radius). */
export function turnOf(groundspeed: number, roll: number): number {
  if (groundspeed <= 1) return 0
  return clamp((100 * 9.80665 * Math.tan(roll * DEG)) / groundspeed ** 2 / DEG, -360, 360)
}

/** the least a vehicle or one of its lines turns on a flat map, in degrees */
const SEEN_TURN = 0.25
const lines = ['yaw', 'bearing', 'target', 'course'] as const
/** Whether the one is as good as the other on a flat map at `zoom`, which shows neither its height nor how it banks. */
export function looksAs(a: Pose, b: Pose, zoom: number): boolean {
  const seen = SEEN_PX * metersPerPixel(a.lat, zoom)
  // the turn it is in is drawn over the next 100 m (models/lines.ts): the end of that goes aside by half of what is turned on the way
  return a.name === b.name && flatDistance(a, b) < seen && Math.abs(a.turn - b.turn) * DEG * 50 < seen && lines.every((k) => Math.abs(angleDiff(a[k], b[k])) < SEEN_TURN)
}

export class Poses {
  readonly #map: GlMap
  readonly #frame = new WorldFrame()
  readonly #views = new Map<string, View>()
  readonly #heard = new Set<(now: number) => void>()
  #users = 0
  #drawn = ''
  #loop: FrameLoop | undefined
  scenes: readonly SceneVehicle[] = []
  /** how long each vehicle's model is at its longest, in meters, once it is drawn: the chase camera's distance is by it */
  readonly spans = new Map<string, number>()
  /** how far each model's middle is over its lowest part, in meters: how high it is when it stands on the ground */
  readonly stands = new Map<string, number>()

  constructor(map: GlMap) {
    this.#map = map
  }
  /** how many times the scene's origin has moved */
  get moves(): number { return this.#frame.version }
  way(key: string): readonly Flown[] {
    return this.#views.get(key)?.way ?? []
  }
  get(key: string | undefined): Pose | undefined {
    return key === undefined ? undefined : this.#views.get(key)?.pose
  }
  all(): Pose[] {
    return [...this.#views.values()].flatMap((v) => (v.pose ? [v.pose] : []))
  }
  /**
   * Runs while someone uses it, and its map is on the screen (sight.ts): out of sight nothing of it is worked out, nor is
   * anything that goes with it moved or drawn. `each`: called every frame once the places are worked out.
   */
  use(each?: (now: number) => void): () => void {
    if (each) this.#heard.add(each)
    if (this.#users++ === 0) this.#loop = frameLoop(mapSight(this.#map), this.#tick)
    return () => {
      if (each) this.#heard.delete(each)
      if (--this.#users === 0) {
        this.#loop?.stop()
        this.#loop = undefined
      }
    }
  }
  #tick = (_frame: number, back: boolean): void => {
    const now = performance.now()
    // Back in sight: each vehicle is where it is now, and not eased there from where it was when its screen was left, with the
    // camera that goes with it
    if (back) for (const view of this.#views.values()) { view.tracker.reset(); view.way.length = 0 }
    this.#update(now)
    for (const each of this.#heard) each(now)
    // the models are in the map's own picture, which is drawn again as one of them has moved; those of a flat map are over it
    if (isLimited()) return
    const now3 = this.all().map((p) => `${p.lat.toFixed(7)} ${p.lng.toFixed(7)} ${p.alt.toFixed(1)} ${p.yaw.toFixed(1)} ${p.roll.toFixed(1)} ${p.pitch.toFixed(1)}`).join()
    if (now3 !== this.#drawn) {
      this.#drawn = now3
      this.#map.triggerRepaint()
    }
  }
  #known(key: string): boolean {
    const f = fastRef(key).current
    if (!f || !isPlaced(f)) return false
    return this.scenes.find((s) => s.key === key)?.known ?? true
  }
  #position(key: string): LatLngAlt {
    const f = fastRef(key).current!
    return { lat: f.lat, lng: f.lng, alt: f.alt }
  }
  #update(now: number): void {
    const { vehicles, selected } = useVehicles.getState()
    const { links } = useLinks.getState()
    for (const key of this.#views.keys()) if (!vehicles[key] || !this.#known(key)) this.#views.delete(key)
    for (const v of Object.values(vehicles)) {
      if (v.canNode || this.#views.has(v.key) || !['open', 'playback'].includes(links[v.linkId]?.state ?? '') || !this.#known(v.key)) continue
      this.#views.set(v.key, { tracker: new VehicleTracker(), way: [], place: '', at: 0, pose: undefined })
    }
    const first = fastRef(selected ?? [...this.#views.keys()][0] ?? '').current
    if (first) this.#frame.update(first.lat, first.lng)
    const smooth = readSetting('map3d_smooth_movement', true)
    for (const [key, view] of this.#views) {
      const f = fastRef(key).current!
      const place = `${f.lat} ${f.lng} ${f.alt}`
      // the vehicle's clock and a log's are others than this one, so a fix is as old as the last change seen here
      if (view.place !== place) Object.assign(view, { place, at: now })
      // heights are over home on the way, or the vehicle would climb there as home's own height comes in
      const base = baseOf(key), ground = (this.#map.queryTerrainElevation([f.lng, f.lat]) ?? 0) - base
      const scene = this.scenes.find((s) => s.key === key)
      const t = view.tracker, armed = readField<boolean>('armed', key) === true
      t.update(this.#frame, {
        position: this.#position(key), time: view.at, velocity: { x: f.vx, y: f.vy, z: f.vz },
        roll: f.roll, pitch: f.pitch, yaw: f.yaw, navBearing: f.nav_bearing, gpsHeading: f.groundcourse,
        targetBearing: f.target_bearing, turn: turnOf(f.groundspeed, f.roll), armed,
      }, ground + (this.stands.get(key) ?? 0), smooth, now, scene?.tailsitter)
      const at = this.#frame.toLatLng(t.x, t.y)
      // a speed that is noise carries it off the Earth: it stays as it was, and starts again from the next fix
      if (!onEarth(at) || !Number.isFinite(base + t.z)) {
        t.reset()
        continue
      }
      if (!smooth) view.way.length = 0
      else if (armed) drawnOn(view.way, { lat: at.lat, lng: at.lng, alt: t.z, time: now })
      const pose: Pose = {
        key, lat: at.lat, lng: at.lng, alt: base + t.z, roll: t.roll, pitch: t.pitch, yaw: t.yaw, bearing: t.navBearing, target: t.targetBearing, course: t.gpsHeading, turn: t.turn, model: { ...t.model },
        name: scene?.model ?? modelFor(vehicles[key]!.type, readParam('Q_ENABLE', key)?.value === 1),
      }
      // on a flat map it is where it was until more can be seen of it: all that goes with it, the map too, is drawn again for each step
      if (!view.pose || !isLimited() || !looksAs(view.pose, pose, this.#map.getZoom())) view.pose = pose
    }
  }
}

const made = new WeakMap<GlMap, Poses>()
export function posesOf(map: GlMap): Poses {
  let p = made.get(map)
  if (!p) made.set(map, (p = new Poses(map)))
  return p
}

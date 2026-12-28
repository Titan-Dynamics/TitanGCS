/**
 * The vehicles as models at their height (ModelLayer.tsx), in a picture of their own over the map's markers: a model for each
 * type or the person's own STL file, the selected vehicle in the chosen color, the others half transparent. TP
 * Map3D.Vehicles.cs, VehicleOverlay.DrawModel.
 */
import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { Mesh, Scene, WebGLRenderer, type BufferGeometry, type Camera, type Matrix3, type Matrix4, type RawShaderMaterial, type Vector4 } from 'three'
import { multiply, type Mat4 } from '@tgcs/core/map3d/matrix.ts'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import { readColor } from '@tgcs/core/theme/color.ts'
import { toast } from '../../components/index.ts'
import { MapSources, modelUrl } from '../../map3d/sources.ts'
import { isTouch } from '../../stores/form.ts'
import { desktop, readSetting } from '../../stores/index.ts'
import { cameraEye } from '../eye.ts'
import type { ModelOptions } from '../ModelLayer.tsx'
import { posesOf, type Pose } from '../poses.ts'
import { pixels, rot } from './math.ts'
import { vehicleDepthMaterial, vehicleMaterial } from './shaders.ts'

const RAD = Math.PI / 180
/** the least a vehicle's model is on the screen, in pixels: what it is from above and from far, its own size taking over near it */
export const LEAST = 88
/** the same on this device: three quarters of it on a phone and a tablet, whose maps are small */
export const leastNow = (): number => (isTouch() ? LEAST * 0.75 : LEAST)
/** The model's own axes to east, north and up: turned nose up, rolled, pitched and turned to its heading. TP VehicleOverlay.DrawModel. */
const turned = ({ roll, pitch, yaw, noseUp }: Pose['model']): Mat4 => [rot('z', -yaw), rot('x', pitch), rot('y', roll), rot('x', noseUp)].reduce(multiply)

let sources: MapSources | undefined

interface Drawn { lat: number; lng: number; alt: number; turn: Mat4; geometry: BufferGeometry; color: readonly number[]; opacity: number; /** to a meter of the model's own, and the least it is on the screen */ k: number; least: number }

/** The vehicles' models, in a picture of their own over the map's markers. */
export class Vehicles {
  readonly #map: GlMap
  /** the vehicles, which have a picture of their own over the map's markers */
  readonly #vehicles = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #over: HTMLCanvasElement
  #above: WebGLRenderer | undefined
  readonly #pool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** the depth of each faded one, drawn first with no color: only its nearest surface is then faded, and not every face inside it */
  readonly #depths: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #geometries = new Map<string, BufferGeometry | 'loading'>()
  #gone = false

  /** `over`: a canvas over the map and its markers, as large as the map */
  constructor(map: GlMap, over: HTMLCanvasElement) {
    this.#map = map
    this.#over = over
  }
  dispose(): void {
    this.#gone = true
    this.#above?.dispose()
    this.#above?.forceContextLoss()
    for (const g of new Set(this.#geometries.values())) if (g !== 'loading') g.dispose()
    for (const m of this.#pool) m.material.dispose()
  }
  #geometry(name: ModelName, options: ModelOptions): BufferGeometry | undefined {
    const { stlPath } = options
    const key = stlPath ? `file:${stlPath}` : name
    const have = this.#geometries.get(key)
    if (have) return have === 'loading' ? undefined : have
    this.#geometries.set(key, 'loading')
    sources ??= new MapSources()
    const from = sources
    const load = stlPath ? desktop.call('file.read', { path: stlPath }).then(({ data }) => from.model({ data })) : from.model({ url: modelUrl(name) })
    const keep = (g: BufferGeometry) => {
      if (this.#gone) return g.dispose()
      g.computeBoundingBox()
      this.#geometries.set(key, g)
      this.#map.triggerRepaint()
    }
    load.then(keep, (e: unknown) => {
      if (this.#gone) return
      toast({ key: 'map3d-model', title: 'The 3D model could not be loaded', text: e instanceof Error ? e.message : String(e), tone: 'caution' })
      // TP goes on with the type's own when the file can't be used
      if (stlPath) void from.model({ url: modelUrl(name) }).then(keep)
    })
    return undefined
  }
  #mesh(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#pool[i]
    if (!m) {
      const material = vehicleMaterial()
      m = this.#pool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, material), { matrixAutoUpdate: false, frustumCulled: false })
    }
    return m
  }
  #depth(i: number, of: Mesh<BufferGeometry, RawShaderMaterial>): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#depths[i]
    if (!m) {
      const material = vehicleDepthMaterial(of.material)
      m = this.#depths[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, material), { matrixAutoUpdate: false, frustumCulled: false })
    }
    return m
  }
  /** The vehicles, the selected one last and so over the others, then the aircraft around. */
  #list(options: ModelOptions): Drawn[] {
    const poses = posesOf(this.#map)
    const { scale, selected, hide } = options
    const color = (readColor(options.color) ?? [255, 0, 0]).map((v) => v / 255)
    const out: Drawn[] = []
    // TP's InactiveDisplayStyle: the others as the selected one, at half opacity, or not there
    const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
    for (const p of poses.all().sort((a, b) => Number(a.key === selected) - Number(b.key === selected))) {
      const own = p.key === selected
      if (!own && others === 'Hidden') continue
      const geometry = this.#geometry(p.name, options)
      if (!geometry) continue
      const box = geometry.boundingBox!
      const span = (Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) * scale) / 1000
      poses.spans.set(p.key, span)
      // The one that is looked from would be all around the eye: it goes as the camera comes to it, whole from three of its
      // lengths away and gone within one, and comes back the same way. By the maintainer twice as far as it was: it was
      // still there with the camera at its tail
      let seen = 1
      if (p.key === hide) {
        const eye = cameraEye(this.#map)
        const far = Math.hypot((p.lat - eye.lat) * 111_320, (p.lng - eye.lng) * 111_320 * Math.cos(p.lat * RAD), p.alt - eye.alt)
        seen = Math.min(1, Math.max(0, (far - span) / (2 * span)))
        if (seen <= 0) continue
      }
      out.push({ lat: p.lat, lng: p.lng, alt: p.alt, turn: turned(p.model), geometry, color, opacity: (own || others === 'Normal' ? 1 : 0.5) * seen, k: scale / 1000, least: leastNow() })
    }
    return out
  }
  /** The vehicles into their own picture, which is as many pixels as the map's and is drawn in the same frame, with its camera. */
  #drawOver(vehicles: Mesh[], width: number, height: number, camera: Camera): void {
    // nothing was ever there: no picture is made for it
    if (!vehicles.length && !this.#above) return
    try {
      const r = (this.#above ??= Object.assign(new WebGLRenderer({ canvas: this.#over, ...overOptions }), { autoClear: true }))
      if (this.#over.width !== width || this.#over.height !== height) r.setSize(width, height, false)
      this.#vehicles.children = vehicles
      r.render(this.#vehicles, camera)
    } catch { /* no second picture on this computer: the vehicles are not drawn rather than the map not at all */ }
  }
  /** Each vehicle's model at its place in this frame of the map's, then their picture. `main`: the map's matrix; `width`, `height`: its picture's, in pixels. */
  draw(options: ModelOptions, main: Mat4, width: number, height: number, camera: Camera): void {
    const vehicles: Mesh[] = [], depths: Mesh[] = []
    for (const d of this.#list(options)) {
      const at = MercatorCoordinate.fromLngLat([d.lng, d.lat], d.alt)
      const meter = at.meterInMercatorCoordinateUnits()
      // east, north and up in meters to the map's own, which has south for more
      const world = multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1])
      const each = pixels(world, 1, width, height) / window.devicePixelRatio
      if (!(each > 0)) continue
      const box = d.geometry.boundingBox!, span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)
      const k = Math.max(d.k, d.least / (each * span))
      const mesh = this.#mesh(vehicles.length)
      const { place, turn, base } = mesh.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; base: { value: Vector4 } }
      place.value.fromArray(multiply(world, multiply(d.turn, [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1])))
      turn.value.set(d.turn[0]!, d.turn[4]!, d.turn[8]!, d.turn[1]!, d.turn[5]!, d.turn[9]!, d.turn[2]!, d.turn[6]!, d.turn[10]!)
      base.value.set(d.color[0]!, d.color[1]!, d.color[2]!, d.opacity)
      mesh.material.transparent = d.opacity < 1
      mesh.geometry = d.geometry
      if (d.opacity < 1) {
        const depth = this.#depth(vehicles.length, mesh)
        depth.geometry = d.geometry
        depths.push(depth)
      }
      vehicles.push(mesh)
    }
    // the depths are opaque, and so drawn before the faded colors
    this.#drawOver([...depths, ...vehicles], width, height, camera)
  }
}
/** The picture over the map's markers has no ground in it: nothing is in front of a vehicle but another. */
const overOptions = { alpha: true, antialias: true, premultipliedAlpha: true } as const

/**
 * The vehicles as models at their height (ModelLayer.tsx), in a picture of their own over the map's markers: a model for each
 * type or the person's own file, the selected vehicle in the chosen two colors (a GLB file of their own in the file's), the
 * others half transparent, and the see-through discs where a helicopter's rotors turn. TP Map3D.Vehicles.cs, VehicleOverlay.DrawModel.
 */
import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { Mesh, Scene, WebGLRenderer, type Box3, type BufferGeometry, type Camera, type Matrix3, type Matrix4, type RawShaderMaterial, type Vector3, type Vector4 } from 'three'
import { multiply, type Mat4 } from '@tgcs/core/map3d/matrix.ts'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import { readColor } from '@tgcs/core/theme/color.ts'
import { toast } from '../../components/index.ts'
import { ownModel } from '../../map3d/own-model.ts'
import { hasOwnColors } from '../../map3d/settings.ts'
import { MapSources, modelUrl, type ModelShapes } from '../../map3d/sources.ts'
import { isMobile, pixelRatio } from '../../stores/form.ts'
import { desktop, readSetting } from '../../stores/index.ts'
import { rgbOf, type TokenName } from '../../theme/tokens.ts'
import { cameraEye, modelSeen } from '../eye.ts'
import type { ModelOptions } from '../ModelLayer.tsx'
import { posesOf, type Pose } from '../poses.ts'
import { pixels, rot } from './math.ts'
import { discMaterial, ownDepthMaterial, ownMaterial, ownPlace, vehicleDepthMaterial, vehicleMaterial, type OwnPlace } from './shaders.ts'

const RAD = Math.PI / 180
/** the least a vehicle's model is on the screen, in pixels: what it is from above and from far, its own size taking over near it */
export const LEAST = 88
/** the same on this device: three quarters of it on a phone and a tablet, whose maps are small */
export const leastNow = (): number => (isMobile() ? LEAST * 0.75 : LEAST)
/** The model's own axes to east, north and up: turned nose up, rolled, pitched and turned to its heading. TP VehicleOverlay.DrawModel. */
const turned = ({ roll, pitch, yaw, noseUp }: Pose['model']): Mat4 => [rot('z', -yaw), rot('x', pitch), rot('y', roll), rot('x', noseUp)].reduce(multiply)

let sources: MapSources | undefined

/** a model, and the box round all of it, its discs too */
interface Shapes extends ModelShapes { box: Box3 }
interface Drawn {
  lat: number; lng: number; alt: number; turn: Mat4; shapes: Shapes
  /** its two colors, 0 to 1 */
  colors: readonly (readonly number[])[]
  opacity: number
  /** to a meter of the model's own, and the least it is on the screen */
  k: number; least: number
}
/** A vehicle drawn from a person's own GLB file: its mesh with a material for each of the file's, and its depth for when it is faded */
interface Own { of: Shapes; at: OwnPlace; mesh: Mesh<BufferGeometry, RawShaderMaterial[]>; depth: Mesh<BufferGeometry, RawShaderMaterial> }
/** A color of the settings', 0 to 1; one that can't be read is the theme's. */
const rgb = (text: string, or: TokenName): readonly number[] => (readColor(text) ?? rgbOf(or)).map((v) => v / 255)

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
  /** the discs of those that have them, drawn after the rest */
  readonly #discs: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #own: Own[] = []
  readonly #geometries = new Map<string, Shapes | 'loading'>()
  #gone = false

  /** `over`: a canvas over the map and its markers, as large as the map */
  /** how far the camera was from the vehicle it is going into, or is in, as it set out */
  #from: number | undefined

  constructor(map: GlMap, over: HTMLCanvasElement) {
    this.#map = map
    this.#over = over
  }
  dispose(): void {
    this.#gone = true
    this.#above?.dispose()
    this.#above?.forceContextLoss()
    for (const g of new Set(this.#geometries.values())) if (g !== 'loading') for (const x of [g.body, g.discs, ...(g.looks ?? []).map((l) => l.map)]) x?.dispose()
    for (const m of [...this.#pool, ...this.#discs]) m.material.dispose()
    for (const o of this.#own) for (const m of [...o.mesh.material, o.depth.material]) m.dispose()
  }
  #geometry(name: ModelName, options: ModelOptions): Shapes | undefined {
    const { stlPath } = options
    const key = stlPath ? `file:${stlPath}` : name
    const have = this.#geometries.get(key)
    if (have) return have === 'loading' ? undefined : have
    this.#geometries.set(key, 'loading')
    sources ??= new MapSources()
    const from = sources
    const load = stlPath ? desktop.call('file.read', { path: stlPath }).then(({ data }) => (hasOwnColors(stlPath) ? ownModel(data) : from.model({ data }))) : from.model({ url: modelUrl(name) })
    const keep = ({ body, discs, disc, looks }: ModelShapes) => {
      if (this.#gone) {
        for (const x of [body, discs, ...(looks ?? []).map((l) => l.map)]) x?.dispose()
        return
      }
      // its size is that of all of it: a helicopter's is from the tip of one rotor to the other's
      body.computeBoundingBox()
      const box = body.boundingBox!.clone()
      if (discs) {
        discs.computeBoundingBox()
        box.union(discs.boundingBox!)
      }
      this.#geometries.set(key, { body, discs, box, ...(disc && { disc }), ...(looks && { looks }) })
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
  #disc(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    // after the bodies, which they are seen through to
    return (this.#discs[i] ??= Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, discMaterial()), { matrixAutoUpdate: false, frustumCulled: false, renderOrder: 1 }))
  }
  #owned(i: number, of: Shapes): Own {
    const have = this.#own[i]
    if (have?.of === of) return have
    if (have) for (const m of [...have.mesh.material, have.depth.material]) m.dispose()
    const at = ownPlace(), fixed = { matrixAutoUpdate: false, frustumCulled: false }
    return (this.#own[i] = {
      of, at, mesh: Object.assign(new Mesh(of.body, of.looks!.map((l) => ownMaterial(at, l))), fixed), depth: Object.assign(new Mesh(of.body, ownDepthMaterial(at)), fixed),
    })
  }
  /** The vehicles, the selected one last and so over the others, then the aircraft around. */
  #list(options: ModelOptions): Drawn[] {
    const poses = posesOf(this.#map)
    const { scale, selected, hide } = options
    if (hide === undefined) this.#from = undefined
    const colors = [rgb(options.colors.primary, 'map.vehicle.primary'), rgb(options.colors.secondary, 'map.vehicle.secondary')]
    const out: Drawn[] = []
    // Map Settings, Other Vehicles: as the selected one, or at half opacity
    const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
    for (const p of poses.all().sort((a, b) => Number(a.key === selected) - Number(b.key === selected))) {
      const own = p.key === selected
      const shapes = this.#geometry(p.name, options)
      if (!shapes) continue
      const { box } = shapes
      const span = (Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) * scale) / 1000
      poses.spans.set(p.key, span)
      poses.stands.set(p.key, (Math.max(0, -box.min.z) * scale) / 1000)
      // The one that is looked from would be all around the eye: it goes as the camera comes to it, and comes back the same way
      let seen = 1
      if (p.key === hide) {
        const eye = cameraEye(this.#map)
        const far = Math.hypot((p.lat - eye.lat) * 111_320, (p.lng - eye.lng) * 111_320 * Math.cos(p.lat * RAD), p.alt - eye.alt)
        this.#from ??= far
        seen = modelSeen(far, span, this.#from)
        if (seen <= 0) continue
      }
      out.push({ lat: p.lat, lng: p.lng, alt: p.alt, turn: turned(p.model), shapes, colors, opacity: (own || others === 'Normal' ? 1 : 0.5) * seen, k: scale / 1000, least: leastNow() })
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
    const vehicles: Mesh[] = [], depths: Mesh[] = [], discs: Mesh[] = []
    for (const d of this.#list(options)) {
      const at = MercatorCoordinate.fromLngLat([d.lng, d.lat], d.alt)
      const meter = at.meterInMercatorCoordinateUnits()
      // east, north and up in meters to the map's own, which has south for more
      const world = multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1])
      const each = pixels(world, 1, width, height) / pixelRatio()
      if (!(each > 0)) continue
      const box = d.shapes.box, span = Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z)
      const k = Math.max(d.k, d.least / (each * span))
      const at3 = multiply(world, multiply(d.turn, [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1])), t = d.turn
      const turned3 = [t[0]!, t[4]!, t[8]!, t[1]!, t[5]!, t[9]!, t[2]!, t[6]!, t[10]!] as const
      if (d.shapes.looks) {
        const { at: to, mesh, depth } = this.#owned(vehicles.length, d.shapes)
        to.place.value.fromArray(at3)
        to.turn.value.set(...turned3)
        to.seen.value = d.opacity
        d.shapes.looks.forEach((l, i) => { mesh.material[i]!.transparent = l.clear || d.opacity < 1 })
        if (d.opacity < 1) depths.push(depth)
        vehicles.push(mesh)
        continue
      }
      const mesh = this.#mesh(vehicles.length)
      const { place, turn, base, second } = mesh.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; base: { value: Vector4 }; second: { value: Vector3 } }
      const [one, two] = d.colors as [readonly number[], readonly number[]]
      place.value.fromArray(at3)
      turn.value.set(...turned3)
      base.value.set(one[0]!, one[1]!, one[2]!, d.opacity)
      second.value.set(two[0]!, two[1]!, two[2]!)
      mesh.material.transparent = d.opacity < 1
      mesh.geometry = d.shapes.body
      if (d.opacity < 1) {
        const depth = this.#depth(vehicles.length, mesh)
        depth.geometry = d.shapes.body
        depths.push(depth)
      }
      if (d.shapes.discs) {
        const disc = this.#disc(discs.length), u = disc.material.uniforms as { place: { value: Matrix4 }; base: { value: Vector4 } }
        u.place.value.copy(place.value)
        const [r, g, b, solid] = d.shapes.disc ?? [1, 1, 1, 0.25]
        u.base.value.set(r!, g!, b!, solid! * d.opacity)
        disc.geometry = d.shapes.discs
        discs.push(disc)
      }
      vehicles.push(mesh)
    }
    // the depths are opaque, and so drawn before the faded colors; the discs are seen through to all of them
    this.#drawOver([...depths, ...vehicles, ...discs], width, height, camera)
  }
}
/** The picture over the map's markers has no ground in it: nothing is in front of a vehicle but another. */
const overOptions = { alpha: true, antialias: true, premultipliedAlpha: true } as const

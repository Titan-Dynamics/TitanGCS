/**
 * The vehicles as models at their height, from whatever side the map is looked at, and the aircraft around in the views from
 * the side. TP Map3D.Vehicles.cs, VehicleOverlay.DrawModel and Overlays/AdsbOverlay.cs: a model for each type or the person's
 * own STL file, the selected vehicle in the chosen color, the others half transparent; an aircraft red near the vehicle,
 * then yellow, then green, and gray on the ground. The aircraft are drawn by MapLibre in its own picture, so the ground hides
 * what is behind it. The vehicles are drawn with the same camera in a picture of their own over the map's markers, which
 * are over MapLibre's: a vehicle is never under a waypoint, nor behind a hill. From afar a model is as large as the 2D map's
 * picture of it was, so that it can be found.
 */
import { useEffect, useRef } from 'react'
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import { BackSide, BufferAttribute, BufferGeometry, Camera, DoubleSide, GLSL3, Matrix3, Matrix4, Mesh, RawShaderMaterial, Scene, Vector2, Vector3, Vector4, WebGLRenderer } from 'three'
import { multiply, type Mat4 } from '@tgcs/core/map3d/matrix.ts'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import { trafficColor } from '@tgcs/core/map3d/traffic.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { predict } from '@tgcs/core/outputs/adsb/index.ts'
import { parseColor, readColor } from '@tgcs/core/theme/color.ts'
import { toast } from '../components/index.ts'
import { MapSources, modelUrl } from '../map3d/sources.ts'
import { defaults, useMap3D } from '../map3d/settings.ts'
import { useSceneVehicles } from '../map3d/vehicles.ts'
import { isTouch } from '../stores/form.ts'
import { desktop, fastRef, readField, readParam, readSetting, useSelectedKey, useVehicles } from '../stores/index.ts'
import { amount, rgbOf, token } from '../theme/tokens.ts'
import { ABOVE_GROUND, drawnHalf } from './airspace/sprites.ts'
import { aircraftModel } from './airspace/models.ts'
import { awayColors, bankOf, leavingTraffic, nearestTraffic, planeColor, shownHeading, sprite, trafficFrom, useTraffic } from './airspace/traffic.ts'
import { cameraEye, mapMode, pixelsPerMeter, rigged } from './camera.ts'
import { useMap } from './MapView.tsx'
import { posesOf, type Pose } from './poses.ts'
import { rendererOf, sceneOf, type Line3 } from './scene3d.ts'
import { lineColors } from './VehicleLayer.tsx'

const RAD = Math.PI / 180
/** TP's setting for how long the vehicle's lines are, in pixels, and what it is until it is changed: by the maintainer 300, where TP has 500 */
export const LENGTH = 'GMapMarkerBase_length', LINES = 300
/** the least a vehicle's model is on the screen, in pixels: what it is from above and from far, its own size taking over near it */
export const LEAST = 88
/** the same on this device: three quarters of it on a phone and a tablet, whose maps are small */
export const leastNow = (): number => (isTouch() ? LEAST * 0.75 : LEAST)
const vertex = `precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 place;
uniform mat3 turn;
uniform vec4 base;
out vec4 vColor;
// TP Rendering/Shaders.cs: lit in the world's directions, so that the shading stays put as it turns
const vec3 light = vec3(0.39801, 0.597022, 0.696526);
void main() {
  vec3 n = normalize(turn * normal);
  vColor = vec4(base.rgb * min(1.0, 0.3 + 0.7 * max(dot(n, light), 0.0)), base.a);
  gl_Position = place * vec4(position, 1.0);
}`
const fragment = `precision highp float;
in vec4 vColor;
out vec4 color;
void main() {
  color = vColor;
}`

const rot = (axis: 'x' | 'y' | 'z', deg: number): Mat4 => {
  const c = Math.cos(deg * RAD), s = Math.sin(deg * RAD)
  return axis === 'x' ? [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1] : axis === 'y' ? [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1] : [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
}
/** The model's own axes to east, north and up: turned nose up, rolled, pitched and turned to its heading. TP VehicleOverlay.DrawModel. */
export const turned = ({ roll, pitch, yaw, noseUp }: Pose['model']): Mat4 => [rot('z', -yaw), rot('x', pitch), rot('y', roll), rot('x', noseUp)].reduce(multiply)

let sources: MapSources | undefined

/**
 * An aircraft around, in the views from the side: a ball of light in its color, white at its heart and glowing out, in a
 * circle of that color, square to the camera. TP's 3D map has the circle (Overlays/AdsbOverlay.cs); the ball is the
 * maintainer's. With a theme whose `map.traffic.corners` is on, the four corners of a square round a dot in its place, their
 * lines as wide on the screen whatever their size, over a dark edge: the mark Recon's HUD had for the waypoint.
 */
const glowVertex = `precision highp float;
in vec3 position;
uniform mat4 place;
uniform vec2 size;
out vec2 vAt;
void main() {
  vec4 middle = place * vec4(0.0, 0.0, 0.0, 1.0);
  vAt = position.xy;
  gl_Position = vec4(middle.xy + position.xy * size * middle.w, middle.z, middle.w);
}`
const glowFragment = `precision highp float;
in vec2 vAt;
uniform vec3 tint;
uniform float strength;
// of the corners, in pixels: half their square, 0 for the ball of light; from the middle to the edge of what is drawn; one of the screen's own
uniform vec3 corners;
uniform vec3 casing;
out vec4 color;
void main() {
  if (corners.x > 0.0) {
    vec2 p = abs(vAt) * corners.y;
    float side = corners.x, arm = side * 0.45, one = corners.z;
    // how far from the nearest of a corner's two arms, and from the dot's edge as if it were such a line
    float d = min(length(vec2(p.x - side, max(max(side - arm - p.y, p.y - side), 0.0))), length(vec2(p.y - side, max(max(side - arm - p.x, p.x - side), 0.0))));
    d = min(d, max(length(p) - one * 0.9, 0.0));
    float line = 1.0 - smoothstep(one * 0.9 - 0.5, one * 0.9 + 0.5, d), dark = 1.0 - smoothstep(one * 1.8 - 0.5, one * 1.8 + 0.5, d);
    float all = mix(dark * 0.55, 1.0, line);
    if (all <= 0.0) discard;
    color = vec4(mix(casing, tint, line), all * strength);
    return;
  }
  float r = length(vAt);
  if (r > 1.0) discard;
  float ring = 1.0 - smoothstep(0.0, 0.035, abs(r - 0.93));
  float heart = exp(-r * r * 42.0);
  float bloom = exp(-r * r * 6.0) * 0.6 + exp(-r * r * 1.6) * 0.14;
  float alpha = clamp(max(ring * 0.9, heart + bloom), 0.0, 1.0);
  color = vec4(mix(tint, vec3(1.0), clamp(heart * 0.85 + bloom * 0.15, 0.0, 1.0)), alpha * strength);
}`
/**
 * An aircraft by its category, its model (airspace/models.ts) level at its height and turned to where it heads. Its body is
 * its color where it faces up and darker where it faces aside or down, so that from above it is that color; round it is the
 * map's dark edge, as wide on the screen at any size (its back faces pushed out by it); a propeller or a rotor is a disc of
 * its color, faint and see-through. By the maintainer, where TP has a picture on the 2D map (GMapMarkerADSBPlane).
 */
const bodyVertex = `precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 place;
uniform mat3 turn;
uniform vec4 base;
out vec4 vColor;
// lit from above, and a little from one side: what faces up is its color, what faces the side of the light a little darker,
// the other side darker still, and below the darkest, so that from the side it has a shape and from above it is as it was
const vec2 side = vec2(0.6, 0.8);
void main() {
  vec3 n = normalize(turn * normal);
  vColor = vec4(base.rgb * clamp(0.75 + 0.25 * n.z + 0.12 * dot(n.xy, side), 0.0, 1.0), base.a);
  gl_Position = place * vec4(position, 1.0);
}`
const edgeVertex = `precision highp float;
in vec3 position;
in vec3 normal;
uniform mat4 place;
uniform vec2 size;
uniform float edge;
void main() {
  vec4 p = place * vec4(position, 1.0), q = place * vec4(position + normal * 0.01, 1.0);
  vec2 out_ = q.xy / q.w - p.xy / p.w;
  float l = length(out_);
  if (l > 1e-7) p.xy += out_ / l * edge * 2.0 / size * p.w;
  gl_Position = p;
}`
const plainVertex = `precision highp float;
in vec3 position;
uniform mat4 place;
void main() {
  gl_Position = place * vec4(position, 1.0);
}`
const plainFragment = `precision highp float;
uniform vec4 base;
out vec4 color;
void main() {
  color = base;
}`
/** An aircraft's color, 0 to 1, and how much of it is seen: the grounded ones' gray is at half, as a faded vehicle is. */
function solidColor(text: string): { tint: readonly number[]; alpha: number } {
  const c = parseColor(text) ?? { rgb: readColor(text) ?? [255, 255, 255], alpha: 1 }
  return { tint: c.rgb.map((v) => v / 255), alpha: c.alpha }
}
/** the edge round an aircraft, in pixels of the screen, as its picture's was */
const AIRCRAFT_EDGE = 1.6
/** an aircraft's circle is TP's ADSB Size across, a fifth of it on the ground, and no smaller than this on the screen, in pixels */
const ADSB_SIZE = 500, LEAST_GLOW = 26
/** the aircraft that have wings to bank with */
const WINGED = new Set(['light', 'small', 'large', 'heavy', 'highly_manuv', 'uav', 'unknown'])
/** and no larger than this share of the picture's height */
const MOST_GLOW = 0.11
/** the corners in place of that circle are this much of its size, by the maintainer: small, and larger and smaller as it is */
const CORNERS = 0.225
/** from above there is none, and it is all there from this tilt on, in degrees: it grows as the map is tilted and goes as it is leveled */
const GLOW_FROM = 30
interface Glow { lat: number; lng: number; alt: number; color: readonly number[]; radius: number; away: number; /** its own color, 0 to 1, and how much of it is seen */ tint: readonly number[]; alpha: number; /** the ground under it, m above sea level */ ground: number; name: string; heading: number; /** degrees, right down for more */ bank: number; scale: number; /** how much of it is to be seen, 0 to 1 */ seen: number }

export interface ModelOptions { scale: number; color: string; stlPath: string; selected: string | undefined; hide: string | undefined; /** the aircraft around are drawn */ traffic: boolean }
interface Drawn { lat: number; lng: number; alt: number; turn: Mat4; geometry: BufferGeometry; color: readonly number[]; opacity: number; /** to a meter of the model's own, and the least it is on the screen */ k: number; least: number }

class Models implements CustomLayerInterface {
  readonly id = 'vehicle-models'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  /** the vehicles, which have a picture of their own over the map's markers */
  readonly #vehicles = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #over: HTMLCanvasElement
  #above: WebGLRenderer | undefined
  readonly #camera = new Camera()
  readonly #pool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** the depth of each faded one, drawn first with no color: only its nearest surface is then faded, and not every face inside it */
  readonly #depths: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #geometries = new Map<string, BufferGeometry | 'loading'>()
  readonly #glowPool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** each aircraft's body, its edge and its discs */
  readonly #bodies: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #edges: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #discs: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** the depth of each see-through one, drawn first with no color: only its nearest surface is then seen through */
  readonly #airDepths: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** a model's solids: its body lit by its faces, its body for its edge, its discs */
  readonly #solids = new Map<string, { lit: BufferGeometry; edge: BufferGeometry; discs: BufferGeometry[]; low: number }>()
  #square: BufferGeometry | undefined
  #gone = false
  options: ModelOptions = { scale: defaults.scale, color: defaults.color, stlPath: '', selected: undefined, hide: undefined, traffic: true }

  /** `over`: a canvas over the map and its markers, as large as the map */
  constructor(map: GlMap, over: HTMLCanvasElement) {
    this.#map = map
    this.#over = over
  }
  onRemove(): void {
    this.#gone = true
    this.#above?.dispose()
    this.#above?.forceContextLoss()
    for (const g of new Set(this.#geometries.values())) if (g !== 'loading') g.dispose()
    for (const m of [...this.#pool, ...this.#glowPool, ...this.#bodies, ...this.#edges, ...this.#discs, ...this.#airDepths]) m.material.dispose()
    for (const g of this.#solids.values()) for (const x of [g.lit, g.edge, ...g.discs]) x.dispose()
    this.#square?.dispose()
  }
  #geometry(name: ModelName): BufferGeometry | undefined {
    const { stlPath } = this.options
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
      const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, side: DoubleSide, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, base: { value: new Vector4() } } })
      m = this.#pool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, material), { matrixAutoUpdate: false, frustumCulled: false })
    }
    return m
  }
  #depth(i: number, of: Mesh<BufferGeometry, RawShaderMaterial>): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#depths[i]
    if (!m) {
      // the same program and uniforms as its color's: the same depths, to the bit
      const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, side: DoubleSide, colorWrite: false, uniforms: of.material.uniforms })
      m = this.#depths[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, material), { matrixAutoUpdate: false, frustumCulled: false })
    }
    return m
  }
  /** The vehicles, the selected one last and so over the others, then the aircraft around. */
  #list(): Drawn[] {
    const poses = posesOf(this.#map)
    const { scale, selected, hide } = this.options
    const color = (readColor(this.options.color) ?? [255, 0, 0]).map((v) => v / 255)
    const out: Drawn[] = []
    // TP's InactiveDisplayStyle: the others as the selected one, at half opacity, or not there
    const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
    for (const p of poses.all().sort((a, b) => Number(a.key === selected) - Number(b.key === selected))) {
      const own = p.key === selected
      if (!own && others === 'Hidden') continue
      const geometry = this.#geometry(p.name)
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
  /** The aircraft around, the farthest first. */
  #traffic(): Glow[] {
    if (!this.options.traffic) return []
    const now = Date.now()
    // how far each is from the selected vehicle, or from the middle of the map without one: what TP's 3D map colors it by
    const middle = this.#map.getCenter(), from = trafficFrom({ lat: middle.lat, lng: middle.lng })
    // those that were turned off go on for a moment, ever fainter (airspace/traffic.ts)
    const going = leavingTraffic(), colors = awayColors()
    if (going) this.#map.triggerRepaint()
    // as many as Max, the nearest
    return [...nearestTraffic(useTraffic.getState().planes, from, now).map((p) => ({ p, seen: 1 })), ...(going?.planes ?? []).map((p) => ({ p, seen: going!.seen }))].filter(({ p }) => p.obstacle === undefined).map(({ p, seen }) => {
      const at = predict(p, now), ground = this.#map.queryTerrainElevation([at.lng, at.lat]), away = distanceOf(from, at)
      const { name, scale } = sprite(p.category), tint = planeColor(p)
      return {
        lat: at.lat, lng: at.lng, alt: Math.max(at.alt, (ground ?? at.alt) + ABOVE_GROUND), color: trafficColor(away, p.onGround, colors), radius: ADSB_SIZE / 2 / (p.onGround ? 5 : 1), away,
        ...solidColor(tint), ground: ground ?? at.alt, name, heading: p.trackKnown ? shownHeading(p.id, p.heading) : 0, scale, seen,
        // a winged one leans into its turns; a helicopter, a balloon, a parachute and a truck stay level (by the maintainer)
        bank: p.trackKnown && !p.onGround && WINGED.has(name) ? bankOf(p.id, p.speed) : 0,
      }
    }).sort((a, b) => b.away - a.away)
  }
  /** a mesh of one of the pools, made the first time */
  #part(pool: Mesh<BufferGeometry, RawShaderMaterial>[], i: number, make: () => RawShaderMaterial, renderOrder: number): Mesh<BufferGeometry, RawShaderMaterial> {
    return (pool[i] ??= Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, make()), { matrixAutoUpdate: false, frustumCulled: false, renderOrder }))
  }
  #body(i: number) {
    return this.#part(this.#bodies, i, () => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: bodyVertex, fragmentShader: fragment, transparent: true, uniforms: { place: { value: new Matrix4() }, turn: { value: new Matrix3() }, base: { value: new Vector4() } } }), 2)
  }
  #edge(i: number) {
    return this.#part(this.#edges, i, () => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: edgeVertex, fragmentShader: plainFragment, transparent: true, side: BackSide,
      // a few steps of the depth behind where it is: far off, a thin wing's two sides are one step apart, and its edge would come
      // through the body there, in other places each frame. Steps are small near and large far, as the depth's precision is
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 6,
      uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2() }, edge: { value: 1 }, base: { value: new Vector4() } } }), 2)
  }
  /** the same program and uniforms as its body's: the same depths, to the bit */
  #airDepth(i: number, of: Mesh<BufferGeometry, RawShaderMaterial>) {
    return this.#part(this.#airDepths, i, () => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: bodyVertex, fragmentShader: fragment, colorWrite: false, uniforms: of.material.uniforms }), 0)
  }
  #disc(i: number) {
    return this.#part(this.#discs, i, () => new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: plainVertex, fragmentShader: plainFragment, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { place: { value: new Matrix4() }, base: { value: new Vector4() } } }), 3)
  }
  /** A model's solids; none until it has come (models.ts). */
  #model(name: string): { lit: BufferGeometry; edge: BufferGeometry; discs: BufferGeometry[]; low: number } | undefined {
    const have = this.#solids.get(name)
    if (have) return have
    const m = aircraftModel(name, () => this.#map.triggerRepaint())
    if (!m) return undefined
    const of = (mesh: { position: Float32Array; index: Uint32Array }) => new BufferGeometry().setAttribute('position', new BufferAttribute(mesh.position, 3)).setIndex(new BufferAttribute(mesh.index, 1))
    // lit by its faces, as it was made: each face its own corners
    const lit = of(m.body).toNonIndexed()
    lit.computeVertexNormals()
    // its edge by its corners' own outward ways, which its faces share
    const edge = of(m.body)
    edge.computeVertexNormals()
    // how far below its middle it reaches, as a share of its half: it is lifted by that off the ground
    let low = 0
    for (let i = 2; i < m.body.position.length; i += 3) low = Math.min(low, m.body.position[i]!)
    const made = { lit, edge, discs: m.discs.map(of), low }
    this.#solids.set(name, made)
    return made
  }
  #glow(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#glowPool[i]
    if (!m) {
      this.#square ??= new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)).setIndex([0, 1, 2, 2, 1, 3])
      const material = new RawShaderMaterial({
        glslVersion: GLSL3, vertexShader: glowVertex, fragmentShader: glowFragment, transparent: true, depthWrite: false, side: DoubleSide,
        uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2() }, tint: { value: new Vector3() }, strength: { value: 1 }, corners: { value: new Vector3() }, casing: { value: new Vector3() } },
      })
      m = this.#glowPool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(this.#square, material), { matrixAutoUpdate: false, frustumCulled: false, renderOrder: 1 })
    }
    return m
  }
  /** The vehicles into their own picture, which is as many pixels as the map's and is drawn in the same frame, with its camera. */
  #drawOver(vehicles: Mesh[], width: number, height: number): void {
    // nothing was ever there: no picture is made for it
    if (!vehicles.length && !this.#above) return
    try {
      const r = (this.#above ??= Object.assign(new WebGLRenderer({ canvas: this.#over, ...overOptions }), { autoClear: true }))
      if (this.#over.width !== width || this.#over.height !== height) r.setSize(width, height, false)
      this.#vehicles.children = vehicles
      r.render(this.#vehicles, this.#camera)
    } catch { /* no second picture on this computer: the vehicles are not drawn rather than the map not at all */ }
  }
  #warm = false
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    // the programs of an aircraft's glow and of its solid, the first time, before one is seen from the side and waits for them
    if (!this.#warm) {
      this.#warm = true
      rendererOf(this.#map, gl).compile(Object.assign(new Scene(), { children: [this.#glow(0), this.#body(0), this.#edge(0), this.#disc(0)] }), this.#camera)
    }
    const main = Array.from(args.defaultProjectionData.mainMatrix)
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
    const shown: Mesh[] = [], vehicles: Mesh[] = [], depths: Mesh[] = []
    for (const d of this.#list()) {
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
    this.#drawOver([...depths, ...vehicles], width, height)
    // 0 from above to 1 at a tilt, slow at both ends
    const tilt = Math.min(1, Math.max(0, this.#map.getPitch() / GLOW_FROM)), grown = tilt * tilt * (3 - 2 * tilt)
    const traffic = this.#traffic(), sheets: Mesh[] = [], near3 = rigged(mapMode(this.#map))
    const edgeColor = (readColor(token('map.casing')) ?? [0, 0, 0]).map((v) => v / 255)
    let discs = 0
    // their lights say how near the vehicle each is: with none connected there are none, by the maintainer
    const near = Object.keys(useVehicles.getState().vehicles).length > 0
    let glows = 0
    const cornered = amount('map.traffic.corners') > 0, casing = rgbOf('map.casing'), dpr = window.devicePixelRatio
    traffic.forEach((g, i) => {
      const at = MercatorCoordinate.fromLngLat([g.lng, g.lat], g.alt)
      const meter = at.meterInMercatorCoordinateUnits()
      const world = multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1])
      // itself: as large as its picture on the 2D map from afar, and its own size up close
      // its model, at every tilt (by the maintainer)
      const model = world[15]! > args.nearZ ? this.#model(g.name) : undefined
      if (model) {
        const perMeter = pixelsPerMeter(this.#map, g), half = drawnHalf(g.scale, perMeter, near3) / perMeter, heads = multiply(rot('z', -g.heading), rot('y', g.bank))
        // all of it over the ground, which would hide the half of a large one below its middle where it is drawn wide from afar
        const lift = Math.max(0, g.ground + ABOVE_GROUND - model.low * half - g.alt), up = lift > 0 ? MercatorCoordinate.fromLngLat([g.lng, g.lat], g.alt + lift) : at
        const lifted = lift > 0 ? multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, up.x, up.y, up.z, 1]) : world
        const place = multiply(lifted, multiply(heads, [half, 0, 0, 0, 0, half, 0, 0, 0, 0, half, 0, 0, 0, 0, 1])), seen = g.seen * g.alpha
        const body = this.#body(i), b = body.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; base: { value: Vector4 } }
        b.place.value.fromArray(place)
        b.turn.value.set(heads[0]!, heads[4]!, heads[8]!, heads[1]!, heads[5]!, heads[9]!, heads[2]!, heads[6]!, heads[10]!)
        b.base.value.set(g.tint[0]!, g.tint[1]!, g.tint[2]!, seen)
        body.geometry = model.lit
        const edge = this.#edge(i), e = edge.material.uniforms as { place: { value: Matrix4 }; size: { value: Vector2 }; edge: { value: number }; base: { value: Vector4 } }
        e.place.value.fromArray(place)
        e.size.value.set(width, height)
        e.edge.value = AIRCRAFT_EDGE * dpr
        e.base.value.set(edgeColor[0]!, edgeColor[1]!, edgeColor[2]!, seen)
        edge.geometry = model.edge
        // one seen through: its own depth first, which hides its faces behind and inside, and its edge inside its outline
        if (seen < 1) {
          const depth = this.#airDepth(i, body)
          depth.geometry = model.lit
          sheets.push(depth)
        }
        sheets.push(edge, body)
        for (const d of model.discs) {
          const disc = this.#disc(discs++), u = disc.material.uniforms as { place: { value: Matrix4 }; base: { value: Vector4 } }
          u.place.value.fromArray(place)
          // its color made lighter, a quarter seen
          u.base.value.set(0.5 + g.tint[0]! / 2, 0.5 + g.tint[1]! / 2, 0.5 + g.tint[2]! / 2, 0.3 * seen)
          disc.geometry = d
          sheets.push(disc)
        }
      }
      // its light, in the views from the side
      if (grown <= 0 || !near) return
      // Not one beside or behind the camera: there a meter is ever more pixels, and its light would fill the picture from
      // outside it, on and off as the camera turns
      const depth = world[15]!
      if (!(depth > args.nearZ * 2)) return
      const each = pixels(world, 1, width, height)
      if (!(each > 0)) return
      const mesh = this.#glow(glows++)
      const { place, size, tint, strength, corners, casing: edge } = mesh.material.uniforms as { place: { value: Matrix4 }; size: { value: Vector2 }; tint: { value: Vector3 }; strength: { value: number }; corners: { value: Vector3 }; casing: { value: Vector3 } }
      // as wide on the screen as its circle is at its distance: no smaller than can be found, and no larger than a part of the picture
      const circle = Math.min(Math.max(g.radius * each, LEAST_GLOW * dpr), MOST_GLOW * height) * (0.5 + 0.5 * grown)
      // the corners' lines reach out of their square by half their width, and by the dark edge
      const half = cornered ? circle * CORNERS : 0, radius = cornered ? half + 3 * dpr : circle
      corners.value.set(half, radius, dpr)
      edge.value.set(casing[0] / 255, casing[1] / 255, casing[2] / 255)
      strength.value = grown * g.seen
      place.value.fromArray(world)
      size.value.set((radius * 2) / width, (radius * 2) / height)
      tint.value.set(g.color[0]!, g.color[1]!, g.color[2]!)
      shown.push(mesh)
    })
    shown.push(...sheets)
    this.#scene.children = shown
    if (shown.length) rendererOf(this.#map, gl).render(this.#scene, this.#camera)
  }
}
/** The picture over the map's markers has no ground in it: nothing is in front of a vehicle but another. */
const overOptions = { alpha: true, antialias: true, premultipliedAlpha: true } as const
/** How large a length of `meters` at a place is on the screen at most, in the picture's pixels; 0 behind the eye. */
function pixels(world: Mat4, meters: number, width: number, height: number): number {
  const to = (x: number, y: number, z: number) => {
    const w = world[3]! * x + world[7]! * y + world[11]! * z + world[15]!
    return w <= 0 ? undefined : { x: (((world[0]! * x + world[4]! * y + world[8]! * z + world[12]!) / w) * width) / 2, y: (((world[1]! * x + world[5]! * y + world[9]! * z + world[13]!) / w) * height) / 2 }
  }
  const from = to(0, 0, 0)
  if (!from) return 0
  return Math.max(0, ...[to(meters, 0, 0), to(0, meters, 0), to(0, 0, meters)].map((p) => (p ? Math.hypot(p.x - from.x, p.y - from.y) : 0)))
}

const away = (from: { lat: number; lng: number }, bearing: number, meters: number) =>
  ({ lat: from.lat + (Math.cos(bearing * RAD) * meters) / 111_320, lng: from.lng + (Math.sin(bearing * RAD) * meters) / (111_320 * Math.cos(from.lat * RAD)) })
/**
 * The selected vehicle's lines at its height: where it points, where it steers, where it goes over the ground and to its
 * target, and the turn it is in, by the 2D map's settings and in its colors and length. TP GMapMarkerBase, and Map3D's
 * Overlays for the same in 3D.
 */
function vehicleLines(map: GlMap, p: Pose): Line3[] {
  const f = fastRef(p.key).current
  if (!f) return []
  // as long on the screen as the 2D map's, by how far the vehicle is from the camera: not by where points near it are drawn,
  // which are behind a camera that is close
  const reach = Math.min(50_000, Math.max(5, readSetting(LENGTH, LINES) / pixelsPerMeter(map, p)))
  const on = (key: string) => readSetting(`GMapMarkerBase_${key}`, true)
  const line = (deg: number, name: keyof typeof lineColors): Line3 =>
    ({ path: [p, { ...away(p, deg, reach / 2), alt: p.alt }, { ...away(p, deg, reach), alt: p.alt }], color: token(lineColors[name]), width: 2, fade: true })
  const lines: Line3[] = []
  if (on('DisplayHeading')) lines.push(line(p.yaw, 'heading'))
  if (on('DisplayNavBearing')) lines.push(line(f.nav_bearing, 'bearing'))
  if (on('DisplayCOG') && f.groundspeed > 0) lines.push(line(f.groundcourse, 'course'))
  if (on('DisplayTarget')) lines.push(line(f.target_bearing, 'target'))
  // where the present turn leads over the next 100 m
  const r = readField('radius', p.key) ?? 0
  if (on('DisplayRadius') && Math.abs(r) >= 1 && 100 / Math.abs(r) / RAD >= 1) {
    const side = Math.sign(r), center = away(p, f.groundcourse + 90 * side, Math.abs(r)), sweep = Math.min(360, 100 / Math.abs(r) / RAD)
    lines.push({ path: Array.from({ length: 25 }, (_, i) => ({ ...away(center, f.groundcourse - 90 * side + (side * sweep * i) / 24, Math.abs(r)), alt: p.alt })), color: token(lineColors.radius), width: 2 })
  }
  return lines
}
/** How near the vehicle lets others come, where it avoids them: warned of and then flown away from. Rings about it at its height. */
function avoidRings(map: GlMap, p: Pose): Line3[] {
  const each = pixelsPerMeter(map, p)
  return ([['AVD_W_DIST_XY', 'map.vehicle.avoidWarn'], ['AVD_F_DIST_XY', 'map.vehicle.avoidFail']] as const).flatMap(([name, color]) => {
    const m = readParam(name, p.key)?.value ?? 0
    return m > 0 && m * each >= 20 ? [{ path: Array.from({ length: 49 }, (_, i) => ({ ...away(p, i * 7.5, m), alt: p.alt })), color: token(color), width: 1.5 }] : []
  })
}

/**
 * `hide`: the vehicle that is looked from: its model fades out as the camera comes to it, and its lines are not drawn.
 * `traffic`: the aircraft around are drawn; not on PLAN's map, which has none in TP (FlightPlanner.cs).
 */
export function ModelLayer({ hide, traffic = true }: { hide?: string | undefined; traffic?: boolean }) {
  const map = useMap()
  const over = useRef<HTMLCanvasElement>(null)
  const scenes = useSceneVehicles()
  const { scale, color, stlPath } = useMap3D()
  const selected = useSelectedKey()
  const layer = useRef<Models>(undefined)
  useEffect(() => {
    const l = new Models(map, over.current!)
    layer.current = l
    map.addLayer(l)
    return () => {
      layer.current = undefined
      // the map may have been removed first, or have lost the layer with its style: asked to remove one it has not, it says so as an error
      try { if (map.getLayer(l.id)) map.removeLayer(l.id) } catch { /* gone */ }
    }
  }, [map])
  useEffect(() => { posesOf(map).scenes = scenes }, [map, scenes])
  // While ADSB is on and has aircraft, the map is drawn every frame where it is seen, so that they fly on smoothly between
  // its words, as they do with a vehicle that moves: with none, nothing else draws it again (by the maintainer)
  useEffect(() => {
    if (!traffic) return
    let frame = 0
    const tick = () => {
      frame = requestAnimationFrame(tick)
      if (map.getContainer().checkVisibility()) map.triggerRepaint()
    }
    const keep = (t: { on: boolean; planes: readonly unknown[] }) => {
      const want = t.on && t.planes.length > 0
      if (want === (frame !== 0)) return
      if (want) frame = requestAnimationFrame(tick)
      else {
        cancelAnimationFrame(frame)
        frame = 0
      }
    }
    keep(useTraffic.getState())
    const off = useTraffic.subscribe(keep)
    return () => {
      off()
      cancelAnimationFrame(frame)
    }
  }, [map, traffic])
  useEffect(() => {
    if (layer.current) layer.current.options = { scale, color, stlPath, selected, hide, traffic }
    map.triggerRepaint()
  }, [map, scale, color, stlPath, selected, hide, traffic])
  // Their lines, with every frame as they move: the selected one's, and the others' where they are drawn as it is (TP's
  // InactiveDisplayStyle Normal); not of the one looked from, whose view they would cross
  useEffect(() => {
    const poses = posesOf(map), scene = sceneOf(map)
    let was = ''
    const off = poses.use(() => {
      const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent')
      const lines = poses.all().filter((p) => p.key !== hide && (p.key === selected || others !== 'Hidden'))
        .flatMap((p) => [...(p.key === selected || others === 'Normal' ? vehicleLines(map, p) : []), ...avoidRings(map, p)])
      // what has not moved is not made again
      const now = JSON.stringify(lines)
      if (now === was) return
      was = now
      scene.set('vehicle-lines', lines.length ? { lines } : undefined)
    })
    return () => {
      off()
      scene.set('vehicle-lines', undefined)
    }
  }, [map, selected, hide])
  // over the markers and under their texts, as the vehicles' numbers are (VehicleLayer.tsx); the mouse goes through it
  return <canvas ref={over} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}

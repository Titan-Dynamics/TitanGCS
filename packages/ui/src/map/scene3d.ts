/**
 * What the tilted map draws at its height, in MapLibre's own picture so that the ground hides what is behind it: lines as wide
 * on the screen as the 2D map's, and walls. It also knows where a place at a height is on the screen, which the markers and
 * the pictures drawn over the map are put by. By the maintainer everything on the one map is at its height; TP's 3D map
 * has these in Controls/Map3D/Overlays.
 */
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import { BufferAttribute, BufferGeometry, Camera, DoubleSide, DynamicDrawUsage, GLSL3, Matrix4, Mesh, RawShaderMaterial, Scene, Sphere, Vector2, Vector3, WebGLRenderer, type Material } from 'three'
import type { Earth } from '@tgcs/core/map3d/earth.ts'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { onEarth } from '@tgcs/core/mission/geodesy.ts'
import {
  anchorOf, fillLines, fillWalls, inSteps, LINE_SIZES, lineArrays, lineCount, roomFor, sameShapes, STILL_DEG, STILL_M, WALL_SIZES, wallArrays, wallCount,
  type At, type Line3, type LineArrays, type Point3, type Shapes3, type Wall3, type WallArrays,
} from './lines3d.ts'
import { earthOf } from './globe.ts'
import { drawnAlt } from './quality.ts'
import { repaint } from './sight.ts'
import { pixelRatio } from '../stores/form.ts'

export type { Line3, Point3, Shapes3, Wall3 } from './lines3d.ts'

const lineVertex = `precision highp float;
in vec3 a;
in vec3 b;
in vec2 corner;
in vec4 tint;
in float wide;
in float cap;
in float dots;
uniform mat4 place;
uniform vec2 size;
uniform float near;
uniform vec3 about;
uniform vec2 clear;
out vec4 vTint;
out vec3 vAt;
out vec3 vDot;
void main() {
  vec4 pa = place * vec4(a, 1.0), pb = place * vec4(b, 1.0);
  vec3 qa = a, qb = b;
  vTint = tint;
  // what is behind the eye is cut off at the nearest that is drawn
  if (pa.w < near && pb.w < near) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  if (pa.w < near) {
    float cut = (near - pa.w) / (pb.w - pa.w);
    pa = mix(pa, pb, cut);
    qa = mix(qa, qb, cut);
  }
  if (pb.w < near) {
    float cut = (near - pb.w) / (pa.w - pb.w);
    pb = mix(pb, pa, cut);
    qb = mix(qb, qa, cut);
  }
  vAt = corner.x < 0.5 ? qa : qb;
  vec2 along = (pb.xy / pb.w - pa.xy / pa.w) * size;
  float len = length(along);
  vec2 on = len > 0.0 ? along / len : vec2(0.0);
  vec2 across = len > 0.0 ? vec2(-on.y, on.x) : vec2(1.0, 0.0);
  vec4 p = corner.x < 0.5 ? pa : pb;
  // half its width past each end, where it is capped: two pieces that meet at an angle leave no notch between them. Not where it
  // fades out, and they would show twice
  float capped = min(distance(qa, about), distance(qb, about)) < clear.y ? 0.0 : cap;
  p.xy += (across * corner.y * wide + on * (corner.x * 2.0 - 1.0) * wide * 0.5 * capped) / size * p.w;
  // how far along it is on the screen, in pixels: with its depth, as what is between two corners is worked out in the space, and not on the screen
  vDot = vec3(corner.x * len * 0.5 * p.w, p.w, dots);
  gl_Position = p;
}`
const wallVertex = `precision highp float;
in vec3 position;
in vec4 tint;
uniform mat4 place;
out vec4 vTint;
void main() {
  vTint = tint;
  gl_Position = place * vec4(position, 1.0);
}`
const fragment = `precision highp float;
in vec4 vTint;
out vec4 color;
void main() {
  color = vTint;
}`

const lineFragment = `precision highp float;
in vec4 vTint;
in vec3 vAt;
in vec3 vDot;
uniform vec3 about;
uniform vec2 clear;
out vec4 color;
void main() {
  color = clear.y > 0.0 ? vec4(vTint.rgb, vTint.a * smoothstep(clear.x, clear.y, distance(vAt, about))) : vTint;
  if (vDot.z > 0.0) {
    float at = mod(vDot.x / vDot.y, vDot.z * 2.0);
    color.a *= clamp(min(at, vDot.z - at) + 0.5, 0.0, 1.0);
  }
}`

const renderers = new WeakMap<GlMap, WebGLRenderer>()
/** The one renderer of a map's own graphics context. Made while a layer draws: MapLibre takes the card's state as changed after that. */
export function rendererOf(map: GlMap, gl: WebGL2RenderingContext | WebGLRenderingContext): WebGLRenderer {
  let r = renderers.get(map)
  if (!r) {
    renderers.set(map, (r = Object.assign(new WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true }), { autoClear: false })))
    // without asking the driver whether each program came out: the asking waits for it, the first time a kind of thing is
    // drawn, which stopped the flight into the vehicle for a frame or five. Three.js's own advice where the shaders are known good
    r.debug.checkShaderErrors = false
  }
  r.resetState()
  r.setViewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight)
  return r
}

/** what of each scene still waits for its program */
const compiling = new WeakMap<Scene, Set<Material>>()
/**
 * Whether a scene's programs are there. They are made aside, and the map is drawn again until they are: drawn at once, the weather's
 * held up the whole app for two to four seconds as it was turned on. Asked with the target set that it is drawn to, as a program is made for it.
 * Only its own count: the rain was gone while the clouds' were made.
 */
export function isReady(map: GlMap, renderer: WebGLRenderer, scene: Scene, camera: Camera): boolean {
  let left = compiling.get(scene)
  if (!left) compiling.set(scene, left = renderer.compile(scene, camera))
  // as three.js's own compileAsync asks, which says so a frame later: that would leave out a frame where the programs are there already
  for (const m of left) if ((renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram?.isReady() !== false) left.delete(m)
  if (left.size) repaint(map)
  return !left.size
}

const still = <M extends Mesh>(m: M): M => Object.assign(m, { matrixAutoUpdate: false, frustumCulled: false })
/** Sends the card what is drawn of an attribute that was written again, and not the rest of its room. */
function sent(attribute: BufferAttribute, count: number): void {
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, count)
  attribute.needsUpdate = true
}
const changing = (data: Float32Array, size: number): BufferAttribute => new BufferAttribute(data, size).setUsage(DynamicDrawUsage)
/**
 * A part's geometry for arrays that are written over. Its sphere is not worked out from them, which would be done once and be
 * wrong after: nothing is culled by it, and the parts are drawn in the order Scene3D gives them (renderOrder).
 */
const kept = (): BufferGeometry => Object.assign(new BufferGeometry(), { boundingSphere: new Sphere(new Vector3(), Infinity) })

/**
 * The lines of one name, in one mesh that is kept: its material is made once, and its arrays are written over in place, growing
 * only when the lines have more pieces than they hold. A new material for each change had three.js link the line's program
 * again, as the one before was let go.
 */
export class LinePart {
  readonly mesh = still(new Mesh(new BufferGeometry(), new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: lineVertex, fragmentShader: lineFragment, transparent: true, depthWrite: false, side: DoubleSide,
    uniforms: { place: { value: new Matrix4() }, size: { value: new Vector2(1, 1) }, near: { value: 1 }, about: { value: new Vector3() }, clear: { value: new Vector2() } },
  })))
  #arrays: LineArrays | undefined
  #attributes: Record<keyof typeof LINE_SIZES, BufferAttribute> | undefined
  count = 0
  #grow(room: number): void {
    const arrays = (this.#arrays = lineArrays(room)), geometry = kept()
    const attributes = (this.#attributes = { a: changing(arrays.a, 3), b: changing(arrays.b, 3), tint: changing(arrays.tint, 4), wide: changing(arrays.wide, 1), cap: changing(arrays.cap, 1), dots: changing(arrays.dots, 1) })
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute)
    geometry.setAttribute('corner', new BufferAttribute(arrays.corner, 2))
    geometry.setIndex(new BufferAttribute(arrays.index, 1))
    this.mesh.geometry.dispose()
    this.mesh.geometry = geometry
  }
  fill(list: readonly Line3[], at: At, dpr: number): void {
    const count = lineCount(list), room = this.#arrays?.room ?? 0
    if (count > room) this.#grow(roomFor(count, room))
    this.count = count ? fillLines(this.#arrays!, list, at, dpr) : 0
    if (this.count) for (const [name, attribute] of Object.entries(this.#attributes!)) sent(attribute, this.count * LINE_SIZES[name as keyof typeof LINE_SIZES])
    this.mesh.geometry.setDrawRange(0, this.count * 6)
  }
  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
/** The walls of one name, kept as the lines are (LinePart). */
export class WallPart {
  readonly mesh = still(new Mesh(new BufferGeometry(), new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: wallVertex, fragmentShader: fragment, transparent: true, depthWrite: false, side: DoubleSide, uniforms: { place: { value: new Matrix4() } },
  })))
  #arrays: WallArrays | undefined
  #attributes: Record<keyof typeof WALL_SIZES, BufferAttribute> | undefined
  count = 0
  #grow(room: number): void {
    const arrays = (this.#arrays = wallArrays(room)), geometry = kept()
    const attributes = (this.#attributes = { position: changing(arrays.position, 3), tint: changing(arrays.tint, 4) })
    for (const [name, attribute] of Object.entries(attributes)) geometry.setAttribute(name, attribute)
    geometry.setIndex(new BufferAttribute(arrays.index, 1))
    this.mesh.geometry.dispose()
    this.mesh.geometry = geometry
  }
  fill(list: readonly Wall3[], at: At): void {
    const count = wallCount(list), room = this.#arrays?.room ?? 0
    if (count > room) this.#grow(roomFor(count, room))
    this.count = count ? fillWalls(this.#arrays!, list, at) : 0
    if (this.count) for (const [name, attribute] of Object.entries(this.#attributes!)) sent(attribute, this.count * WALL_SIZES[name as keyof typeof WALL_SIZES])
    this.mesh.geometry.setDrawRange(0, this.count * 6)
  }
  dispose(): void {
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}

/**
 * The shapes of one name: as they were last given, and as they were when the map was last asked to draw them; whether its
 * parts are to be written again before the next picture, and the device's pixel ratio and how round an Earth they were written for. `order`: when
 * they were last given, which they are drawn by.
 */
interface Group { shapes: Shapes3; asked: Shapes3; dirty: boolean; dpr: number; turned: number; order: number; anchor: MercatorCoordinate | undefined; lines: LinePart | undefined; walls: WallPart | undefined }
/** Lines that fade out as they come up to a place: nothing is seen of them within `none` meters of it, and all from `whole` on. */
export interface Clear { at: Point3; none: number; whole: number }
/** how many parts of each kind are kept for the next name, once theirs is taken away */
const SPARE = 8
/** The walls are drawn before every line, and each kind in the order their shapes were last given: as when each was made anew. */
const WALLS_FIRST = 2 ** 52

export class Scene3D implements CustomLayerInterface {
  readonly id = 'scene-3d'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #groups = new Map<string, Group>()
  readonly #spare = { lines: [] as LinePart[], walls: [] as WallPart[] }
  readonly #clear = new Map<string, () => Clear | undefined>()
  #order = 0
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #camera = new Camera()
  /** called after each picture: what is put by `project` is put again */
  readonly onDraw = new Set<() => void>()
  /** where the map has each place, as of the last picture */
  main: Earth | undefined

  constructor(map: GlMap) {
    this.#map = map
  }
  /**
   * The shapes under a name, in place of those it had; none takes them away. They are written into their parts as the map is
   * next drawn, and the map is asked to draw them only where a point has moved by more than a centimeter or so, or anything
   * else of them changed: what is given every frame the same, or all but the same, costs no picture.
   */
  set(id: string, shapes: Shapes3 | undefined): void {
    const old = this.#groups.get(id)
    if (!shapes) {
      if (!old) return
      this.#groups.delete(id)
      this.#spareParts(old)
      return void repaint(this.#map)
    }
    // over what was given before them, as they were when they were made again with each
    const order = ++this.#order
    if (!old) {
      this.#groups.set(id, { shapes, asked: shapes, dirty: true, dpr: 0, turned: 0, order, anchor: undefined, lines: undefined, walls: undefined })
      return void repaint(this.#map)
    }
    old.order = order
    if (sameShapes(old.shapes, shapes)) return
    // kept even where it is not drawn for it: a picture drawn for anything else has them as they are
    old.shapes = shapes
    old.dirty = true
    if (sameShapes(old.asked, shapes, STILL_DEG, STILL_M)) return
    old.asked = shapes
    repaint(this.#map)
  }
  /** The lines of a name fade out round a place, which is asked for with each picture, by the camera it is drawn with; none ends that. */
  clear(id: string, of: (() => Clear | undefined) | undefined): void {
    if (of) this.#clear.set(id, of)
    else this.#clear.delete(id)
  }
  #spareParts(g: Group): void {
    if (g.lines) {
      if (this.#spare.lines.length < SPARE) this.#spare.lines.push(g.lines)
      else g.lines.dispose()
    }
    if (g.walls) {
      if (this.#spare.walls.length < SPARE) this.#spare.walls.push(g.walls)
      else g.walls.dispose()
    }
  }
  /** Writes a group's shapes into its parts, from their first place. */
  #write(g: Group, dpr: number, earth: Earth): void {
    g.dirty = false
    g.dpr = dpr
    g.turned = earth.turned
    // one through a place that there is not is left out: MapLibre throws at it
    let lines = (g.shapes.lines ?? []).filter((l) => l.path.every(onEarth)), walls = (g.shapes.walls ?? []).filter((w) => w.path.every(onEarth))
    // a long way goes round a globe, and not through it
    if (earth.round) {
      lines = lines.map((l) => (l.taper ? l : { ...l, path: inSteps(l.path) }))
      walls = walls.map((w) => ({ ...w, path: inSteps(w.path) }))
    }
    const first = anchorOf({ lines, walls })
    g.anchor = first && MercatorCoordinate.fromLngLat([first.lng, first.lat], 0)
    const anchor = g.anchor
    if (!anchor) {
      if (g.lines) g.lines.count = 0
      if (g.walls) g.walls.count = 0
      return
    }
    const from = earth.from(anchor.x, anchor.y)
    const at: At = (p, alt) => {
      const c = MercatorCoordinate.fromLngLat([p.lng, p.lat], drawnAlt(alt))
      return from(c.x, c.y, c.z)
    }
    if (lines.length || g.lines) (g.lines ??= this.#spare.lines.pop() ?? new LinePart()).fill(lines, at, dpr)
    if (walls.length || g.walls) (g.walls ??= this.#spare.walls.pop() ?? new WallPart()).fill(walls, at)
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    const earth = this.main = earthOf(args)
    const dpr = pixelRatio()
    const shown: Mesh[] = []
    for (const [id, g] of this.#groups) {
      if (g.dirty || g.dpr !== dpr || g.turned !== earth.turned) this.#write(g, dpr, earth)
      if (!g.anchor) continue
      const place = multiply(earth.near(g.anchor.x, g.anchor.y), [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, g.anchor.x, g.anchor.y, 0, 1])
      if (g.lines) {
        g.lines.mesh.renderOrder = g.order
        g.lines.mesh.material.depthTest = !g.shapes.over
      }
      if (g.walls) g.walls.mesh.renderOrder = g.order - WALLS_FIRST
      if (g.lines) {
        const u = g.lines.mesh.material.uniforms as { about: { value: Vector3 }; clear: { value: Vector2 } }, c = this.#clear.get(id)?.()
        if (c) {
          const about = MercatorCoordinate.fromLngLat([c.at.lng, c.at.lat], drawnAlt(c.at.alt)), meter = about.meterInMercatorCoordinateUnits()
          u.about.value.set(...earth.from(g.anchor.x, g.anchor.y)(about.x, about.y, about.z))
          u.clear.value.set(c.none * meter, c.whole * meter)
        } else u.clear.value.set(0, 0)
      }
      for (const part of [g.lines, g.walls]) {
        if (!part?.count) continue
        const u = part.mesh.material.uniforms as { place: { value: Matrix4 }; size?: { value: Vector2 }; near?: { value: number } }
        u.place.value.fromArray(place)
        u.size?.value.set(gl.drawingBufferWidth, gl.drawingBufferHeight)
        if (u.near) u.near.value = args.nearZ
        shown.push(part.mesh)
      }
    }
    if (shown.length) {
      this.#scene.children = shown
      rendererOf(this.#map, gl).render(this.#scene, this.#camera)
    }
    for (const each of this.onDraw) each()
  }
}

const scenes = new WeakMap<GlMap, Scene3D>()
/** The map's own; its layer is put over the others, and again should a new style have taken it away. */
export function sceneOf(map: GlMap): Scene3D {
  let s = scenes.get(map)
  if (!s) scenes.set(map, (s = new Scene3D(map)))
  try { if (!map.getLayer(s.id)) map.addLayer(s) } catch { /* the map is gone, or between two styles */ }
  return s
}
/** Where a place at a height is on the map's screen, in its own pixels; undefined behind the eye and before the first picture. */
export function project3(map: GlMap, p: Point3): { x: number; y: number } | undefined {
  const earth = scenes.get(map)?.main
  if (!earth || !onEarth(p)) return undefined
  const c = MercatorCoordinate.fromLngLat([p.lng, p.lat], drawnAlt(p.alt)), [x, y, , w] = earth.through(c.x, c.y, c.z)
  if (w <= 0 || earth.behind(c.x, c.y)) return undefined
  const { clientWidth, clientHeight } = map.getContainer()
  return { x: ((x / w + 1) / 2) * clientWidth, y: ((1 - y / w) / 2) * clientHeight }
}

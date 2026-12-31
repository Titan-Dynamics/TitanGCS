/**
 * The aircraft around as flat pictures, with Limited (quality.ts): lying on the map, as large and in the same color as their
 * models would be, all of them drawn at once from one picture (airspace/sheet.ts). A model is thousands of triangles, drawn
 * three times.
 */
import { CanvasTexture, DynamicDrawUsage, GLSL3, InstancedBufferAttribute, InstancedBufferGeometry, BufferAttribute, LinearFilter, LinearMipmapLinearFilter, Mesh, RawShaderMaterial, Vector3, type IUniform } from 'three'
import type { Mat4 } from '@tgcs/core/map3d/matrix.ts'
import { cellOf, SHEET } from '../airspace/sheet.ts'

/**
 * `place`: a picture's middle, its nose to +y and its side from -1 to 1, to the screen. `alt`: how high it is, in meters. `seen`:
 * how much of it is, 0 to 1. `edged`: with the dark line round it.
 */
export interface Flat { name: string; place: Mat4; alt: number; tint: readonly number[]; seen: number; edged: boolean }

const vertex = `precision highp float;
in vec3 position;
in mat4 place;
in vec4 tint;
in vec3 cell;
out vec2 vAt;
flat out vec4 vTint;
flat out vec3 vCell; // its column, its row, and whether it has its edge
void main() {
  // a little over its picture, for the edge round what reaches to its side
  vAt = position.xy * 1.12;
  vTint = tint;
  vCell = cell;
  gl_Position = place * vec4(vAt, 0.0, 1.0);
}`
const fragment = `precision highp float;
in vec2 vAt;
flat in vec4 vTint;
flat in vec3 vCell;
uniform sampler2D sheet;
uniform vec3 casing;
uniform float edge; // the dark line round it, in the screen's pixels
out vec4 color;
const vec2 CELLS = vec2(${SHEET.columns}.0, ${SHEET.rows}.0);
// what its picture has there, as much of its color as it is seen; past its side nothing
vec4 of(vec2 p) {
  vec2 q = clamp(p * 0.5 + 0.5, ${(0.5 / SHEET.side).toFixed(6)}, ${(1 - 0.5 / SHEET.side).toFixed(6)});
  return texture(sheet, vec2((vCell.x + q.x) / CELLS.x, 1.0 - (vCell.y + 1.0 - q.y) / CELLS.y));
}
void main() {
  vec4 own = of(vAt);
  vec2 x = dFdx(vAt) * edge, y = dFdy(vAt) * edge;
  float near = max(max(max(of(vAt + x).a, of(vAt - x).a), max(of(vAt + y).a, of(vAt - y).a)),
    max(max(of(vAt + (x + y) * 0.7).a, of(vAt - (x + y) * 0.7).a), max(of(vAt + (x - y) * 0.7).a, of(vAt - (x - y) * 0.7).a)));
  // round the body alone, and not round a rotor, which is seen through
  float line = smoothstep(0.45, 0.75, near) * (1.0 - own.a) * vCell.z;
  color = vec4(own.rgb * vTint.rgb + casing * line, own.a + line) * vTint.a;
  if (color.a < 0.004) discard;
}`

/** The sheet with its smaller copies, each picture made smaller by itself, or it would have its neighbors' at its side. */
function copies(image: HTMLImageElement): HTMLCanvasElement[] {
  return [1, 2, 4].map((by) => {
    const side = SHEET.side / by, canvas = Object.assign(document.createElement('canvas'), { width: side * SHEET.columns, height: side * SHEET.rows }), to = canvas.getContext('2d')!
    to.imageSmoothingQuality = 'high'
    for (let r = 0; r < SHEET.rows; r++) for (let c = 0; c < SHEET.columns; c++) to.drawImage(image, c * SHEET.side, r * SHEET.side, SHEET.side, SHEET.side, c * side, r * side, side, side)
    return canvas
  })
}
let sheet: Promise<HTMLCanvasElement[]> | undefined
const load = (): Promise<HTMLCanvasElement[]> => (sheet ??= (async () => {
  const image = new Image()
  image.src = SHEET.url
  await image.decode()
  return copies(image)
})())

/** a place, a color with how much is seen, and a picture's column and row with whether it has its edge */
const EACH = [16, 4, 3] as const

export class FlatAircraft {
  readonly #material = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: vertex, fragmentShader: fragment, transparent: true, premultipliedAlpha: true, depthTest: false, depthWrite: false,
    uniforms: { sheet: { value: null }, casing: { value: new Vector3() }, edge: { value: 1 } } satisfies Record<string, IUniform>,
  })
  readonly #mesh = Object.assign(new Mesh(new InstancedBufferGeometry(), this.#material), { frustumCulled: false, matrixAutoUpdate: false, renderOrder: 2 })
  #room = 0
  #texture: CanvasTexture | undefined
  #gone = false

  /** `loaded`: called once the picture has come. */
  constructor(loaded: () => void) {
    this.#fit(16)
    load().then((mipmaps) => {
      if (this.#gone) return
      const t = (this.#texture = Object.assign(new CanvasTexture(mipmaps[0]!), { generateMipmaps: false, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, premultiplyAlpha: true }))
      t.mipmaps = mipmaps as unknown as typeof t.mipmaps
      this.#material.uniforms['sheet']!.value = t
      loaded()
    }).catch((e: unknown) => { console.warn('The pictures of the aircraft were not loaded', e) })
  }
  #fit(room: number): void {
    this.#room = room
    this.#mesh.geometry.dispose()
    const g = (this.#mesh.geometry = new InstancedBufferGeometry())
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)).setIndex([0, 1, 2, 2, 1, 3])
    ;(['place', 'tint', 'cell'] as const).forEach((name, i) => g.setAttribute(name, new InstancedBufferAttribute(new Float32Array(room * EACH[i]!), EACH[i]!).setUsage(DynamicDrawUsage)))
  }
  /** A mesh of all of them, the higher over the lower; none before the picture has come. `casing`: the map's dark edge, 0 to 1, `edge` pixels wide. */
  of(all: readonly Flat[], casing: readonly number[], edge: number): Mesh | undefined {
    if (!this.#texture || !all.length) return undefined
    if (all.length > this.#room) this.#fit(all.length * 2)
    const g = this.#mesh.geometry, [place, tint, cell] = ['place', 'tint', 'cell'].map((name) => g.getAttribute(name) as InstancedBufferAttribute)
    all.toSorted((a, b) => a.alt - b.alt).forEach((a, i) => {
      place!.array.set(a.place, i * 16)
      tint!.array.set([a.tint[0]!, a.tint[1]!, a.tint[2]!, a.seen], i * 4)
      cell!.array.set([...cellOf(a.name), a.edged ? 1 : 0], i * 3)
    })
    for (const a of [place!, tint!, cell!]) a.needsUpdate = true
    ;(g as InstancedBufferGeometry).instanceCount = all.length
    const u = this.#material.uniforms as { casing: { value: Vector3 }; edge: { value: number } }
    u.casing.value.set(casing[0]!, casing[1]!, casing[2]!)
    u.edge.value = edge
    return this.#mesh
  }
  dispose(): void {
    this.#gone = true
    this.#mesh.geometry.dispose()
    this.#material.dispose()
    this.#texture?.dispose()
  }
}

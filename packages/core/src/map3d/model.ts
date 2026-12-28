/** The vehicles' models: which one each type has (core/data/models/*.glb), and a model's triangles in the map's axes, from such a file or from a person's own STL file. */
import { MAV_TYPE } from '../mavlink/generated/enums.ts'

export const MODEL_NAMES = ['plane', 'quadplane', 'quadrotor', 'hexarotor', 'octorotor', 'tricopter', 'coaxial', 'dodecarotor', 'copter', 'helicopter', 'rover', 'boat', 'sub'] as const
export type ModelName = (typeof MODEL_NAMES)[number]

const T = MAV_TYPE
/** each multirotor its own, and "copter" for one there is none of */
const MULTIROTORS: ReadonlyMap<number, ModelName> = new Map([
  [T.QUADROTOR, 'quadrotor'], [T.HEXAROTOR, 'hexarotor'], [T.OCTOROTOR, 'octorotor'], [T.TRICOPTER, 'tricopter'], [T.COAXIAL, 'coaxial'], [T.DODECAROTOR, 'dodecarotor'],
  [T.DECAROTOR, 'copter'], [T.GENERIC_MULTIROTOR, 'copter'],
])
const VTOLS: ReadonlySet<number> = new Set(Object.entries(T).flatMap(([name, type]) => (name.startsWith('VTOL_') ? [type as number] : [])))
/** `quadEnabled`: Q_ENABLE is 1, for a quadplane that says it is a plane. */
export function modelFor(type: number, quadEnabled: boolean): ModelName {
  const multirotor = MULTIROTORS.get(type)
  if (multirotor) return multirotor
  if (VTOLS.has(type)) return 'quadplane'
  switch (type) {
    case T.HELICOPTER: return 'helicopter'
    case T.GROUND_ROVER: return 'rover'
    case T.SURFACE_BOAT: return 'boat'
    case T.SUBMARINE: return 'sub'
    default: return type === T.FIXED_WING && quadEnabled ? 'quadplane' : 'plane'
  }
}

/** x, y, z of three corners for each triangle, in millimeters; the nose along +y, right +x, up +z */
export type Triangles = Float32Array

/** What a corner's part is drawn in: the first of the model's two colors, the second, or its own, which nothing changes. */
export const PRIMARY = 0, SECONDARY = 1, OWN = 2
/**
 * A model as it is drawn: its triangles, the way each of their corners faces, the part of each (PRIMARY, SECONDARY or OWN)
 * with the color the file gives it (red, green and blue of 0 to 255), and the triangles of the
 * see-through discs where its rotors turn, with their color and how solid they are (0 to 1), as the file has them.
 */
export interface VehicleModel { points: Triangles; normals: Float32Array; parts: Uint8Array; colors: Uint8Array; discs: Triangles; disc: readonly number[] }
/** A list of triangles by its corners and their order, with its material's name and color, as light (linear, 0 to 1), and how solid it is: a part of a GLB file (map/airspace/glb.ts). */
export interface ModelMesh { material: string; color: readonly number[]; position: Float32Array; /** the way each corner faces, where the file says */ normal?: Float32Array | undefined; index: Uint32Array }

/** a part of light, 0 to 1, as a screen's 0 to 255 */
const screen = (v: number): number => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
/** White is the model's first color and black its second. Any other, a logo's or a camera's however near to those, stays as the file has it. */
const partOf = (rgb: readonly number[]): number => (rgb.every((v) => v === 255) ? PRIMARY : rgb.every((v) => v === 0) ? SECONDARY : OWN)

/**
 * A model of a GLB file, made in glTF's axes (+y up, the nose to +z, x to the left) and in meters, in the map's: millimeters,
 * the nose along +y, right +x and up +z. Its parts by their material's color (partOf), but for "disc", a see-through disc.
 * Throws where a corner is not there or not a number.
 */
export function glbModel(meshes: readonly ModelMesh[]): VehicleModel {
  const isDisc = (m: ModelMesh) => m.material === 'disc'
  const solid = meshes.filter((m) => !isDisc(m)), discs = meshes.filter(isDisc)
  const corners = (list: readonly ModelMesh[]) => list.reduce((n, m) => n + m.index.length, 0)
  const parts = new Uint8Array(corners(solid)), colors = new Uint8Array(parts.length * 3)
  const facing = new Float32Array(parts.length * 3), faced = solid.every((m) => m.normal)
  /** each corner of each triangle in turn, turned, and the body's with its part and the way it faces */
  const put = (list: readonly ModelMesh[], out: Float32Array, body: boolean) => {
    let at = 0
    for (const m of list) {
      const p = m.position, rgb = m.color.slice(0, 3).map(screen), part = partOf(rgb)
      for (const i of m.index) {
        out[at * 3] = -p[i * 3]! * 1000
        out[at * 3 + 1] = p[i * 3 + 2]! * 1000
        out[at * 3 + 2] = p[i * 3 + 1]! * 1000
        if (body) {
          parts[at] = part
          colors.set(rgb, at * 3)
          if (m.normal) facing.set([-m.normal[i * 3]!, m.normal[i * 3 + 2]!, m.normal[i * 3 + 1]!], at * 3)
        }
        at++
      }
    }
    return checked(out, 'This model has corners that are not there')
  }
  const points = put(solid, new Float32Array(parts.length * 3), true)
  return { points, normals: faced ? facing : flatNormals(points), parts, colors, discs: put(discs, new Float32Array(corners(discs) * 3), false), disc: [...(discs[0]?.color.slice(0, 3) ?? [1, 1, 1]).map((v) => screen(v) / 255), discs[0]?.color[3] ?? 1] }
}
/** A person's own STL file as a model: all of it in the first color, with no discs. */
export function stlModel(bytes: Uint8Array): VehicleModel {
  const points = parseStl(bytes)
  return { points, normals: flatNormals(points), parts: new Uint8Array(points.length / 3), colors: new Uint8Array(points.length), discs: new Float32Array(0), disc: [1, 1, 1, 1] }
}

/** An STL file, text or binary, turned by -90° about the vertical. Throws when it is none. */
export function parseStl(bytes: Uint8Array): Triangles {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  // a binary one may start with "solid" too, so the size decides
  const count = bytes.length >= 84 ? view.getUint32(80, true) : 0
  if (count > 0 && bytes.length === 84 + count * 50) {
    const out = new Float32Array(count * 9)
    for (let t = 0; t < count; t++)
      for (let k = 0; k < 9; k += 3) {
        const at = 84 + t * 50 + 12 + k * 4
        turned(out, t * 9 + k, view.getFloat32(at, true), view.getFloat32(at + 4, true), view.getFloat32(at + 8, true))
      }
    return checked(out, STL_NUMBERS)
  }
  const values: number[] = []
  const text = new TextDecoder().decode(bytes)
  for (const m of text.matchAll(/\bvertex\s+(\S+)\s+(\S+)\s+(\S+)/g)) values.push(Number(m[1]), Number(m[2]), Number(m[3]))
  if (values.length === 0 || values.length % 9 !== 0) throw new Error('This is not an STL file')
  const out = new Float32Array(values.length)
  for (let i = 0; i < values.length; i += 3) turned(out, i, values[i]!, values[i + 1]!, values[i + 2]!)
  return checked(out, STL_NUMBERS)
}
const STL_NUMBERS = 'This STL file has corners that are not numbers'
function turned(out: Float32Array, at: number, x: number, y: number, z: number): void {
  out[at] = y
  out[at + 1] = -x
  out[at + 2] = z
}
function checked(t: Float32Array, why: string): Float32Array {
  if (!t.every(Number.isFinite)) throw new Error(why)
  return t
}

/** A normal for each corner of a model that comes without its own: its triangle's, so that each face is lit flat. */
export function flatNormals(t: Triangles): Float32Array {
  const out = new Float32Array(t.length)
  for (let i = 0; i + 8 < t.length; i += 9) {
    const ax = t[i + 3]! - t[i]!, ay = t[i + 4]! - t[i + 1]!, az = t[i + 5]! - t[i + 2]!
    const bx = t[i + 6]! - t[i]!, by = t[i + 7]! - t[i + 1]!, bz = t[i + 8]! - t[i + 2]!
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx
    const l = Math.hypot(x, y, z) || 1
    for (let k = 0; k < 9; k += 3) out.set([x / l, y / l, z / l], i + k)
  }
  return out
}

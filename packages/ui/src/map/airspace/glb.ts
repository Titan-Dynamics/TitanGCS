/**
 * The meshes of a GLB file (glTF 2.0, binary): each one's name, its material's name and color, the corners of its triangles and their order.
 * Only what the app's models have is read: lists of triangles, float corners, indices of 8, 16 or 32 bits, in the file's own
 * buffer, and no node's move or turn. The glTF 2.0 specification, "GLB File Format Specification", "Accessors" and "Materials".
 */
export interface GlbMesh { name: string; /** its material's name, empty without one */ material: string; /** its material's, as light (linear, 0 to 1), and how solid it is: white without one */ color: readonly number[]; position: Float32Array; /** the way each corner faces, where the file says */ normal: Float32Array | undefined; index: Uint32Array }

const JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942
const FLOAT = 5126, SIZES: Readonly<Record<number, number>> = { 5121: 1, 5123: 2, 5125: 4, 5126: 4 }
interface Accessor { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string }
interface View { byteOffset?: number; byteLength: number; byteStride?: number }
interface Gltf {
  meshes?: { name?: string; primitives: { attributes: { POSITION: number; NORMAL?: number }; indices?: number; mode?: number; material?: number }[] }[]
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[] } }[]
  accessors: Accessor[]
  bufferViews: View[]
}

/** A list of triangles for each part of each mesh, a part being of one material. */
export function readGlb(bytes: Uint8Array): GlbMesh[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || v.getUint32(0, true) !== 0x46546c67 || v.getUint32(4, true) !== 2) throw new Error('Not a GLB file')
  let gltf: Gltf | undefined, bin: Uint8Array | undefined
  for (let o = 12; o + 8 <= Math.min(bytes.length, v.getUint32(8, true));) {
    const length = v.getUint32(o, true), type = v.getUint32(o + 4, true), data = bytes.subarray(o + 8, o + 8 + length)
    if (type === JSON_CHUNK) gltf = JSON.parse(new TextDecoder().decode(data)) as Gltf
    else if (type === BIN_CHUNK) bin = data
    o += 8 + length
  }
  if (!gltf || !bin) throw new Error('A GLB file without its parts')
  const { accessors, bufferViews, materials = [] } = gltf, buffer = bin
  /** an accessor's values, `width` to an element */
  const values = (i: number, width: number): number[] => {
    const a = accessors[i]!, view = bufferViews[a.bufferView]!, size = SIZES[a.componentType]
    if (!size) throw new Error(`An accessor of type ${a.componentType}`)
    const stride = view.byteStride ?? size * width, start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0), out: number[] = []
    const d = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength)
    for (let e = 0; e < a.count; e++) for (let c = 0; c < width; c++) {
      const at = start + e * stride + c * size
      out.push(a.componentType === FLOAT ? d.getFloat32(at, true) : size === 1 ? d.getUint8(at) : size === 2 ? d.getUint16(at, true) : d.getUint32(at, true))
    }
    return out
  }
  return (gltf.meshes ?? []).flatMap((m) => m.primitives.filter((p) => (p.mode ?? 4) === 4).map((p) => {
    const position = Float32Array.from(values(p.attributes.POSITION, 3))
    const index = p.indices === undefined ? Uint32Array.from({ length: position.length / 3 }, (_, i) => i) : Uint32Array.from(values(p.indices, 1))
    const made = p.material === undefined ? undefined : materials[p.material]
    return { name: m.name ?? '', material: made?.name ?? '', color: made?.pbrMetallicRoughness?.baseColorFactor ?? [1, 1, 1, 1], position, normal: p.attributes.NORMAL === undefined ? undefined : Float32Array.from(values(p.attributes.NORMAL, 3)), index }
  }))
}

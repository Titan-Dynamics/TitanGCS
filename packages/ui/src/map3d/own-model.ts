/**
 * A person's own GLB file as it was made: its shapes where the file has them, with its own colors and pictures, which no
 * setting or theme changes. three's loader reads it, as such a file may have what the app's own models never do (glb.ts): parts
 * that are moved and turned, pictures, colors at the corners. It is drawn at rest, without its animations.
 */
import { BufferAttribute, BufferGeometry, Matrix3, Matrix4, TextureLoader, Vector2, Vector3, type Color, type Material, type Mesh, type Object3D, type Texture } from 'three'
import { flatNormals } from '@tgcs/core/map3d/model.ts'
import type { Look, ModelShapes } from './sources.ts'

/** glTF's axes and meters (+y up, the nose to +z, x to the left) to a model's: millimeters, the nose along +y, right +x and up +z */
const TURN = new Matrix4().set(-1000, 0, 0, 0, 0, 0, 1000, 0, 0, 1000, 0, 0, 0, 0, 0, 1)

/** what the loader's materials have, of every kind it makes */
type Made = Material & { color?: Color; map?: Texture | null }
const lookOf = (m: Made): Look => ({
  color: m.color ? [m.color.r, m.color.g, m.color.b] : [1, 1, 1], opacity: m.opacity, map: m.map ?? undefined, cutoff: m.alphaTest, clear: m.transparent,
})

/** All of a scene's triangles as one shape, those of one material together, in a group of their own. */
export function shapesOf(scene: Object3D): ModelShapes {
  scene.updateMatrixWorld(true)
  const by = new Map<Material, Mesh[]>()
  scene.traverseVisible((o) => {
    const mesh = o as Mesh
    if (!mesh.isMesh || !mesh.geometry.getAttribute('position')) return
    const m = mesh.material as Material
    by.set(m, [...(by.get(m) ?? []), mesh])
  })
  const cornersOf = (g: BufferGeometry) => { const n = g.index?.count ?? g.getAttribute('position').count; return n - (n % 3) }
  const count = [...by.values()].flat().reduce((n, m) => n + cornersOf(m.geometry), 0)
  if (!count) throw new Error('There is nothing to draw in this file')
  const points = new Float32Array(count * 3), normals = new Float32Array(count * 3), uvs = new Float32Array(count * 2), tints = new Float32Array(count * 4).fill(1)
  const body = new BufferGeometry(), looks: Look[] = []
  const v = new Vector3(), uv = new Vector2(), place = new Matrix4(), turn = new Matrix3()
  let at = 0
  for (const [material, meshes] of by) {
    const look = lookOf(material), first = at
    look.map?.updateMatrix()
    for (const mesh of meshes) {
      const g = mesh.geometry, corners = cornersOf(g), start = at
      const normal = g.getAttribute('normal'), tint = g.getAttribute('color'), on = look.map && g.getAttribute(look.map.channel ? `uv${look.map.channel}` : 'uv')
      place.multiplyMatrices(TURN, mesh.matrixWorld)
      turn.getNormalMatrix(place)
      for (let c = 0; c < corners; c++, at++) {
        const i = g.index ? g.index.getX(c) : c
        mesh.getVertexPosition(i, v).applyMatrix4(place).toArray(points, at * 3)
        if (normal) v.fromBufferAttribute(normal, i).applyMatrix3(turn).normalize().toArray(normals, at * 3)
        if (tint) tints.set([tint.getX(i), tint.getY(i), tint.getZ(i), tint.itemSize > 3 ? tint.getW(i) : 1], at * 4)
        if (on) uv.set(on.getX(i), on.getY(i)).applyMatrix3(look.map!.matrix).toArray(uvs, at * 2)
      }
      // without its own, each face is lit flat
      if (!normal) normals.set(flatNormals(points.subarray(start * 3, at * 3)), start * 3)
    }
    body.addGroup(first, at - first, looks.push(look) - 1)
  }
  if (!points.every(Number.isFinite)) throw new Error('This model has corners that are not there')
  body.setAttribute('position', new BufferAttribute(points, 3)).setAttribute('normal', new BufferAttribute(normals, 3))
    .setAttribute('uv', new BufferAttribute(uvs, 2)).setAttribute('tint', new BufferAttribute(tints, 4))
  return { body, discs: undefined, looks }
}

export async function ownModel(data: Uint8Array): Promise<ModelShapes> {
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js')
  const loader = new GLTFLoader()
  // its pictures as images: the other way it has asks the page to fetch them, which the app's page may not
  loader.register((parser) => {
    parser.textureLoader = new TextureLoader(loader.manager)
    return { name: 'pictures as images' }
  })
  return shapesOf((await loader.parseAsync(data.slice().buffer, '')).scene)
}

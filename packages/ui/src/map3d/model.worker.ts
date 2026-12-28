/** Reads a vehicle's model, the one for its type or the person's own STL file, away from the interface. */
import { flatNormals, glbModel, stlModel, type VehicleModel } from '@tgcs/core/map3d/model.ts'
import { readGlb } from '../map/airspace/glb.ts'

export type Job = { kind: 'model'; url: string } | { kind: 'stl'; data: Uint8Array }
type Asked = Job & { id: number }
/** with a normal for each corner of its triangles, their face's */
export interface Model extends VehicleModel { normals: Float32Array }
export interface Answer { id: number; value?: Model; error?: string }

self.onmessage = ({ data }: MessageEvent<Asked>) => {
  void read(data).then(
    (value) => self.postMessage({ id: data.id, value } satisfies Answer, { transfer: [value.points, value.normals, value.parts, value.discs].map((a) => a.buffer as ArrayBuffer) }),
    (e: unknown) => self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) } satisfies Answer),
  )
}
async function read(job: Job): Promise<Model> {
  const model = job.kind === 'stl' ? stlModel(job.data) : glbModel(readGlb(new Uint8Array(await (await fetch(job.url)).arrayBuffer())))
  return { ...model, normals: flatNormals(model.points) }
}

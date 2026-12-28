/** Reads a vehicle's model, TP's for its type or the person's own STL file, away from the interface. */
import { flatNormals, parseStl, unpackModel } from '@tgcs/core/map3d/model.ts'

export type Job = { kind: 'model'; url: string } | { kind: 'stl'; data: Uint8Array }
type Asked = Job & { id: number }
export interface Model { points: Float32Array; normals: Float32Array }
export interface Answer { id: number; value?: Model; error?: string }

self.onmessage = ({ data }: MessageEvent<Asked>) => {
  void read(data).then(
    (value) => self.postMessage({ id: data.id, value } satisfies Answer, { transfer: [value.points.buffer as ArrayBuffer, value.normals.buffer as ArrayBuffer] }),
    (e: unknown) => self.postMessage({ id: data.id, error: e instanceof Error ? e.message : String(e) } satisfies Answer),
  )
}
async function read(job: Job): Promise<Model> {
  const points = job.kind === 'stl' ? parseStl(job.data) : unpackModel(await (await fetch(job.url)).arrayBuffer())
  return { points, normals: flatNormals(points) }
}

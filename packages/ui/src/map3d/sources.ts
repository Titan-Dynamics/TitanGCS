/** Where the vehicles' models come from: the one for each type (core/data/models), or the person's own STL file, read in workers. */
import { BufferAttribute, BufferGeometry, type Texture } from 'three'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import type { Answer, Job, Model } from './model.worker.ts'

const files = import.meta.glob<string>('../../../core/data/models/*.glb', { eager: true, query: '?url', import: 'default' })
export const modelUrl = (name: ModelName): string => files[`../../../core/data/models/${name}.glb`]!

/** How a material of a person's own GLB file looks: its color as light (linear, 0 to 1), and its picture. */
export interface Look {
  color: readonly [number, number, number]
  opacity: number
  map: Texture | undefined
  /** where less of it than this is seen, there is none */
  cutoff: number
  /** it is seen through */
  clear: boolean
}
/**
 * A model to draw: its body, with the part of each corner (`part`, 0 for the first color, 1 for the second and
 * 2 for the file's own, which is `own`), and the see-through discs where its rotors turn, where it has them. A person's own GLB file has `looks` instead of
 * parts: one for each of its body's groups (own-model.ts).
 */
export interface ModelShapes { body: BufferGeometry; discs: BufferGeometry | undefined; /** the discs' color and how solid they are, 0 to 1, as the file has them */ disc?: readonly number[]; looks?: readonly Look[] }

export class MapSources {
  /** made when the first model is asked for: an STL file can be large, and is read away from the interface. Up to four, taken in turn, so that one large file doesn't hold up the others' models. */
  #workers: Worker[] | undefined
  readonly #waiting = new Map<number, { done(v: Model): void; fail(e: Error): void }>()
  #next = 0

  #start(): Worker[] {
    return Array.from({ length: Math.max(1, Math.min(4, Math.floor(navigator.hardwareConcurrency / 2))) }, () => this.#one())
  }
  #one(): Worker {
    const w = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module', name: '3D models' })
    w.onmessage = ({ data }: MessageEvent<Answer>) => {
      const asked = this.#waiting.get(data.id)
      this.#waiting.delete(data.id)
      if (data.error === undefined) asked?.done(data.value!)
      else asked?.fail(new Error(data.error))
    }
    w.onerror = (e) => {
      for (const a of this.#waiting.values()) a.fail(new Error(e.message || 'The 3D map\'s worker failed'))
      this.#waiting.clear()
    }
    return w
  }
  async model(from: { url: string } | { data: Uint8Array }): Promise<ModelShapes> {
    const job: Job = 'url' in from ? { kind: 'model', url: new URL(from.url, location.href).href } : { kind: 'stl', data: from.data }
    const workers = (this.#workers ??= this.#start()), id = this.#next++, worker = workers[id % workers.length]!
    const { points, normals, parts, colors, discs, disc } = await new Promise<Model>((done, fail) => {
      this.#waiting.set(id, { done, fail })
      worker.postMessage({ ...job, id })
    })
    const body = new BufferGeometry().setAttribute('position', new BufferAttribute(points, 3)).setAttribute('normal', new BufferAttribute(normals, 3))
      .setAttribute('part', new BufferAttribute(parts, 1)).setAttribute('own', new BufferAttribute(colors, 3, true))
    return { body, disc, discs: discs.length ? new BufferGeometry().setAttribute('position', new BufferAttribute(discs, 3)) : undefined }
  }
}

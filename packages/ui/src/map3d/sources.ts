/** Where the vehicles' models come from: TP's for each type, or the person's own STL file, read in workers. */
import { BufferAttribute, BufferGeometry } from 'three'
import type { ModelName } from '@tgcs/core/map3d/model.ts'
import type { Answer, Job, Model } from './model.worker.ts'

const files = import.meta.glob<string>('./assets/*.bin', { eager: true, query: '?url', import: 'default' })
export const modelUrl = (name: ModelName): string => files[`./assets/${name}.bin`]!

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
  async model(from: { url: string } | { data: Uint8Array }): Promise<BufferGeometry> {
    const job: Job = 'url' in from ? { kind: 'model', url: new URL(from.url, location.href).href } : { kind: 'stl', data: from.data }
    const workers = (this.#workers ??= this.#start()), id = this.#next++, worker = workers[id % workers.length]!
    const { points, normals } = await new Promise<Model>((done, fail) => {
      this.#waiting.set(id, { done, fail })
      worker.postMessage({ ...job, id })
    })
    return new BufferGeometry().setAttribute('position', new BufferAttribute(points, 3)).setAttribute('normal', new BufferAttribute(normals, 3))
  }
}

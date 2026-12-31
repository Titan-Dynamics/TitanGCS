import { Buffer } from 'buffer'
import { deflateSync, gunzipSync as gunzipAll, inflateSync, unzlibSync } from 'fflate'

interface Limit { maxOutputLength?: number }
function limited(b: Uint8Array, { maxOutputLength = Infinity }: Limit): Buffer {
  if (b.length > maxOutputLength) throw new RangeError(`Cannot create a Buffer larger than ${maxOutputLength} bytes`)
  return Buffer.from(b.buffer, b.byteOffset, b.length)
}
export const gunzipSync = (b: Uint8Array, o: Limit = {}): Buffer => limited(gunzipAll(b), o)
export const inflateRawSync = (b: Uint8Array, o: Limit = {}): Buffer => limited(inflateSync(b), o)
export const deflateRawSync = (b: Uint8Array): Buffer => limited(deflateSync(b), {})

type Done = (e: Error | null, b?: Buffer) => void
const later = (work: (b: Uint8Array, o: Limit) => Buffer) => (b: Uint8Array, o: Limit | Done, done?: Done): void => {
  const answer = (typeof o === 'function' ? o : done)!
  queueMicrotask(() => {
    let r: Buffer
    try {
      r = work(b, typeof o === 'function' ? {} : o)
    } catch (e) {
      return answer(e as Error)
    }
    answer(null, r)
  })
}
export const gunzip = later(gunzipSync)
export const inflateRaw = later(inflateRawSync)
export const inflate = later((b: Uint8Array) => limited(unzlibSync(b), {}))

export { crc32 } from '@tgcs/core/util/crc.ts'

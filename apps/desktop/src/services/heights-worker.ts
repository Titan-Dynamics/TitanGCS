/** A thread that unpacks Mapzen's height tiles (heights.ts). */
import { parentPort } from 'node:worker_threads'
import { readHeights } from '@tgcs/services/elevation/mapzen.ts'

parentPort!.on('message', ({ id, png, zoom }: { id: number; png: Uint8Array; zoom: number }) => {
  readHeights(png, zoom).then(
    (tile) => parentPort!.postMessage({ id, data: tile?.data }, tile ? [tile.data.buffer as ArrayBuffer] : []),
    (e: unknown) => parentPort!.postMessage({ id, error: String(e) }),
  )
})

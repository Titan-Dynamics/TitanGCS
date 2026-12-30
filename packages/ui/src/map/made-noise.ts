/** The noise the map's Decorative clouds are made of (made-clouds.ts), once for all maps: made as it is first asked for. */
let picture: Uint8Array | undefined
let waiting: Set<() => void> | undefined

/** The picture, or nothing yet: `then` is called as it comes. */
export function madeNoise(then: () => void): Uint8Array | undefined {
  if (picture) return picture
  if (waiting) return void waiting.add(then)
  waiting = new Set([then])
  const w = new Worker(new URL('./noise.worker.ts', import.meta.url), { type: 'module', name: 'Clouds' })
  w.onmessage = ({ data }: MessageEvent<Uint8Array>) => {
    picture = data
    w.terminate()
    for (const f of waiting ?? []) f()
    waiting?.clear()
  }
  w.onerror = (e) => { console.error(`The clouds weren't made: ${e.message}`); w.terminate() }
  return undefined
}

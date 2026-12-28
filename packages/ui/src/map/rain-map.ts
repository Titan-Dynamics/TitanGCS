import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGFormat, Vector3, type IUniform } from 'three'
import type { Map as GlMap } from 'maplibre-gl'
import { squareAt } from './cloud-map.ts'
import { echoAt, STORM, STEPS, type Radar } from './radar.ts'

/** the radar's pictures there are, the widest first */
export interface Rains { world?: Radar | undefined; region?: Radar | undefined; local?: Radar | undefined }
const TIERS = ['world', 'region', 'local'] as const

const storms = new WeakMap<Radar, Float32Array>()
/** Where a picture has thunderstorms: x and y of the world, one after the other. */
export function stormsOf(r: Radar): Float32Array {
  let found = storms.get(r)
  if (!found) {
    const at: number[] = []
    for (let i = 0; i < r.size * r.size; i++) if (r.pixels[i * 2]! >= STORM * STEPS) at.push(r.left + (i % r.size + 0.5) / r.size * r.span, r.top + (Math.floor(i / r.size) + 0.5) / r.size * r.span)
    storms.set(r, found = Float32Array.from(at))
  }
  return found
}

/** the rain of each map while it is shown */
export const weatherRain = new WeakMap<GlMap, RainMap>()

/** The rain that radars measured, as it lies over the world: a place has the finest picture there is of it. */
export class RainMap {
  readonly #slots: ({ of: Radar; map: DataTexture } | undefined)[] = [undefined, undefined, undefined]
  readonly #none = new DataTexture(new Uint8Array(2), 1, 1, RGFormat)
  constructor() { this.#none.needsUpdate = true }
  set(rains: Rains): void {
    TIERS.forEach((tier, i) => {
      const of = rains[tier], have = this.#slots[i]
      if (have?.of === of) return
      have?.map.dispose()
      if (!of) return void (this.#slots[i] = undefined)
      const map = new DataTexture(of.pixels, of.size, of.size, RGFormat)
      map.magFilter = LinearFilter
      map.minFilter = LinearMipmapLinearFilter
      map.generateMipmaps = true
      map.needsUpdate = true
      this.#slots[i] = { of, map }
    })
  }
  /** What was measured at a place, in dBZ; nothing where no radar covers it. */
  at(x: number, y: number): number | undefined {
    for (let i = TIERS.length - 1; i >= 0; i--) {
      const slot = this.#slots[i], dbz = slot && echoAt(slot.of, x, y)
      if (dbz !== undefined) return dbz
    }
  }
  /** Where its thunderstorms are. */
  storms(): Float32Array[] { return this.#slots.flatMap((s) => (s ? [stormsOf(s.of)] : [])) }
  dispose(): void {
    for (const s of this.#slots) s?.map.dispose()
    this.#none.dispose()
  }
  /** The uniforms of the shader's part of this (weather-shaders.ts, radarMap). */
  static uniforms() {
    return {
      echo0: { value: null as DataTexture | null }, echo1: { value: null as DataTexture | null }, echo2: { value: null as DataTexture | null },
      echoes: { value: TIERS.map(() => new Vector3()) }, heard: { value: new Vector3() },
    } satisfies Record<string, IUniform>
  }
  /** Lays it under a plane whose middle is at x and y of the world, 1 of which is `unit` of it. */
  lay(u: ReturnType<typeof RainMap.uniforms>, x: number, y: number, unit: number): void {
    ;[u.echo0, u.echo1, u.echo2].forEach((echo, i) => {
      const slot = this.#slots[i]
      echo.value = slot?.map ?? this.#none
      if (slot) u.echoes.value[i]!.set(...squareAt(slot.of, x, y, unit))
      u.heard.value.setComponent(i, slot ? 1 : 0)
    })
  }
}

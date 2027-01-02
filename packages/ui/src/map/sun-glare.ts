/**
 * What a bright sun does to a picture: its rays past clouds and hills, the bloom about it, and the flare of a lens. Drawn over the
 * sky, the ground and the clouds, and under the vehicle and what is written on the map. Only where the sun is in the view or
 * just past its edge: anywhere else, by night and with Time of day Off nothing of it is drawn.
 */
import type { CustomLayerInterface, Map as GlMap } from 'maplibre-gl'
import {
  AddEquation, Camera, CustomBlending, FramebufferTexture, GLSL3, HalfFloatType, LinearFilter, Mesh, NoBlending, OneFactor, OneMinusDstColorFactor, PlaneGeometry, RawShaderMaterial, Scene, Vector2, Vector3,
  WebGLRenderTarget, type IUniform, type WebGLRenderer,
} from 'three'
import type { Light, Rgb } from '@tgcs/core/map3d/daylight.ts'
import type { Atmosphere, Drawn } from './atmosphere.ts'
import { fullVertex, glareFragment, raysFragment, sourceFragment, spreadFragment } from './atmosphere-shaders.ts'
import { cloudKind } from './cloud-setting.ts'
import { isFoggy } from './fog-layer.ts'
import { isReady, rendererOf } from './scene3d.ts'
import { onScreen } from './view-rays.ts'

export const GLARE = 'sun-glare'
/** how many of the screen's pixels each way are one of the light's, and of the bloom's */
const COARSE = 4, BLOOM = 8
/** how far past the screen's edge the sun still has rays in it, of half the screen */
const PAST = 0.5
/** the first drawing out goes a step of the second's (atmosphere-shaders.ts STEPS) */
const STEPS = 12

const ease = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/** How much glare there is with the sun at a place of the screen: `all` of it, 0..1, and of that the `lens`, which needs the sun in the picture. */
export function glareAt(at: readonly [number, number] | undefined, light: Pick<Light, 'sunAt' | 'night'>): { all: number; lens: number } {
  const out = at ? Math.max(Math.abs(at[0]), Math.abs(at[1])) : Infinity
  // it is gone as the sun is under the horizon, and by day a high one has less: the air it shines through is thin
  const up = light.sunAt[1] * 180 / Math.PI, all = (1 - ease(1, 1 + PAST, out)) * ease(-1, 0.5, up) * (1 - light.night) * (1 - 0.45 * ease(8, 35, up))
  return { all, lens: 1 - ease(0.92, 1.02, out) }
}
/** The color of the sun's light on the screen, its brightest part 1, and half way to white: a low sun's own turned the sky about it green, whose red has no room left. */
const hueOf = (sunlight: Rgb): [number, number, number] => {
  const most = Math.max(...sunlight, 1e-4)
  return sunlight.map((v) => ((v / most) ** (1 / 2.2) + 1) / 2) as [number, number, number]
}

function parts(sky: Drawn['uniforms']) {
  const geometry = new PlaneGeometry(2, 2), target = () => new WebGLRenderTarget(1, 1, { depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, type: HalfFloatType })
  const [light, half, rays, across, bloom] = [target(), target(), target(), target(), target()] as const
  const depth = { value: 0 }, sun = { value: new Vector2() }, sunlight = { value: new Vector3() }
  const source = { ...sky, depth, sunlight, frame: { value: null as FramebufferTexture | null }, weather: { value: 0 } }
  const drawn = { depth, sun, from: { value: light.texture }, reach: { value: 1 } }, spread = { depth, from: { value: light.texture }, way: { value: new Vector2() } }
  const over = { depth, sun, sunlight, high: sky.high, opened: sky.opened, u_disc: sky.u_disc, u_sunlight: sky.u_sunlight, frame: source.frame, sky: { value: light.texture }, ray0: sky.ray0, rayY: sky.rayY, rays: { value: rays.texture }, bloom: { value: bloom.texture }, wide: { value: 1 }, amount: { value: 0 }, lens: { value: 0 } }
  const pass = (fragmentShader: string, uniforms: Record<string, IUniform>, o: object = { blending: NoBlending }) => {
    const material = new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: fullVertex, fragmentShader, uniforms, forceSinglePass: true, depthTest: false, depthWrite: false, ...o }), scene = new Scene()
    scene.add(Object.assign(new Mesh(geometry, material), { frustumCulled: false }))
    return { scene, material }
  }
  const passes = {
    source: pass(sourceFragment, source), drawn: pass(raysFragment, drawn), spread: pass(spreadFragment, spread),
    over: pass(glareFragment, over, { transparent: true, blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneMinusDstColorFactor, blendDst: OneFactor }),
  }
  return {
    light, half, rays, across, bloom, source, drawn, spread, over, passes, sky,
    dispose: () => { for (const d of [geometry, light, half, rays, across, bloom, source.frame.value, ...Object.values(passes).map((p) => p.material)]) d?.dispose() },
  }
}

export class SunGlare implements CustomLayerInterface {
  readonly id = GLARE
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #sky: Atmosphere
  readonly #camera = new Camera()
  #parts: ReturnType<typeof parts> | undefined

  constructor(map: GlMap, sky: Atmosphere) {
    this.#map = map
    this.#sky = sky
  }
  onRemove(): void {
    this.#parts?.dispose()
    this.#parts = undefined
  }
  #into(renderer: WebGLRenderer, target: WebGLRenderTarget | null, scene: Scene): void {
    renderer.setRenderTarget(target)
    renderer.render(scene, this.#camera)
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext): void {
    const sky = this.#sky.drawn
    if (!sky) return
    const [round, up] = sky.light.sunAt, at = onScreen(sky.rays, [Math.cos(up) * Math.cos(round), Math.cos(up) * Math.sin(round), Math.sin(up)])
    const { all, lens } = glareAt(at, sky.light)
    if (!at || all * sky.amount <= 0.002) return
    const map = this.#map, renderer = rendererOf(map, gl), width = gl.drawingBufferWidth, height = gl.drawingBufferHeight
    // the sky's own parts are made again after it was off the map
    if (this.#parts && this.#parts.sky !== sky.uniforms) this.onRemove()
    const p = this.#parts ??= parts(sky.uniforms)
    renderer.setRenderTarget(p.light)
    const made = [p.passes.source, p.passes.drawn, p.passes.spread].map((s) => isReady(map, renderer, s.scene, this.#camera)).every(Boolean)
    renderer.setRenderTarget(null)
    if (!isReady(map, renderer, p.passes.over.scene, this.#camera) || !made) return

    const [w, h] = [Math.ceil(width / COARSE), Math.ceil(height / COARSE)]
    if (p.light.width !== w || p.light.height !== h) {
      for (const t of [p.light, p.half, p.rays]) t.setSize(w, h)
      for (const t of [p.across, p.bloom]) t.setSize(Math.ceil(width / BLOOM), Math.ceil(height / BLOOM))
    }
    // the weather's clouds and fog are looked for in the picture, and a low sun's light is put to what is in it
    const weather = cloudKind() === 'Realtime' || isFoggy(map)
    p.source.weather.value = weather ? 1 : 0
    if (weather || sky.light.high < 1) {
      let frame = p.source.frame.value
      if (!frame || frame.image.width !== width || frame.image.height !== height) {
        frame?.dispose()
        frame = p.source.frame.value = Object.assign(new FramebufferTexture(width, height), { magFilter: LinearFilter, minFilter: LinearFilter })
      }
      renderer.copyFramebufferToTexture(frame)
    }
    p.over.sunlight.value.set(...hueOf(sky.sunlight))
    p.over.sun.value.set(...at)
    this.#into(renderer, p.light, p.passes.source.scene)
    p.drawn.from.value = p.light.texture
    p.drawn.reach.value = 1 / STEPS
    this.#into(renderer, p.half, p.passes.drawn.scene)
    p.drawn.from.value = p.half.texture
    p.drawn.reach.value = 1
    this.#into(renderer, p.rays, p.passes.drawn.scene)
    // as wide on any screen: of its height
    const each = 0.012
    p.spread.from.value = p.light.texture
    p.spread.way.value.set(each * height / width, 0)
    this.#into(renderer, p.across, p.passes.spread.scene)
    p.spread.from.value = p.across.texture
    p.spread.way.value.set(0, each)
    this.#into(renderer, p.bloom, p.passes.spread.scene)
    p.over.wide.value = width / height
    p.over.amount.value = all * sky.amount
    p.over.lens.value = lens
    // light over light, which never goes past white; under a low sun it makes the whole picture anew
    p.passes.over.material.blending = sky.light.high < 1 ? NoBlending : CustomBlending
    this.#into(renderer, null, p.passes.over.scene)
  }
}

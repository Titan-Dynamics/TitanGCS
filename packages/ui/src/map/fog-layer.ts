/**
 * Fog, the weather's or what is set, and rain between the eye and all there is on the map: the ground, the clouds and the sky, with every Time of day.
 * The screen is gone over once, by how far the ground is at each of its points, and nothing is drawn while the air is clear. What a
 * person works with, the vehicles, the mission and what is written on the map, is drawn after it. It is as thick as in a simulated
 * vehicle's camera (air.ts) from near the ground, looking ahead; seen from above, or from far up, the map stays clear.
 */
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import { Camera, ExternalTexture, GLSL3, Mesh, NormalBlending, PlaneGeometry, RawShaderMaterial, Scene, Vector2, Vector3, Vector4 } from 'three'
import { onSettings } from '../stores/settings.ts'
import { useVehicles } from '../stores/vehicles.ts'
import { rgbOf } from '../theme/tokens.ts'
import { airFor, eased, foggyOf, type AirNow } from './air.ts'
import type { Atmosphere, Drawn } from './atmosphere.ts'
import { fullVertex, weatherFogFragment } from './atmosphere-shaders.ts'
import { viewHeight } from './camera.ts'
import { placeOf } from './ceiling.ts'
import { cloudKind } from './cloud-setting.ts'
import { cameraEye } from './eye.ts'
import { earthOf } from './globe.ts'
import { groundDepthOf } from './internals.ts'
import { baseOf } from './poses.ts'
import { isReady, rendererOf } from './scene3d.ts'
import { useShownSky } from './shown-sky.ts'
import { mapSight, repaint } from './sight.ts'
import { raysOf } from './view-rays.ts'
import { vehiclePlace, WeatherAir } from './weather-air.ts'

export const FOG_LAYER = 'fog'
/** how often it is asked what the air is like, ms */
const ASK_MS = 1000
/** from which tilt the fog comes in and at which it is all there, in degrees; and from how high over the ground it goes and is gone, m */
const TILT = [15, 45] as const, HIGH = [2000, 8000] as const
const ease = ([a, b]: readonly [number, number], v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }
/** How much of the fog a view has, 0..1, by its tilt and its height over the ground. */
export const fogShare = (pitch: number, high: number): number => ease(TILT, pitch) * (1 - ease(HIGH, high))

const foggyMaps = new WeakSet<GlMap>()
/** Whether fog was drawn over a map's sky last: the sun is then looked for in the picture (sun-glare.ts). */
export const isFoggy = (map: GlMap): boolean => foggyMaps.has(map)

/** `sky`: the light of the Time of day, which the fog has too; else the horizon's color. */
function partsOf(sky: Drawn['uniforms'] | undefined) {
  const u = {
    ...sky, depth: { value: 0 }, ray0: { value: new Vector3() }, rayX: { value: new Vector3() }, rayY: { value: new Vector3() }, eye: { value: new Vector3() }, wRow: { value: new Vector4() }, depths: { value: new Vector2() },
    groundDepth: { value: new ExternalTexture() }, fog: { value: new Vector4() }, rain: { value: 0 }, plain: { value: new Vector3() },
  }
  const geometry = new PlaneGeometry(2, 2), scene = new Scene()
  const material = new RawShaderMaterial({
    glslVersion: GLSL3, vertexShader: fullVertex, fragmentShader: weatherFogFragment(sky !== undefined), uniforms: u, forceSinglePass: true, depthTest: false, depthWrite: false,
    transparent: true, premultipliedAlpha: true, blending: NormalBlending,
  })
  scene.add(Object.assign(new Mesh(geometry, material), { frustumCulled: false }))
  return { sky, u, scene, dispose: () => { geometry.dispose(); material.dispose() } }
}

export class WeatherFog implements CustomLayerInterface {
  readonly id = FOG_LAYER
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #sky: () => Atmosphere | undefined
  readonly #camera = new Camera()
  readonly #weather = new WeatherAir()
  #parts: ReturnType<typeof partsOf> | undefined
  #to: AirNow = airFor(0)
  #is: AirNow = this.#to
  #at = 0
  #asks: ReturnType<typeof setInterval> | undefined
  #off: (() => void) | undefined

  constructor(map: GlMap, sky: () => Atmosphere | undefined) {
    this.#map = map
    this.#sky = sky
  }
  onAdd(): void {
    this.#ask()
    this.#asks = setInterval(() => this.#ask(), ASK_MS)
    // another amount shows at once
    this.#off = onSettings(() => this.#ask())
  }
  onRemove(): void {
    clearInterval(this.#asks)
    this.#off?.()
    this.#parts?.dispose()
    this.#parts = undefined
    foggyMaps.delete(this.#map)
  }
  #ask(): void {
    const map = this.#map
    try {
      if (!mapSight(map).shown()) return
      const { x, y } = MercatorCoordinate.fromLngLat(map.getCenter().wrap()), to = this.#weather.at(placeOf({ x, y }, vehiclePlace()))
      if ((Object.keys(to) as (keyof AirNow)[]).every((k) => to[k] === this.#to[k])) return
      this.#to = to
      repaint(map)
    } catch { /* the map is gone */ }
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    const map = this.#map, now = performance.now(), dt = Math.min(1, (now - this.#at) / 1000)
    this.#at = now
    foggyMaps.delete(map)
    this.#is = eased(this.#is, this.#to, dt)
    // it comes and goes by and by
    if (this.#is !== this.#to) repaint(map)
    const { fog, thins, foot } = this.#is, over = cloudKind() === 'Realtime' ? useShownSky.getState().sky?.base : undefined
    // over the clouds it doesn't rain
    const rain = over !== undefined && cameraEye(map).alt > over ? 0 : this.#is.rain, share = fogShare(map.getPitch(), viewHeight(map)), depth = groundDepthOf(map)
    if ((fog + rain) * share < 1e-7 || !depth) return
    const middle = MercatorCoordinate.fromLngLat(map.getCenter()), rays = raysOf(map, earthOf(args).near(middle.x, middle.y))
    if (!rays) return
    const sky = this.#sky()?.drawn?.uniforms, renderer = rendererOf(map, gl)
    if (this.#parts && this.#parts.sky !== sky) {
      this.#parts.dispose()
      this.#parts = undefined
    }
    const { u, scene } = this.#parts ??= partsOf(sky)
    if (!isReady(map, renderer, scene, this.#camera)) return
    u.ray0.value.set(...rays.ray0)
    u.rayX.value.set(...rays.rayX)
    u.rayY.value.set(...rays.rayY)
    u.eye.value.set(...rays.eye)
    u.wRow.value.set(...rays.wRow)
    u.depths.value.set(...rays.depths)
    if (u.groundDepth.value.sourceTexture !== depth) u.groundDepth.value = new ExternalTexture(depth)
    // the fog's foot is no higher than the ground the vehicle started from, as its camera has it
    const { selected } = useVehicles.getState(), home = selected === undefined || !vehiclePlace() ? map.getCenterElevation() : baseOf(selected)
    u.fog.value.set(fog * share, thins, Math.min(foot, home), foggyOf(fog + rain))
    u.rain.value = rain * share
    u.plain.value.set(...(rgbOf('map.sky3d.horizon').map((v) => (v * 0.5 + 127.5) / 255) as [number, number, number]))
    renderer.render(scene, this.#camera)
    foggyMaps.add(map)
  }
}

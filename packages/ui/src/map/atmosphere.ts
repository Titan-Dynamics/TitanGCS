/**
 * The sky of the map as the air scatters the light of a sun that is somewhere (daylight.ts), and the ground in that light and
 * through that air: under a low sun and by night as a simulated vehicle's camera has them (sitl/camera), and under a high one with a sky
 * of its own. By the maintainer it is to cost little: that sky is one picture of 128 points each way, made again only as the
 * sun, the eye's height or the haze changes, and the screen is gone over once, where the ground is and where it is not. The
 * Decorative clouds are of the same pass (made-clouds.ts). From straight above there is no sky, and the ground is in the same light. With
 * Time of day Off the layer is not on the map (clouds.ts).
 */
import { MercatorCoordinate, type CustomLayerInterface, type CustomRenderMethodInput, type Map as GlMap } from 'maplibre-gl'
import {
  Camera, ClampToEdgeWrapping, DataTexture, ExternalTexture, FramebufferTexture, GLSL3, GreaterDepth, HalfFloatType, LessEqualDepth, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, NormalBlending, PlaneGeometry, RawShaderMaterial, RepeatWrapping, Scene, Vector2, Vector3,
  Vector4, WebGLRenderTarget, type IUniform, type WebGLRenderer,
} from 'three'
import { REALTIME, type Light, type Rgb } from '@tgcs/core/map3d/daylight.ts'
import { mieOf } from '@tgcs/core/map3d/sun.ts'
import { parseColor } from '@tgcs/core/theme/color.ts'
import { NOISE } from '../sitl/camera/noise.ts'
import { fastRef } from '../stores/index.ts'
import { useVehicles } from '../stores/vehicles.ts'
import { standard } from '../theme/builtin.ts'
import { rgbOf, type TokenName } from '../theme/tokens.ts'
import { bakeFragment, fullVertex, groundFragment, skyFragment } from './atmosphere-shaders.ts'
import { daylightOf, SKY_FROM, skyReady, tiltOf, timeOfDay } from './daylight.ts'
import { viewAltitude } from './camera.ts'
import { cloudKind } from './cloud-setting.ts'
import { driftDelay } from './drift.ts'
import { cameraEye } from './eye.ts'
import { haze } from './fog-setting.ts'
import { earthOf } from './globe.ts'
import { groundDepthOf } from './internals.ts'
import { MADE_SPEED, madeBase, madeCover, madeOver } from './made-clouds.ts'
import { madeNoise } from './made-noise.ts'
import { baseOf } from './poses.ts'
import { isReady, rendererOf } from './scene3d.ts'
import { mapSight, repaint } from './sight.ts'
import { airOf } from './sky.ts'
import { glareAt } from './sun-glare.ts'
import { onScreen, raysOf, type Rays } from './view-rays.ts'

export const ATMOSPHERE = 'atmosphere'
/** What of the sky's last drawing the sun's glare is made from (sun-glare.ts). */
export interface Drawn { uniforms: ReturnType<typeof parts>['u']; rays: Rays; light: Light; sunlight: Rgb; amount: number }
/** the sky's picture, each way */
const SIZE = 128
/** the share of the way to the ground's far edge from which it goes into the sky (fog.ts) */
const EDGE = [0.55, 0.97] as const
/** how often the sun of Realtime is looked at again while nothing else draws the map, in ms */
const AGAIN = 30_000
/** and while the clouds still go to another height */
const RISING = 120

/** What a theme makes of the sky: its own color of it, of the standard theme's, each half way to white as the plain sky has them (sky.ts). */
const themed = (name: TokenName): [number, number, number] => {
  const of = parseColor(String(standard.dark[name]))?.rgb ?? [128, 128, 128], mine = rgbOf(name)
  return [0, 1, 2].map((i) => (mine[i]! + 255) / (of[i]! + 255)) as [number, number, number]
}

function parts() {
  const geometry = new PlaneGeometry(2, 2)
  const picture = new WebGLRenderTarget(SIZE, SIZE, { depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping, type: HalfFloatType })
  const baked = { depth: { value: 0 }, sun: { value: new Vector3() }, eyeAlt: { value: 0 }, mie: { value: 0 } }
  const u = {
    depth: { value: 0.999999 }, ray0: { value: new Vector3() }, rayX: { value: new Vector3() }, rayY: { value: new Vector3() }, skyMap: { value: picture.texture }, sunAt: { value: new Vector2() },
    night: { value: 0 }, stopped: { value: 1 }, exposure: { value: 1 }, amount: { value: 0 }, above: { value: 0 }, column: { value: 0 }, white: { value: new Vector3() }, themeTop: { value: new Vector3() }, themeHorizon: { value: new Vector3() },
    eye: { value: new Vector3() }, groundDepth: { value: new ExternalTexture() }, wRow: { value: new Vector4() }, depths: { value: new Vector2() }, edge: { value: new Vector2() }, haze: { value: new Vector2() }, high: { value: 0 }, opened: { value: 1 }, flatLit: { value: 1 }, u_disc: { value: 1 }, u_sun: { value: new Vector3() }, u_sunlight: { value: new Vector3() }, u_sky_top: { value: new Vector3() }, u_sky_toward: { value: new Vector3() }, u_sky_away: { value: new Vector3() }, u_cloudlight: { value: new Vector3() }, sunColor: { value: new Vector3() }, frame: { value: null as FramebufferTexture | null },
    u_noise: { value: null as DataTexture | null }, u_cloud: { value: new Vector2() }, u_cloud_at: { value: [0, 1, 2, 3].map(() => new Vector2()) }, eyeHigh: { value: 0 },
  }
  const pass = (fragmentShader: string, uniforms: Record<string, IUniform>, o: object): RawShaderMaterial =>
    new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: fullVertex, fragmentShader, uniforms, forceSinglePass: true, depthWrite: false, ...o })
  const over = { transparent: true, premultipliedAlpha: true, blending: NormalBlending, depthTest: true }
  const materials = [
    pass(bakeFragment, baked, { blending: NoBlending, depthTest: false }),
    // by the map's own depth, so that each hill's edge is as fine as it is
    pass(skyFragment, u, { ...over, depthFunc: LessEqualDepth }), pass(groundFragment, u, { blending: NoBlending, depthTest: true, depthFunc: GreaterDepth }),
  ] as const
  const sheets = materials.map((m) => Object.assign(new Mesh(geometry, m), { frustumCulled: false })), bake = new Scene(), scene = new Scene()
  bake.add(sheets[0]!)
  scene.add(...sheets.slice(1))
  return { picture, baked, u, bake, scene, dispose: () => { for (const d of [geometry, picture, u.u_noise.value, u.frame.value, ...materials]) d?.dispose() } }
}

export class Atmosphere implements CustomLayerInterface {
  readonly id = ATMOSPHERE
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #camera = new Camera()
  #parts: ReturnType<typeof parts> | undefined
  /** what the sky's picture was last made of */
  #of = ''
  #timer: ReturnType<typeof setTimeout> | undefined
  /** the sky as it is in this frame; none while it isn't drawn */
  drawn: Drawn | undefined
  /** this card can't draw it: the map keeps MapLibre's sky, and TP's clouds */
  unable = false
  #base = NaN
  #at = 0

  constructor(map: GlMap) {
    this.#map = map
  }
  onRemove(): void {
    clearTimeout(this.#timer)
    this.#parts?.dispose()
    this.#parts = undefined
    this.#of = ''
    this.drawn = undefined
    skyReady(this.#map, false)
  }
  #bake(renderer: WebGLRenderer, light: Light, alt: number, mie: number): void {
    const { baked, picture, bake } = this.#parts!, high = Math.round(Math.min(Math.max(alt, 0), SKY_FROM) / 50) * 50, of = [light.sunAt[1].toFixed(4), high, mie].join()
    if (of === this.#of) return
    this.#of = of
    baked.sun.value.set(Math.cos(light.sunAt[1]), 0, Math.sin(light.sunAt[1]))
    baked.eyeAlt.value = high
    baked.mie.value = mie
    renderer.setRenderTarget(picture)
    renderer.render(bake, this.#camera)
    renderer.setRenderTarget(null)
  }
  /** Lays the Decorative clouds round the eye, where there are any. Returns how long they may stay as they are drawn, in ms: they drift. */
  #clouds(high: number, width: number, height: number): number {
    const map = this.#map, { u } = this.#parts!
    u.u_cloud.value.set(0, 0)
    if (cloudKind() !== 'Decorative') return Infinity
    const noise = madeNoise(() => { try { repaint(map) } catch { /* gone */ } })
    if (!noise) return Infinity
    u.u_noise.value ??= Object.assign(new DataTexture(noise, NOISE, NOISE), { wrapS: RepeatWrapping, wrapT: RepeatWrapping, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, anisotropy: 8, needsUpdate: true })
    const eye = cameraEye(map), { selected } = useVehicles.getState(), mine = selected === undefined ? undefined : fastRef(selected).current
    const home = mine && selected !== undefined ? baseOf(selected) : map.queryTerrainElevation([eye.lng, eye.lat]) ?? 0, base = madeBase(home, mine ? home + mine.alt : home)
    // at another vehicle's height by and by
    const now = performance.now(), dt = Math.min(1, (now - this.#at) / 1000)
    this.#at = now
    this.#base = Number.isNaN(this.#base) ? base : this.#base + (base - this.#base) * (1 - Math.exp(-dt / 3))
    const under = this.#base - high
    // from straight above none is seen, nor its shadow: close to the ground that was all of the view
    u.u_cloud.value.set(this.#base, madeCover(under) * tiltOf(map))
    if (u.u_cloud.value.y <= 0) return Infinity
    const at = madeOver(eye.lat, eye.lng, Date.now() / 1000)
    u.u_cloud_at.value.forEach((v, i) => v.set(at[i * 2]!, at[i * 2 + 1]!))
    const wait = driftDelay([{ above: under, speed: MADE_SPEED }], { pitch: map.getPitch(), roll: map.getRoll(), fov: map.getVerticalFieldOfView(), width, height })
    return Math.abs(base - this.#base) > 1 ? Math.min(wait, RISING) : wait
  }
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    clearTimeout(this.#timer)
    this.drawn = undefined
    const map = this.#map, amount = tiltOf(map), depth = groundDepthOf(map)
    if (!depth) return
    // on a globe it is that of the place in the middle of the view
    const middle = MercatorCoordinate.fromLngLat(map.getCenter()), rays = raysOf(map, earthOf(args).near(middle.x, middle.y))
    if (!rays) return
    const renderer = rendererOf(map, gl)
    // a card that can't draw into such a picture keeps MapLibre's sky
    this.unable = !renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')
    if (this.unable) return
    const { u, bake, scene, picture } = this.#parts ??= parts()
    renderer.setRenderTarget(picture)
    const made = isReady(map, renderer, bake, this.#camera)
    renderer.setRenderTarget(null)
    if (!isReady(map, renderer, scene, this.#camera) || !made) return
    const thick = haze(), high = viewAltitude(map), { light, seen, exposure } = daylightOf(map, thick, high), air = airOf(map)
    if (light.high > 0) this.#bake(renderer, light, high, mieOf(thick))
    u.ray0.value.set(...rays.ray0)
    u.rayX.value.set(...rays.rayX)
    u.rayY.value.set(...rays.rayY)
    u.eye.value.set(...rays.eye)
    u.wRow.value.set(...rays.wRow)
    u.depths.value.set(...rays.depths)
    u.sunAt.value.set(...light.sunAt)
    u.night.value = light.night
    u.stopped.value = light.stopped
    u.exposure.value = light.exposure
    u.white.value.set(...light.white)
    u.themeTop.value.set(...themed('map.sky3d.top'))
    u.themeHorizon.value.set(...themed('map.sky3d.horizon'))
    // as much haze as with Off (sky.ts airOf): the setting alone says how much
    u.haze.value.set(air.invReach, air.invHeight)
    // straight down it is all the air over the ground at the middle of the view, whose camera is too far off to measure it by
    u.above.value = 1 - amount
    u.column.value = air.invReach / air.invHeight * Math.exp(-Math.max(0, map.queryTerrainElevation(map.getCenter()) ?? 0) * air.invHeight)
    u.high.value = light.high
    // a camera that has the sun in its picture lets less of the light in
    const [round, up] = light.sunAt, sunIn = glareAt(onScreen(rays, [Math.cos(up) * Math.cos(round), Math.cos(up) * Math.sin(round), Math.sin(up)]), light).all
    u.opened.value = exposure * (1 - 0.3 * sunIn)
    u.flatLit.value = seen.flat
    u.u_disc.value = seen.disc
    u.u_sun.value.set(...light.dir)
    u.u_sunlight.value.set(...seen.sunlight)
    u.u_sky_top.value.set(...seen.top)
    u.u_sky_toward.value.set(...seen.toward)
    u.u_sky_away.value.set(...seen.away)
    u.u_cloudlight.value.set(...seen.clouds)
    u.sunColor.value.set(...light.color)
    const far = Number.isFinite(air.far) && air.far > 0 ? air.far : 1e30
    u.edge.value.set(far * EDGE[0], far * EDGE[1])
    if (u.groundDepth.value.sourceTexture !== depth) u.groundDepth.value = new ExternalTexture(depth)
    u.amount.value = amount
    u.eyeHigh.value = rays.eye[2]
    const wait = Math.min(this.#clouds(rays.eye[2], gl.drawingBufferWidth, gl.drawingBufferHeight), timeOfDay() === REALTIME ? AGAIN : Infinity)
    // the map's own picture, which the ground is lit from
    const width = gl.drawingBufferWidth, height = gl.drawingBufferHeight
    let frame = u.frame.value
    if (!frame || frame.image.width !== width || frame.image.height !== height) {
      frame?.dispose()
      frame = u.frame.value = Object.assign(new FramebufferTexture(width, height), { magFilter: LinearFilter, minFilter: LinearFilter })
    }
    renderer.copyFramebufferToTexture(frame)
    renderer.render(scene, this.#camera)
    this.drawn = { uniforms: u, rays, light, sunlight: seen.sunlight, amount }
    // from now on the ground's own shader leaves the air to this (sky.ts airOf)
    skyReady(map, true)
    if (Number.isFinite(wait)) this.#timer = setTimeout(() => { try { if (mapSight(map).shown()) repaint(map) } catch { /* gone */ } }, wait)
  }
}

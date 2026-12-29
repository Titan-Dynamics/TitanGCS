/**
 * The tilted map as a camera would take it (look.ts): the sky as the air scatters the light of a sun that is somewhere, clouds
 * that are volumes in that light, the ground under them and behind that air, and what a lens and a film make of it. Two layers
 * of the map's own picture. The first takes what the map has drawn of the ground and draws the scene over it, where the ground
 * is and where the sky is, by the map's own depth. The second, after everything else, is the lens: the vehicle is in the
 * picture too.
 */
import type { CustomLayerInterface, CustomRenderMethodInput, Map as GlMap } from 'maplibre-gl'
import {
  Camera, ClampToEdgeWrapping, ExternalTexture, FramebufferTexture, GLSL3, GreaterDepth, HalfFloatType, LessEqualDepth, LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, NoBlending, PlaneGeometry,
  RawShaderMaterial, RepeatWrapping, Scene, Vector2, Vector3, Vector4, WebGL3DRenderTarget, WebGLRenderTarget, type IUniform, type WebGLRenderer,
} from 'three'
import { cloudBase, DEFAULT_DENSITY } from '@tgcs/core/map3d/clouds.ts'
import { dimOf, mieOf } from '@tgcs/core/map3d/sun.ts'
import { fastRef, readSetting } from '../../stores/index.ts'
import { useVehicles } from '../../stores/vehicles.ts'
import { CloudMap, noise } from '../cloud-map.ts'
import type { WeatherSky } from '../clouds.ts'
import { glCameraOf, groundDepthOf } from '../internals.ts'
import { Lightning } from '../lightning.ts'
import { baseOf } from '../poses.ts'
import { RainMap, weatherRain } from '../rain-map.ts'
import { isReady, rendererOf } from '../scene3d.ts'
import { mapSight, repaint } from '../sight.ts'
import { haze } from '../sky.ts'
import { frameOf, type Frame } from './frame.ts'
import { hasLook, lightAt, lookOf, lookReady, lookWanted, tiltOf, type Light } from './look.ts'
import { cloudFragment, fairFragment, fullVertex, glowFragment, lensFragment, NOISE, noiseFragment, sceneFragment, skyFragment, softFragment, SPANS, spreadFragment, TILE, WEATHER, weatherFragment } from './shaders.ts'

export const SCENE = 'cinema', LENS = 'cinema-lens'
/** the sky's picture, each way */
/** from this zoom out the clouds are drawn higher, by half again for each step */
const GROWS = 11.3
/** how much of the clouds' pictures before is kept in each */
const KEPT = 0.88
const SKY = 128
/** the sky is that of an eye no higher than this, in meters: from further up it would be black, and the ground under it dark */
const SKY_FROM = 9000
/** the share of the way to the ground's far edge from which it goes into the sky (fog.ts) */
const EDGE = [0.55, 0.97] as const
/** how many slices of the clouds' pattern are made in a frame: all at once held the map up */
const SLICES = 12
/** how thick the clouds are at most, in meters, and how much higher rain makes them */
const THICK = { fair: 1900, weather: 1900, rain: 3800 } as const
/** the highest stand so many times higher than the rest */
const TOWERS = 1.6

/** the wind the clouds go with, east and north, in m/s */
const WIND = [9, 4] as const
/** drawn again so often while they drift, in ms */
const AGAIN = 40

const pass = (fragmentShader: string, uniforms: Record<string, IUniform>, o: object = {}): RawShaderMaterial =>
  new RawShaderMaterial({ glslVersion: GLSL3, vertexShader: fullVertex, fragmentShader, uniforms, forceSinglePass: true, blending: NoBlending, depthTest: false, depthWrite: false, ...o })
const sheet = (geometry: PlaneGeometry, ...materials: RawShaderMaterial[]): Scene => {
  const scene = new Scene()
  for (const m of materials) scene.add(Object.assign(new Mesh(geometry, m), { frustumCulled: false }))
  return scene
}
const smooth = { depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter, wrapS: ClampToEdgeWrapping, wrapT: ClampToEdgeWrapping } as const

function parts() {
  const geometry = new PlaneGeometry(2, 2), depth = { value: 0 }
  const sky = new WebGLRenderTarget(SKY, SKY, { ...smooth, type: HalfFloatType })
  const pattern = new WebGL3DRenderTarget(NOISE, NOISE, NOISE, { depthBuffer: false })
  Object.assign(pattern.texture, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, wrapR: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true })
  const weather = SPANS.map(() => new WebGLRenderTarget(WEATHER, WEATHER, smooth))
  const clouds = new WebGLRenderTarget(1, 1, { ...smooth, type: HalfFloatType, count: 2 }), soft = [0, 1].map(() => new WebGLRenderTarget(1, 1, { ...smooth, type: HalfFloatType, count: 2 }))
  const grain = noise()
  // what is too bright, spread about: twice round, and once along
  const glows = [0, 1, 2, 3].map(() => new WebGLRenderTarget(1, 1, { ...smooth, type: HalfFloatType }))

  const light = { sun: { value: new Vector3() }, sunColor: { value: new Vector3() }, sunAt: { value: new Vector2() }, night: { value: 0 }, stopped: { value: 1 } }
  const view = {
    ...light, ray0: { value: new Vector3() }, rayX: { value: new Vector3() }, rayY: { value: new Vector3() }, eye: { value: new Vector3() }, skyMap: { value: sky.texture },
    groundDepth: { value: new ExternalTexture() }, wRow: { value: new Vector4() }, depths: { value: new Vector2() }, haze: { value: new Vector3() }, level: { value: 0 },
  }
  const baked = { depth, sun: { value: new Vector3() }, eyeAlt: { value: 0 }, mie: { value: 0 } }
  const slice = { depth, slice: { value: 0 } }
  const origin = { value: new Vector2() }
  const lived = { depth, origin, span: { value: 1 }, raining: { value: 0 }, ...CloudMap.uniforms(), ...RainMap.uniforms() }
  const fair = { depth, origin, span: { value: 1 }, density: { value: 0 } }
  const marched = {
    ...view, depth, screen: { value: new Vector2() }, noise3: { value: pattern.texture }, wxNear: { value: weather[0]!.texture }, wxWide: { value: weather[1]!.texture },
    layer: { value: new Vector4() }, drift: { value: new Vector3() }, flash: { value: new Vector4() }, pixel: { value: 0 }, tick: { value: 0 }, grown: { value: new Vector2(1, TILE) },
  }
  const seen = {
    ...view, exposure: { value: 1 }, white: { value: new Vector3(1, 1, 1) }, gain: { value: 1 }, frame: { value: null as FramebufferTexture | null }, screen: { value: new Vector2() }, edge: { value: new Vector2() }, amount: { value: 0 },
    clouds: { value: soft[0]!.textures[0]! }, shade: { value: soft[0]!.textures[1]! }, glow: { value: glows[2]!.texture }, streak: { value: glows[3]!.texture },
  }
  const glowing = { ...view, depth, clouds: seen.clouds, exposure: seen.exposure, white: seen.white }
  const spread = { depth, from: { value: glows[0]!.texture }, wide: { value: new Vector2() } }
  const softened = {
    depth, clouds: { value: clouds.textures[0]! }, shade: { value: clouds.textures[1]! }, wasClouds: { value: soft[1]!.textures[0]! }, wasShade: { value: soft[1]!.textures[1]! },
    ray0: view.ray0, rayX: view.rayX, rayY: view.rayY, eye: view.eye, before: { value: new Matrix4() }, moved: { value: new Vector3() }, kept: { value: 0 },
  }
  const lens = { depth, frame: seen.frame, screen: seen.screen, amount: seen.amount, warm: { value: 0 } }
  const materials = [
    pass(skyFragment, baked), pass(noiseFragment, slice), pass(weatherFragment, lived), pass(fairFragment, fair), pass(cloudFragment, marched),
    // where the ground is, and where it is not: as clouds.ts lays its picture on the ground alone
    pass(sceneFragment, { ...seen, depth: { value: 0.999999 }, ground: { value: 1 } }, { depthTest: true, depthFunc: GreaterDepth }),
    pass(sceneFragment, { ...seen, depth: { value: 0.999999 }, ground: { value: 0 } }, { depthTest: true, depthFunc: LessEqualDepth }),
    pass(lensFragment, lens), pass(softFragment, softened), pass(glowFragment, glowing), pass(spreadFragment, spread),
  ] as const
  const [bake, slices, live, plain, march, onGround, inSky, glass, soften, glow, spreading] = materials.map((m) => sheet(geometry, m)) as [Scene, Scene, Scene, Scene, Scene, Scene, Scene, Scene, Scene, Scene, Scene]
  onGround.add(inSky.children[0]!)
  return {
    sky, pattern, weather, clouds, soft, softened, soften, glows, glow, spreading, spread, view, baked, slice, lived, fair, marched, seen, lens, bake, slices, live, plain, march, scene: onGround, glass,
    dispose: () => { for (const d of [geometry, sky, pattern, clouds, ...soft, grain, ...glows, seen.frame.value, ...weather, ...materials]) d?.dispose() },
  }
}

class Look {
  readonly #map: GlMap
  readonly #weather: () => WeatherSky | undefined
  readonly #camera = new Camera()
  readonly #lightning = new Lightning()
  readonly #still = matchMedia('(prefers-reduced-motion: reduce)')
  #parts: ReturnType<typeof parts> | undefined
  #skyOf = ''
  /** how many slices of the clouds' pattern there are */
  #sliced = 0
  /** the clouds' base, as it comes to where it is to be, and when it was last drawn */
  #base = NaN
  #fair = NaN
  /** the last picture of the clouds: its view, where it was and when, and which of the two it is in */
  #was: { place: ArrayLike<number>; east: number; north: number; at: number; grown: number } | undefined
  #flip = false
  #at = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  /** how much of the look the picture has that the lens is over, and its light */
  #shown = 0
  #light: Light | undefined
  /** how much of the view is a scene, 0 from straight above, where it is a map with clouds over it */
  #tilt = 0
  /** how many times higher the clouds are, and all that is measured by them: from far out they would be nothing */
  #grown = 1

  constructor(map: GlMap, weather: () => WeatherSky | undefined) {
    this.#map = map
    this.#weather = weather
  }
  dispose(): void {
    clearTimeout(this.#timer)
    this.#parts?.dispose()
    this.#parts = undefined
  }
  /** The picture so far, for a pass to read. */
  #taken(renderer: WebGLRenderer, gl: WebGL2RenderingContext | WebGLRenderingContext): void {
    const p = this.#parts!, width = gl.drawingBufferWidth, height = gl.drawingBufferHeight
    let frame = p.seen.frame.value
    if (!frame || frame.image.width !== width || frame.image.height !== height) {
      frame?.dispose()
      frame = p.seen.frame.value = Object.assign(new FramebufferTexture(width, height), { magFilter: LinearFilter, minFilter: LinearFilter })
    }
    renderer.setRenderTarget(null)
    renderer.copyFramebufferToTexture(frame)
    p.seen.screen.value.set(width, height)
  }
  /** Whether every program is there (scene3d.ts isReady), each asked with the picture it draws into. */
  #ready(renderer: WebGLRenderer): boolean {
    const p = this.#parts!, map = this.#map
    const into = (target: WebGLRenderTarget | null, ...scenes: Scene[]): boolean => {
      renderer.setRenderTarget(target)
      return scenes.map((s) => isReady(map, renderer, s, this.#camera)).every(Boolean)
    }
    const all = [into(p.sky, p.bake), into(p.pattern, p.slices), into(p.weather[0]!, p.live, p.plain), into(p.clouds, p.march, p.soften), into(p.glows[0]!, p.glow, p.spreading), into(null, p.scene, p.glass)].every(Boolean)
    renderer.setRenderTarget(null)
    return all
  }
  #seconds(): number { return this.#still.matches ? 0 : performance.now() / 1000 }
  /** The clouds' pattern, a few slices a frame; whether all of it is there. */
  #pattern(renderer: WebGLRenderer): boolean {
    const p = this.#parts!
    for (let i = 0; i < SLICES && this.#sliced < NOISE; i++, this.#sliced++) {
      p.slice.slice.value = (this.#sliced + 0.5) / NOISE
      renderer.setRenderTarget(p.pattern, this.#sliced)
      renderer.render(p.slices, this.#camera)
    }
    renderer.setRenderTarget(null)
    return this.#sliced >= NOISE
  }
  #sky(renderer: WebGLRenderer, frame: Frame, light: Light, mie: number): void {
    const p = this.#parts!, high = Math.min(frame.eye[2], SKY_FROM), of = [light.sunAt[1].toFixed(3), Math.round(high / 40), mie].join()
    if (of === this.#skyOf) return
    this.#skyOf = of
    p.baked.sun.value.set(Math.cos(light.sunAt[1]), 0, Math.sin(light.sunAt[1]))
    p.baked.eyeAlt.value = high
    p.baked.mie.value = mie
    renderer.setRenderTarget(p.sky)
    renderer.render(p.bake, this.#camera)
  }
  /** How much cloud there is about the eye, the weather's or the setting's, and where the clouds are; whether they change by themselves. */
  #clouds(renderer: WebGLRenderer, frame: Frame, now: number): boolean {
    const p = this.#parts!, map = this.#map, sky = this.#weather(), u = p.marched
    let base: number, scene: Scene, span: { value: number }, again = false
    if (sky) {
      const rain = weatherRain.get(map)
      sky.clouds.lay(p.lived, frame.x, frame.y, frame.meter, now)
      if (rain) rain.lay(p.lived, frame.x, frame.y, frame.meter)
      else p.lived.heard.value.set(0, 0, 0)
      p.lived.raining.value = sky.rain ? 1 : 0
      const { flash } = this.#still.matches ? {} : this.#lightning.at(sky.clouds.pictures(), frame.x, frame.y, 60_000 * frame.meter, now, rain?.storms())
      if (flash) u.flash.value.set((flash.x - frame.x - Math.round(flash.x - frame.x)) / frame.meter, -(flash.y - frame.y) / frame.meter, 9000, flash.light)
      else u.flash.value.w = 0
      again = sky.clouds.coming(now)
      ;[base, scene, span] = [sky.base, p.live, p.lived.span]
      u.layer.value.set(0, THICK.weather, sky.rain ? THICK.rain : 0, TOWERS * (THICK.weather + (sky.rain ? THICK.rain : 0))).multiplyScalar(this.#grown)
    } else {
      // TP: 1500 m over the ground and 1000 m over the vehicle at least (clouds.ts)
      const ground = map.queryTerrainElevation([frame.lng, frame.lat]) ?? 0, selected = useVehicles.getState().selected, mine = selected === undefined ? undefined : fastRef(selected).current
      const over = cloudBase(ground, mine && selected !== undefined ? baseOf(selected) + mine.alt : ground)
      // not up and down with every hill the view goes over
      base = this.#fair = Number.isNaN(this.#fair) || Math.abs(over - this.#fair) > 1200 ? over : this.#fair
      p.fair.density.value = Math.min(1, Math.max(0, readSetting('map3d_cloud_density', DEFAULT_DENSITY) / 100))
      u.flash.value.w = 0
      ;[scene, span] = [p.plain, p.fair.span]
      u.layer.value.set(0, THICK.fair, 0, TOWERS * THICK.fair).multiplyScalar(this.#grown)
    }
    // a newer height is come to by and by
    const dt = Math.min(1, (now - this.#at) / 1000)
    this.#at = now
    this.#base = Number.isNaN(this.#base) || Math.abs(base - this.#base) < 1 ? base : this.#base + (base - this.#base) * (1 - Math.exp(-dt / 2))
    u.layer.value.x = this.#base * this.#grown
    p.fair.origin.value.set((frame.east + WIND[0] * this.#seconds()) / 1000, (frame.north + WIND[1] * this.#seconds()) / 1000)
    SPANS.forEach((meters, i) => {
      span.value = meters * this.#grown
      renderer.setRenderTarget(p.weather[i]!)
      renderer.render(scene, this.#camera)
    })
    // They go with the wind, from where they were as the app was opened: the pattern is not wound round, its turned copies would jump
    const seconds = this.#seconds(), east = frame.east + WIND[0] * seconds, north = frame.north + WIND[1] * seconds
    u.drift.value.set(east, north, 0)

    return again || this.#base !== base
  }

  scene(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    const map = this.#map, want = lookWanted(map), ground = groundDepthOf(map)
    this.#shown = 0
    if (want <= 0) return
    const frame = frameOf(map, args.defaultProjectionData.mainMatrix)
    if (!frame) return
    const p = this.#parts ??= parts(), renderer = rendererOf(map, gl)
    // The programs are made aside, and the clouds' pattern over a few frames: until all is there the map is as it was
    const there = this.#ready(renderer) && this.#pattern(renderer)
    lookReady(map, there)
    if (!there) return repaint(map)
    const now = performance.now(), thick = haze(), mie = mieOf(thick), tilt = this.#tilt = tiltOf(map)
    const light = this.#light = lightAt(frame.lat, frame.lng, Math.min(frame.eye[2], SKY_FROM), thick, tilt <= 0), u = p.view
    // By the zoom alone, which a pan leaves as it is: from far out they are drawn higher, or they would be nothing.
    const grown = this.#grown = Math.max(1, 2 ** (0.65 * (GROWS - map.getZoom())))
    p.marched.grown.value.set(grown, TILE)
    u.sun.value.set(...light.dir)
    u.sunColor.value.set(...light.color)
    u.sunAt.value.set(...light.sunAt)
    u.night.value = light.night
    u.stopped.value = light.stopped
    u.ray0.value.set(...frame.ray0)
    u.rayX.value.set(...frame.rayX)
    u.rayY.value.set(...frame.rayY)
    u.eye.value.set(...frame.eye)
    u.wRow.value.set(...frame.wRow)
    u.depths.value.set(...frame.depths)
    // at sea level the far ground is dimmed by e through so many meters, and the air thins by e over so many
    u.haze.value.set(tilt * dimOf(thick) / grown, 1 / (1800 * grown), tilt)
    u.level.value = ground ? 0 : 1
    if (ground && u.groundDepth.value.sourceTexture !== ground) u.groundDepth.value = new ExternalTexture(ground)
    // a flat map has no depth to tell the ground from the sky by, and no sky
    const [onGround, inSky] = p.scene.children as [Mesh<PlaneGeometry, RawShaderMaterial>, Mesh]
    onGround.material.depthTest = !!ground
    inSky.visible = !!ground
    this.#sky(renderer, frame, light, mie)
    const changing = this.#clouds(renderer, frame, now)
    // the clouds are soft: a picture of a third of the size each way, a ninth of the work
    const coarse = gl.drawingBufferWidth > 1600 ? 3 : 2
    p.clouds.setSize(Math.ceil(gl.drawingBufferWidth / coarse), Math.ceil(gl.drawingBufferHeight / coarse))
    p.marched.screen.value.set(p.clouds.width, p.clouds.height)
    p.marched.pixel.value = 2 * Math.hypot(...frame.rayX) / p.clouds.width
    renderer.setRenderTarget(p.clouds)
    renderer.render(p.march, this.#camera)
    // laid over the pictures before it, where the view and the clouds are still those: not after a jump, nor in another size
    const [to, from] = this.#flip ? [p.soft[1]!, p.soft[0]!] : [p.soft[0]!, p.soft[1]!], s = p.softened, was = this.#was
    this.#flip = !this.#flip
    const resized = to.width !== p.clouds.width || to.height !== p.clouds.height
    for (const t of p.soft) t.setSize(p.clouds.width, p.clouds.height)
    const dx = was ? frame.east - was.east : 0, dy = was ? frame.north - was.north : 0, since = was ? (now - was.at) / 1000 : 0
    const same = !!was && !resized && since < 0.5 && Math.hypot(dx, dy) < 20_000 * grown && Math.abs(Math.log(grown / was.grown)) < 0.05 && !this.#still.matches
    s.kept.value = same ? KEPT : 0
    if (was) s.before.value.fromArray(was.place)
    s.moved.value.set(dx - WIND[0] * since, dy - WIND[1] * since, 0)
    s.wasClouds.value = from.textures[0]!
    s.wasShade.value = from.textures[1]!
    p.marched.tick.value = same ? (p.marched.tick.value + 1) % 64 : 0
    renderer.setRenderTarget(to)
    renderer.render(p.soften, this.#camera)
    p.seen.clouds.value = to.textures[0]!
    p.seen.shade.value = to.textures[1]!
    this.#was = { place: frame.place, east: frame.east, north: frame.north, at: now, grown }

    p.seen.exposure.value = 1 + (light.exposure - 1) * Math.max(tilt, light.night)
    p.seen.white.value.set(...light.white)
    p.seen.gain.value = 1.15 * light.exposure / p.seen.exposure.value
    // what is too bright, in a picture half as large again
    for (const g of p.glows) g.setSize(Math.ceil(p.clouds.width / 2), Math.ceil(p.clouds.height / 2))
    renderer.setRenderTarget(p.glows[0]!)
    renderer.render(p.glow, this.#camera)
    for (const [from, to, x, y] of [[0, 1, 1.5, 1.5], [1, 2, 3.5, 3.5], [2, 3, 14, 0.6]] as const) {
      p.spread.from.value = p.glows[from]!.texture
      p.spread.wide.value.set(x, y)
      renderer.setRenderTarget(p.glows[to]!)
      renderer.render(p.spreading, this.#camera)
    }
    const far = glCameraOf(map)?.projectedCamera?.farZ ?? Infinity, edge = Number.isFinite(far) && far > 0 ? far : 1e30
    p.seen.edge.value.set(edge * EDGE[0], edge * EDGE[1])
    p.seen.amount.value = this.#shown = want
    this.#taken(renderer, gl)
    renderer.render(p.scene, this.#camera)
    // They drift: drawn again while the map is in sight, where nothing else has drawn it first
    clearTimeout(this.#timer)
    this.#timer = undefined
    if (changing) repaint(map)
    else if (!this.#still.matches && mapSight(map).shown()) this.#timer = setTimeout(() => { try { repaint(map) } catch { /* gone */ } }, AGAIN)
  }

  lens(gl: WebGL2RenderingContext | WebGLRenderingContext): void {
    const p = this.#parts
    if (!p || this.#shown <= 0 || this.#tilt <= 0 || !this.#light) return
    const renderer = rendererOf(this.#map, gl)
    p.lens.warm.value = this.#light.warm
    this.#taken(renderer, gl)
    renderer.render(p.glass, this.#camera)
  }
}

const looks = new WeakMap<GlMap, CustomLayerInterface[]>()
/** The look's two layers, the same for a map each time: clouds.ts keeps them in their places, and says what the weather's clouds are. */
export function lookLayers(map: GlMap, weather: () => WeatherSky | undefined): CustomLayerInterface[] {
  let layers = looks.get(map)
  if (!layers) {
    const look = new Look(map, weather)
    hasLook(map)
    map.once('remove', () => look.dispose())
    looks.set(map, (layers = [
      { id: SCENE, type: 'custom', renderingMode: '3d', render: (gl, args) => look.scene(gl, args) },
      { id: LENS, type: 'custom', renderingMode: '3d', render: (gl) => look.lens(gl) },
    ]))
  }
  return layers
}
export { lookOf }

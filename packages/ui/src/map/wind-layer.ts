import { MercatorCoordinate, type CustomLayerInterface, type Map as GlMap } from 'maplibre-gl'
import {
  Camera, DataTexture, DoubleSide, GLSL3, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter,
  Matrix4, Mesh, PlaneGeometry, RawShaderMaterial, RedFormat, RepeatWrapping, RGFormat, Scene, Vector2, Vector3,
} from 'three'
import { dotnetRandom } from '@tgcs/core/map3d/clouds.ts'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { rendererOf } from './scene3d.ts'
import { half, HEIGHTS, type WindMap } from './wind.ts'
import { windFragment, windVertex } from './weather-shaders.ts'

const COUNT = 20_000, PARTS = 14
/** from one height to the next, in ms */
const CHANGE = 900
/** how many places each way the ground's height is read at */
const GROUND = 17

function textureOf({ width, height, pixels }: WindMap): DataTexture {
  const image = new DataTexture(pixels, width, height, RGFormat, HalfFloatType)
  image.magFilter = image.minFilter = LinearFilter
  image.wrapS = RepeatWrapping
  image.needsUpdate = true
  return image
}

export interface WindLayer extends CustomLayerInterface { show(map: WindMap, height: number): void }

/**
 * The wind as particles that drift with it and draw their way behind them. A particle's way is worked out anew in each frame,
 * from where it began: so nothing smears as the camera moves, and it is the same in every view.
 */
export function windLayer(map: GlMap, id: string): WindLayer {
  const ground = new Uint16Array(GROUND * GROUND), relief = new DataTexture(ground, GROUND, GROUND, RedFormat, HalfFloatType)
  relief.magFilter = relief.minFilter = LinearFilter
  const none = textureOf({ width: 1, height: 1, west: 0, pixels: new Uint16Array(2) })
  const u = {
    place: { value: new Matrix4() }, before: { value: none }, now: { value: none }, ground: { value: relief }, blend: { value: 1 },
    middle: { value: new Vector2() }, cells: { value: new Vector3(1, 1, 0) }, anchor: { value: new Vector2() }, screen: { value: new Vector2() }, scale: { value: 1 }, pixel: { value: 1 }, pace: { value: 1 },
    seconds: { value: 0 }, few: { value: 1 }, near: { value: 0 }, far: { value: 1 }, over: { value: new Vector2() }, sea: { value: new Vector2(-1, -1) },
  }
  const strip = new PlaneGeometry(1, 1, PARTS, 1), geometry = new InstancedBufferGeometry()
  geometry.setIndex(strip.index)
  geometry.setAttribute('position', strip.getAttribute('position'))
  geometry.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: COUNT * 4 }, dotnetRandom(106)), 4))
  geometry.instanceCount = COUNT
  const material = new RawShaderMaterial({ uniforms: u, glslVersion: GLSL3, vertexShader: windVertex, fragmentShader: windFragment, depthWrite: false, side: DoubleSide, transparent: true })
  material.forceSinglePass = true
  const mesh = new Mesh(geometry, material), scene = new Scene(), camera = new Camera()
  mesh.frustumCulled = false
  scene.add(mesh)

  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let timer: ReturnType<typeof setTimeout> | undefined, readAt = -Infinity, lastScale = 0, changed = -Infinity, from = 0, to = 0, any = false
  const drop = (image: DataTexture) => { if (image !== none) image.dispose() }
  return {
    id, type: 'custom', renderingMode: '3d',
    show(wind, height) {
      if (u.before.value !== u.now.value) drop(u.before.value)
      u.before.value = u.now.value
      u.now.value = textureOf(wind)
      u.cells.value.set(wind.width, wind.height, wind.west)
      from = any ? to : height
      to = height
      any = true
      changed = performance.now()
      map.triggerRepaint()
    },
    render(gl, args) {
      if (!any || document.hidden) return
      const now = performance.now(), c = MercatorCoordinate.fromLngLat(map.getCenter(), map.getCenterElevation())
      const { clientWidth: w, clientHeight: h } = map.getCanvas(), world = 512 * 2 ** map.getZoom(), size = Math.max(w, h, 800)
      // where they begin stays fixed to the ground from one zoom level to the next
      const scale = 2 ** Math.ceil(Math.log2(2 * size / world)), meter = c.meterInMercatorCoordinateUnits() / scale
      u.place.value.fromArray(multiply(Array.from(args.defaultProjectionData.mainMatrix), [scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, c.x, c.y, c.z, 1]))
      u.middle.value.set(c.x, c.y)
      u.anchor.value.set(c.x / scale % 1, c.y / scale % 1)
      u.screen.value.set(w, h)
      u.scale.value = scale
      u.pixel.value = 1 / (world * scale)
      // far out their way would be across half an ocean
      u.pace.value = Math.min(1, Math.max(0.3, map.getZoom() / 8))
      // as many to a piece of the screen at every zoom, and fewer close in, where they all go the same way and would look like rain
      const near = u.near.value = Math.min(1, Math.max(0, (map.getZoom() - 9) / 3))
      u.few.value = (world * scale / (4 * size)) ** 2 * (1 - 0.5 * near)
      const horizon = map.getPitch() + map.getVerticalFieldOfView() / 2 - 90
      u.far.value = Math.max(0, Math.min(1, (0.25 * map.getVerticalFieldOfView() - horizon) / 20))
      u.seconds.value = still.matches ? 0 : now / 1000 % 3600
      const t = Math.min(1, (now - changed) / CHANGE), a = HEIGHTS[from]!, b = HEIGHTS[to]!
      u.blend.value = t * t * (3 - 2 * t)
      if (t === 1 && u.before.value !== u.now.value) { drop(u.before.value); u.before.value = u.now.value }
      // over the ground, or over the sea and never under the ground
      u.over.value.set(a.sea ? 30 : a.height, b.sea ? 30 : b.height).multiplyScalar(meter)
      u.sea.value.set(a.sea ? a.height * meter - c.z / scale : -1e3, b.sea ? b.height * meter - c.z / scale : -1e3)
      if (scale !== lastScale || now - readAt > (map.isMoving() ? 220 : 2000)) {
        readAt = now
        lastScale = scale
        for (let i = 0; i < ground.length; i++) {
          const p = new MercatorCoordinate(c.x + (i % GROUND - 8) * scale / 16, c.y + (Math.floor(i / GROUND) - 8) * scale / 16)
          const high = p.y >= 0 && p.y <= 1 ? map.queryTerrainElevation(p.toLngLat().wrap()) : null
          ground[i] = half(high == null ? 0 : (high * p.meterInMercatorCoordinateUnits() - c.z) / scale)
        }
        relief.needsUpdate = true
      }
      rendererOf(map, gl).render(scene, camera)
      if ((!still.matches || t < 1) && !timer) timer = setTimeout(() => { timer = undefined; if (!document.hidden) map.triggerRepaint() }, 33)
    },
    onRemove() {
      clearTimeout(timer)
      material.dispose()
      geometry.dispose()
      strip.dispose()
      for (const image of new Set([u.before.value, u.now.value, none, relief])) image.dispose()
    },
  }
}

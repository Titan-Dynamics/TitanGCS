import { MercatorCoordinate, type CustomLayerInterface, type Map as GlMap } from 'maplibre-gl'
import {
  Camera, DataTexture, DataUtils, DoubleSide, GLSL3, HalfFloatType, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter,
  LinearMipmapLinearFilter, Matrix4, Mesh, PlaneGeometry, RawShaderMaterial, RedFormat, RepeatWrapping, RGBAFormat, Scene, Vector2, Vector3, Vector4,
} from 'three'
import { CLOUD_SEED, CLOUD_TEXTURE, cloudTexture, dotnetRandom } from '@tgcs/core/map3d/clouds.ts'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { rendererOf } from './scene3d.ts'
import { vector, type Field, type Layers } from './weather.ts'
import { sheetFragment, sheetVertex, trailFragment, trailVertex } from './weather-shaders.ts'

let density: Uint8Array<ArrayBuffer> | undefined
const half = DataUtils.toHalfFloat
function texture(size: number, channels: 1 | 4) {
  const pixels = new Uint16Array(size * size * channels)
  const image = new DataTexture(pixels, size, size, channels === 1 ? RedFormat : RGBAFormat, HalfFloatType)
  image.magFilter = image.minFilter = LinearFilter
  image.needsUpdate = true
  return { pixels, image }
}

function ribbons(count: number, segments: number) {
  const geometry = new InstancedBufferGeometry()
  const strip = new PlaneGeometry(1, 1, segments, 1)
  geometry.setIndex(strip.index)
  geometry.setAttribute('position', strip.getAttribute('position'))
  const random = dotnetRandom(101 + segments)
  geometry.setAttribute('seed', new InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, random), 4))
  geometry.instanceCount = count
  return geometry
}

// TP Scene/CloudField.cs and Rendering/Shaders.cs supply the tileable density
// pattern. The field and the particles use the same local Mercator frame.
export function weatherLayer(map: GlMap, { grid, rows }: Field, layers: Layers): CustomLayerInterface {
  const flow = texture(grid.size, 4), rain = texture(grid.size, 1), ground = texture(17, 1)
  const centre = vector(rows[Math.floor(rows.length / 2)]!)
  rows.forEach((r, i) => {
    const v = vector(r)
    flow.pixels.set([half(v.x), half(v.y), half(r.cloud / 100), half(r.temp)], i * 4)
    rain.pixels[i] = half(r.rain * 60 / r.minutes)
  })
  density ??= Uint8Array.from(cloudTexture(CLOUD_TEXTURE, CLOUD_SEED), v => Math.round(255 * v))
  const noise = new DataTexture(density, CLOUD_TEXTURE, CLOUD_TEXTURE, RedFormat)
  noise.wrapS = noise.wrapT = RepeatWrapping
  noise.generateMipmaps = true
  noise.minFilter = LinearMipmapLinearFilter
  noise.magFilter = LinearFilter
  noise.needsUpdate = true
  const scene = new Scene(), camera = new Camera()
  const wind = layers.wind && rows.some(r => r.wind > 0)
  const wet = layers.rain && rows.some(r => r.rain > 0)
  const clouds = layers.clouds && rows.some(r => r.cloud > 0)
  const uniforms = {
    place: { value: new Matrix4() }, screen: { value: new Vector2() }, seconds: { value: 0 }, grid: { value: new Vector3() },
    ground: { value: ground.image }, flow: { value: flow.image }, rainMap: { value: rain.image }, noiseMap: { value: noise },
    anchor: { value: new Vector2() }, drift: { value: new Vector2() }, parallax: { value: new Vector2() }, lift: { value: 0 }, tilt: { value: 0 },
    enabled: { value: new Vector4(1, +clouds, +wet, +layers.temperature) },
  }
  const meshes: Mesh<PlaneGeometry | InstancedBufferGeometry, RawShaderMaterial>[] = []
  function add(geometry: PlaneGeometry | InstancedBufferGeometry, sheet = false, drops = false) {
    const material = new RawShaderMaterial({
      uniforms, glslVersion: GLSL3, vertexShader: sheet ? sheetVertex : trailVertex, fragmentShader: sheet ? sheetFragment : trailFragment,
      defines: drops ? { RAIN: 1 } : {}, depthWrite: false, side: DoubleSide, transparent: true,
    })
    material.forceSinglePass = true
    const mesh = new Mesh(geometry, material)
    mesh.frustumCulled = false
    mesh.renderOrder = meshes.length
    meshes.push(mesh)
    scene.add(mesh)
  }
  if (clouds || wet || layers.temperature) add(new PlaneGeometry(1, 1, 16, 16), true)
  if (wet) add(ribbons(5800, 1), false, true)
  if (wind) add(ribbons(4900, 5))

  let timer: ReturnType<typeof setTimeout> | undefined
  let terrainAt = -Infinity, lastScale = 0
  const faded = matchMedia('(prefers-reduced-motion: reduce)')
  return {
    id: 'weather', type: 'custom', renderingMode: '3d',
    render(gl, args) {
      if (!meshes.length || document.hidden) return
      const now = performance.now()
      const c = MercatorCoordinate.fromLngLat(map.getCenter(), map.getCenterElevation())
      const world = 512 * 2 ** map.getZoom()
      const size = Math.max(map.getCanvas().clientWidth, map.getCanvas().clientHeight, 800)
      // Keep the particle lattice fixed to the ground between zoom levels.
      const scale = 2 ** Math.ceil(Math.log2(2 * size / world))
      const x = c.x - Math.round(c.x - grid.left - (grid.size - 1) * grid.step / 2)
      const span = grid.step * grid.size
      const u = uniforms
      u.grid.value.set(((x - grid.left) / grid.step + .5) / grid.size, ((c.y - grid.top) / grid.step + .5) / grid.size, scale / span)
      if (Math.abs(u.grid.value.x - .5) > .5 || Math.abs(u.grid.value.y - .5) > .5) return
      u.place.value.fromArray(multiply(Array.from(args.defaultProjectionData.mainMatrix), [
        scale, 0, 0, 0, 0, scale, 0, 0, 0, 0, scale, 0, c.x, c.y, c.z, 1,
      ]))
      u.anchor.value.set(c.x / scale % 1, c.y / scale % 1)
      u.screen.value.set(map.getCanvas().clientWidth, map.getCanvas().clientHeight)
      u.tilt.value = Math.sin(map.getPitch() * Math.PI / 180)
      const bearing = map.getBearing() * Math.PI / 180
      u.parallax.value.set(-Math.sin(bearing), Math.cos(bearing)).multiplyScalar(.041 * u.tilt.value)
      // Fade the overview into the sky as the horizon appears. In chase
      // and FPV the ground should only receive the cloud shadows.
      const horizon = map.getPitch() + map.getVerticalFieldOfView() / 2 - 90
      u.enabled.value.x = Math.max(0, Math.min(1, (.25 * map.getVerticalFieldOfView() - horizon) / 20))
      u.lift.value = .001 + .003 * u.tilt.value
      u.seconds.value = faded.matches ? 0 : now / 1000
      u.drift.value.set(centre.x, centre.y).multiplyScalar(.00065 * u.seconds.value)
      // Terrain reads are bounded and never per particle. The shader interpolates
      // the height mesh, leaving depth testing to hide trails behind ridgelines.
      if (scale !== lastScale || now - terrainAt > (map.isMoving() ? 220 : 2000)) {
        terrainAt = now
        lastScale = scale
        for (let i = 0; i < ground.pixels.length; i++) {
          const p = new MercatorCoordinate(c.x + (i % 17 - 8) * scale / 16, c.y + (Math.floor(i / 17) - 8) * scale / 16)
          const height = p.y >= 0 && p.y <= 1 ? map.queryTerrainElevation(p.toLngLat().wrap()) : null
          ground.pixels[i] = half(height == null ? 0 : (height * p.meterInMercatorCoordinateUnits() - c.z) / scale)
        }
        ground.image.needsUpdate = true
      }
      rendererOf(map, gl).render(scene, camera)
      // MapLibre coalesces requests from the vehicle, controls and weather.
      if (!faded.matches && (wind || wet || clouds) && !timer) {
        const delay = wind || wet ? 33 : 100
        timer = setTimeout(() => {
          timer = undefined
          if (!document.hidden) map.triggerRepaint()
        }, delay)
      }
    },
    onRemove() {
      clearTimeout(timer)
      for (const mesh of meshes) {
        mesh.material.dispose()
        mesh.geometry.dispose()
      }
      for (const image of [ground.image, rain.image, flow.image, noise]) image.dispose()
    },
  }
}

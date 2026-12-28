import { MercatorCoordinate, type CustomLayerInterface, type Map as GlMap } from 'maplibre-gl'
import {
  Camera, DataTexture, DoubleSide, GLSL3, HalfFloatType, InstancedBufferGeometry, LinearFilter,
  Matrix4, Mesh, PlaneGeometry, RawShaderMaterial, RepeatWrapping, RGFormat, Scene, Vector2, Vector3, Vector4,
} from 'three'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { isTouch } from '../stores/form.ts'
import { mapMode, rigged } from './camera.ts'
import { Relief } from './relief.ts'
import { isReady, rendererOf } from './scene3d.ts'
import { HEIGHTS, type WindMap } from './wind.ts'
import { WIND_LEVELS, windFragment, windVertex } from './weather-shaders.ts'

const PARTS = 30
/** from one height to the next, in ms */
const CHANGE = 900
/** the ground's points each way */
const POINTS = 65
/** a square of lines is of so many screens each way where they look as large as they are meant to: all that is seen from there to twice as far is in it */
const SQUARE = 3
/** one line on so many of the screen's pixels in a fresh wind, however tilted; zoomed out; and in Chase and FPV. And the most there are of each size */
const ONE_ON = 12_000, ONE_OUT = 3500, ONE_AROUND = 50_000, MOST = 9000
/** between these zooms, 11.5 and 12.1 as the map's slider counts, it goes over into the many short lines of a map that is zoomed out; and how long the two are, in the screen's pixels at 1 m/s */
const OUT = 10.5, IN = 11.1, LONG = 125, SHORT = 45
/** the part of them that is seen at a time: the others are at the beginning or the end of their way, or left out in light wind */
const SHOWN = 0.5
/**
 * The nearest lines in the views from the vehicle, and how far around it the ground is known, in meters. Nearer ones would flash
 * by in no time, one after the other, as hail does.
 */
const NEAREST = 20, AROUND = 600
/** the sizes there are of them in those views, and on a map seen from above, where all of it is as far away */
const SIZES_AROUND = 5, SIZES_ABOVE = 3
/** between the layer over the ground and the air around the vehicle: gone in the one time, there in the other, in ms */
const GOES = 250, COMES = 600
/** the next picture after so many ms: 60 a second, and half of that on a phone and a tablet */
const next = (): number => (isTouch() ? 30 : 10)

function textureOf({ width, height, pixels }: WindMap): DataTexture {
  const image = new DataTexture(pixels, width, height, RGFormat, HalfFloatType)
  image.magFilter = image.minFilter = LinearFilter
  image.wrapS = RepeatWrapping
  image.needsUpdate = true
  return image
}

const part = (v: number): number => v - Math.floor(v)
/** from 0 to 1 as v goes from a to b, slow at both ends */
const smooth = (a: number, b: number, v: number): number => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t) }

export interface WindLayer extends CustomLayerInterface { show(map: WindMap, height: number): void }

/**
 * The wind as long soft lines that glide along it, in the color of its speed, each at its place and height over the world, and
 * near ones larger than far ones: in a layer over the ground, and in Chase and FPV in all of the air around the vehicle. A
 * line's way is worked out anew in each frame, from where it began: so nothing smears as the camera moves. They are of several
 * sizes, for near and for far, or a tilted view would have them in its middle alone; as it is zoomed the one size goes over
 * into the next, a line at a time.
 */
export function windLayer(map: GlMap, id: string): WindLayer {
  const ground = new Relief(map, false, POINTS), none = textureOf({ width: 1, height: 1, west: 0, pixels: new Uint16Array(2) })
  const many = () => Array.from({ length: WIND_LEVELS }, () => new Vector3())
  const u = {
    place: { value: new Matrix4() }, before: { value: none }, now: { value: none }, ground: { value: ground.texture }, groundAt: { value: new Vector3() }, blend: { value: 1 },
    boxes: { value: many() }, anchors: { value: many() }, cells: { value: new Vector3(1, 1, 0) }, rise: { value: new Vector3() }, over: { value: new Vector4() },
    eye: { value: new Vector2() }, screen: { value: new Vector2() }, unit: { value: 1 }, first: { value: 0 }, seconds: { value: 0 }, reach: { value: 0 },
    whole: { value: 1 }, wide: { value: 1 }, close: { value: 1 }, round: { value: 0 }, strength: { value: 0 }, least: { value: 30 }, levels: { value: WIND_LEVELS },
  }
  const strip = new PlaneGeometry(1, 1, PARTS, 1), geometry = new InstancedBufferGeometry()
  geometry.setIndex(strip.index)
  geometry.setAttribute('position', strip.getAttribute('position'))
  const material = new RawShaderMaterial({ uniforms: u, glslVersion: GLSL3, vertexShader: windVertex, fragmentShader: windFragment, depthWrite: false, side: DoubleSide, transparent: true })
  material.forceSinglePass = true
  const mesh = new Mesh(geometry, material), scene = new Scene(), camera = new Camera()
  mesh.frustumCulled = false
  scene.add(mesh)

  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let timer: ReturnType<typeof setTimeout> | undefined, changed = -Infinity, from = 0, to = 0, any = false
  let round = rigged(mapMode(map)), going: number | undefined, came = -Infinity
  const drop = (image: DataTexture) => { if (image !== none) image.dispose() }
  const again = () => {
    timer = undefined
    // a map that isn't shown is looked at again now and then
    if (document.hidden || !map.getContainer().checkVisibility()) timer = setTimeout(again, 500)
    else map.triggerRepaint()
  }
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
      if (!any) return
      const now = performance.now(), rad = Math.PI / 180
      // the one is gone before the other comes
      const wanted = rigged(mapMode(map))
      if (wanted === round) going = undefined
      else if (now - (going ??= now) >= GOES) { round = wanted; going = undefined; came = now }
      u.strength.value = going === undefined ? smooth(0, COMES, now - came) : 1 - (now - going) / GOES
      u.round.value = round ? 1 : 0

      // The eye, in the map's own measure and from its own view, so that nothing trembles against the ground.
      const c = MercatorCoordinate.fromLngLat(map.getCenter(), map.getCenterElevation()), meter = c.meterInMercatorCoordinateUnits()
      const { clientWidth: w, clientHeight: h } = map.getCanvas(), world = 512 * 2 ** map.getZoom(), half = Math.tan(map.getVerticalFieldOfView() * rad / 2)
      const focal = h / 2 / half, away = focal / world, sin = Math.sin(map.getPitch() * rad), cos = Math.cos(map.getPitch() * rad)
      const ahead = [Math.sin(map.getBearing() * rad), -Math.cos(map.getBearing() * rad)] as const
      const eye = { x: c.x - ahead[0] * sin * away, y: c.y - ahead[1] * sin * away, z: c.z + cos * away }, high = eye.z / meter

      // the ground, as far around as is worth it: past that it goes on as it is at its edge
      const looking = round ? ground.update(eye.x, eye.y, AROUND * meter, meter) : ground.update(c.x, c.y, (sin > 0.4 ? 3 : 1) * Math.max(w, h) / world, meter)
      const under = ground.over(c.x, c.y), a = HEIGHTS[from]!, b = HEIGHTS[to]!
      // a layer that would be over the eye is lowered: none of it would be seen
      const most = Math.max(10, 0.5 * (high - under)), t = Math.min(1, (now - changed) / CHANGE)
      // a hill higher than the wind's own height has it over it all the same, and so high that the next hill doesn't hide it
      const least = Math.max(30, 0.15 * (high - under)), up = Math.min(most, b.sea ? Math.max(least, b.height - under) : b.height)
      u.blend.value = t * t * (3 - 2 * t)
      if (t === 1 && u.before.value !== u.now.value) { drop(u.before.value); u.before.value = u.now.value }

      const square = SQUARE * Math.max(w, h), down = (high - under - up) * meter
      const nearest = round ? NEAREST * meter : Math.max(meter, (high - under - 1.45 * up) * meter / (cos + half * sin))
      const first = Math.floor(Math.log2(square * nearest / focal)), unit = 2 ** first
      const tilted = smooth(0.25, 0.55, sin)
      for (let i = 0; i < WIND_LEVELS; i++) {
        const side = unit * 2 ** i, far = side * focal / square
        // the middle of what is seen at that distance: straight ahead, or where the layer is
        const along = Math.max(-half * far, Math.min(half * far, (cos * far - down) / Math.max(sin, 0.01)))
        const out = round ? sin * far : (1 - tilted) * down * sin / Math.max(cos, 0.1) + tilted * (sin * far + cos * along)
        const at = [ahead[0] * out, ahead[1] * out, round ? -cos * far : 0] as const
        u.boxes.value[i]!.set(at[0] / unit, at[1] / unit, at[2] / unit)
        u.anchors.value[i]!.set(part((eye.x + at[0]) / side), part((eye.y + at[1]) / side), part((eye.z + at[2]) / side))
      }
      const near = round ? 1 : smooth(OUT, IN, map.getZoom())
      // seen from above all is as far away: two of the sizes are there
      u.levels.value = round ? SIZES_AROUND : sin > 0.2 ? WIND_LEVELS : SIZES_ABOVE
      // In a layer each place on the screen has one of them before it, and in the air around the vehicle one of each size.
      const each = round ? square ** 3 / focal / SIZES_AROUND / ONE_AROUND : square ** 2 / (ONE_OUT + (ONE_ON - ONE_OUT) * near)
      geometry.instanceCount = u.levels.value * Math.min(MOST, Math.round(each / SHOWN))
      const main = Array.from(args.defaultProjectionData.mainMatrix), deep = main[3]! * c.x + main[7]! * c.y + main[11]! * c.z + main[15]!
      u.place.value.fromArray(multiply(main, [unit, 0, 0, 0, 0, unit, 0, 0, 0, 0, unit, 0, eye.x, eye.y, eye.z, 1]))
      u.eye.value.set(eye.x, eye.y)
      u.screen.value.set(w, h)
      u.unit.value = unit
      u.first.value = first
      u.wide.value = square
      u.whole.value = unit * world * deep / square
      u.close.value = nearest * deep / away
      u.least.value = least
      // far out long ones would go across half an ocean, and the wind turns within less
      u.reach.value = (SHORT + (LONG - SHORT) * near) / square
      u.rise.value.set(meter / unit, high, most)
      u.over.value.set(a.height, b.height, a.sea ? 1 : 0, b.sea ? 1 : 0)
      u.groundAt.value.set(...ground.place(eye.x, eye.y, unit))
      u.seconds.value = still.matches ? 0 : now / 1000 % 3600
      const renderer = rendererOf(map, gl)
      if (isReady(map, renderer, scene, camera)) renderer.render(scene, camera)
      if (!still.matches || t < 1 || going !== undefined || now - came < COMES || looking) timer ??= setTimeout(again, next())
    },
    onRemove() {
      clearTimeout(timer)
      material.dispose()
      geometry.dispose()
      strip.dispose()
      ground.dispose()
      for (const image of new Set([u.before.value, u.now.value, none])) image.dispose()
    },
  }
}

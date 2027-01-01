/**
 * The aircraft around (ModelLayer.tsx), in the map's own picture: each its model at its height, and in Chase and FPV its
 * mark in the model's place, both red near the vehicle, then yellow, then green, and gray on the ground.
 */
import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import type { Earth } from '@tgcs/core/map3d/earth.ts'
import { BufferAttribute, BufferGeometry, Mesh, type Matrix3, type Matrix4, type RawShaderMaterial, type Vector2, type Vector3, type Vector4 } from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { multiply } from '@tgcs/core/map3d/matrix.ts'
import { distanceOf } from '@tgcs/core/mission/geodesy.ts'
import { smoothstep } from '@tgcs/core/util/math.ts'
import { predict } from '@tgcs/core/outputs/adsb/index.ts'
import { parseColor, readColor } from '@tgcs/core/theme/color.ts'
import { readSetting, useVehicles } from '../../stores/index.ts'
import { amount, rgbOf, token } from '../../theme/tokens.ts'
import { ABOVE_GROUND, drawnHalf } from '../airspace/sprites.ts'
import { swapped, type Swap } from '../airspace/swap.ts'
import { SHEET } from '../airspace/sheet.ts'
import { aircraftModel } from '../airspace/models.ts'
import { ADSB_MODELS, awayColors, bankOf, leavingTraffic, nearestTraffic, nearnessColor, planeColor, shownHeading, sprite, trafficFrom, useTraffic } from '../airspace/traffic.ts'
import { pixelsPerMeter } from '../eye.ts'
import type { ModelOptions } from '../ModelLayer.tsx'
import { mapMode, rigged } from '../view-mode.ts'
import { atFarEnd, pixels, rot } from './math.ts'
import { bodyDepthMaterial, bodyMaterial, discMaterial, edgeMaterial, markMaterial } from './shaders.ts'
import { pixelRatio } from '../../stores/form.ts'
import { isLimited } from '../quality.ts'
import { FlatAircraft, type Flat } from './flat.ts'

/** An aircraft's color, 0 to 1, and how much of it is seen. */
function solidColor(text: string): { tint: readonly number[]; alpha: number } {
  const c = parseColor(text) ?? { rgb: readColor(text) ?? [255, 255, 255], alpha: 1 }
  return { tint: c.rgb.map((v) => v / 255), alpha: c.alpha }
}
/** the edge round an aircraft, in pixels of the screen, as its picture's was */
const AIRCRAFT_EDGE = 1.6
/** an aircraft's circle is TP's ADSB Size across, a fifth of it on the ground, and no smaller than this on the screen, in pixels */
const ADSB_SIZE = 500, LEAST_MARK = 26
/** how much is seen of the ones on the ground, which stand in a heap at an airport: they have no edge either, by the maintainer */
const GROUNDED_SEEN = 0.2
/** and near them, where they stand apart: white and more of it seen, as their gray is that of an airport's concrete. From so many pixels to a meter to so many */
const GROUNDED_NEAR = 0.75, NEAR_FROM = 0.05, NEAR_TO = 0.2
/** the aircraft that have wings to bank with */
const WINGED = new Set([
  'light', 'small', 'large', 'heavy', 'highly_manuv', 'uav', 'unknown', 'glider', 'business_jet', 'widebody_twin', 'regional_turboprop', 'twin_turboprop',
  'twin_piston', 'military_transport', 'high_vortex_large', 'space', 'hang_glider', 'ultralight',
])
/** and no larger than this share of the picture's height */
const MOST_MARK = 0.11
/** the corners in place of that circle are this much of its size, by the maintainer: larger and smaller as it is */
const CORNERS = 0.5, /** and each of their lines so much of half a side */ CORNER_ARM = 0.45
interface Around { lat: number; lng: number; alt: number; color: readonly number[]; radius: number; away: number; /** its own color, 0 to 1, and how much of it is seen */ tint: readonly number[]; alpha: number; /** the ground under it, m above sea level */ ground: number; name: string; heading: number; /** degrees, right down for more */ bank: number; scale: number; /** how much of it is to be seen, 0 to 1 */ seen: number; grounded: boolean }

/** Its color and how much of it is seen: one on the ground is lighter, and more of it is seen, the nearer the map is. */
function shaded(g: Around, perMeter: number): { tint: readonly number[]; seen: number } {
  const close = g.grounded ? smoothstep(NEAR_FROM, NEAR_TO, perMeter) : 0
  return { tint: g.tint.map((v) => v + (1 - v) * close), seen: g.seen * (g.alpha + (GROUNDED_NEAR - g.alpha) * close) }
}

/** The aircraft around, for the map's own picture. */
export class Aircraft {
  readonly #map: GlMap
  readonly #markPool: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** each aircraft's body, its edge and its discs */
  readonly #bodies: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #edges: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  readonly #discs: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** the depth of each see-through one, drawn first with no color: only its nearest surface is then seen through */
  readonly #airDepths: Mesh<BufferGeometry, RawShaderMaterial>[] = []
  /** a model's solids: its body lit by its faces, its body for its edge, its discs */
  readonly #solids = new Map<string, { lit: BufferGeometry; edge: BufferGeometry; discs: BufferGeometry[]; low: number }>()
  #square: BufferGeometry | undefined
  /** their pictures, with Limited (quality.ts) */
  #flat: FlatAircraft | undefined
  /** how much of the models and of the marks is seen */
  #swap: Swap | undefined

  constructor(map: GlMap) {
    this.#map = map
  }
  dispose(): void {
    for (const m of [...this.#markPool, ...this.#bodies, ...this.#edges, ...this.#discs, ...this.#airDepths]) m.material.dispose()
    for (const g of this.#solids.values()) for (const x of [g.lit, g.edge, ...g.discs]) x.dispose()
    this.#square?.dispose()
    this.#flat?.dispose()
  }
  /** The aircraft around, the farthest first. `near`: a vehicle is connected, and each has the color of how near it is. */
  #traffic(options: ModelOptions, near: boolean): Around[] {
    if (!options.traffic) return []
    const now = Date.now()
    // how far each is from the selected vehicle, or from the middle of the map without one: what TP's 3D map colors it by
    const middle = this.#map.getCenter(), from = trafficFrom({ lat: middle.lat, lng: middle.lng })
    // those that were turned off go on for a moment, ever fainter (airspace/traffic.ts)
    const going = leavingTraffic(), colors = awayColors()
    if (going) this.#map.triggerRepaint()
    // as many as Max, the nearest
    return [...nearestTraffic(useTraffic.getState().planes, from, now).map((p) => ({ p, seen: 1 })), ...(going?.planes ?? []).map((p) => ({ p, seen: going!.seen }))].filter(({ p }) => p.obstacle === undefined).map(({ p, seen }) => {
      const at = predict(p, now), ground = this.#map.queryTerrainElevation([at.lng, at.lat]), away = distanceOf(from, at)
      const { name, scale } = sprite(p.category, p.type), color = nearnessColor(p, away, colors), plain = solidColor(planeColor(p))
      return {
        lat: at.lat, lng: at.lng, alt: Math.max(at.alt, (ground ?? at.alt) + ABOVE_GROUND), color, radius: ADSB_SIZE / 2 / (p.onGround ? 5 : 1), away,
        tint: near ? color : plain.tint, alpha: p.onGround ? GROUNDED_SEEN : plain.alpha, grounded: p.onGround, ground: ground ?? at.alt, name, heading: p.trackKnown ? shownHeading(p.id, p.heading) : 0, scale, seen,
        // a winged one leans into its turns; a helicopter, a balloon, a parachute and a truck stay level (by the maintainer)
        bank: p.trackKnown && !p.onGround && WINGED.has(name) ? bankOf(p.id, p.speed) : 0,
      }
    }).sort((a, b) => b.away - a.away)
  }
  /** a mesh of one of the pools, made the first time */
  #part(pool: Mesh<BufferGeometry, RawShaderMaterial>[], i: number, make: () => RawShaderMaterial, renderOrder: number): Mesh<BufferGeometry, RawShaderMaterial> {
    return (pool[i] ??= Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(undefined, make()), { matrixAutoUpdate: false, frustumCulled: false, renderOrder }))
  }
  #body(i: number) {
    return this.#part(this.#bodies, i, bodyMaterial, 2)
  }
  #edge(i: number) {
    return this.#part(this.#edges, i, edgeMaterial, 2)
  }
  #airDepth(i: number, of: Mesh<BufferGeometry, RawShaderMaterial>) {
    return this.#part(this.#airDepths, i, () => bodyDepthMaterial(of.material), 0)
  }
  #disc(i: number) {
    return this.#part(this.#discs, i, discMaterial, 3)
  }
  /** A model's solids; none until it has come (models.ts). */
  #model(name: string): { lit: BufferGeometry; edge: BufferGeometry; discs: BufferGeometry[]; low: number } | undefined {
    const have = this.#solids.get(name)
    if (have) return have
    const m = aircraftModel(name, () => this.#map.triggerRepaint())
    if (!m) return undefined
    const of = (mesh: { position: Float32Array; index: Uint32Array }) => new BufferGeometry().setAttribute('position', new BufferAttribute(mesh.position, 3)).setIndex(new BufferAttribute(mesh.index, 1))
    // lit the way its corners face, as each of the files says
    const lit = of(m.body).setAttribute('normal', new BufferAttribute(m.body.normal!, 3))
    // its edge goes out from its corners, one to a place: a file has one for each way a place faces, which would come apart
    const edge = mergeVertices(of(m.body))
    edge.computeVertexNormals()
    // how far below its middle it reaches, as a share of its half: it is lifted by that off the ground
    let low = 0
    for (let i = 2; i < m.body.position.length; i += 3) low = Math.min(low, m.body.position[i]!)
    const made = { lit, edge, discs: m.discs.map(of), low }
    this.#solids.set(name, made)
    return made
  }
  #mark(i: number): Mesh<BufferGeometry, RawShaderMaterial> {
    let m = this.#markPool[i]
    if (!m) {
      this.#square ??= new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3)).setIndex([0, 1, 2, 2, 1, 3])
      const material = markMaterial()
      m = this.#markPool[i] = Object.assign(new Mesh<BufferGeometry, RawShaderMaterial>(this.#square, material), { matrixAutoUpdate: false, frustumCulled: false, renderOrder: 1 })
    }
    return m
  }
  /** A mesh of each kind it draws, the first of each pool: a mark, a body, an edge and a disc. With Limited it draws none of them. */
  kinds(): Mesh[] {
    return isLimited() ? [] : [this.#mark(0), this.#body(0), this.#edge(0), this.#disc(0)]
  }
  /** With Limited each is a flat picture on the map, as large and in the same color as its model is from above. */
  #pictures(traffic: readonly Around[], earth: Earth): Mesh[] {
    if (!traffic.length) return []
    const all = traffic.map((g): Flat => {
      const at = MercatorCoordinate.fromLngLat([g.lng, g.lat]), perMeter = pixelsPerMeter(this.#map, g)
      const half = (drawnHalf(g.scale, perMeter) / perMeter) * SHEET.around * at.meterInMercatorCoordinateUnits()
      return { ...shaded(g, perMeter), name: g.name, alt: g.alt, edged: !g.grounded, place: multiply(earth.near(at.x, at.y), multiply([half, 0, 0, 0, 0, -half, 0, 0, 0, 0, half, 0, at.x, at.y, 0, 1], rot('z', -g.heading))) }
    })
    this.#flat ??= new FlatAircraft(() => this.#map.triggerRepaint())
    const mesh = this.#flat.of(all, rgbOf('map.casing').map((v) => v / 255), AIRCRAFT_EDGE * pixelRatio())
    return mesh ? [mesh] : []
  }
  /**
   * What the map's own picture has of the aircraft in this frame: their marks, then their models. `earth`: where the map has each place;
   * `width`, `height`: its picture's, in pixels; `nearZ`: the map's own.
   */
  draw(options: ModelOptions, earth: Earth, width: number, height: number, nearZ: number): Mesh[] {
    const shown: Mesh[] = []
    // their colors and their marks say how near the vehicle each is: with none connected there are none, by the maintainer
    const near = Object.keys(useVehicles.getState().vehicles).length > 0
    const traffic = this.#traffic(options, near), sheets: Mesh[] = [], near3 = rigged(mapMode(this.#map))
    if (isLimited()) return this.#pictures(traffic, earth)
    // drawn again while it changes: the map is while there are aircraft (ModelLayer.tsx)
    this.#swap = swapped(this.#swap, near3 && near, readSetting(ADSB_MODELS, false), performance.now())
    const { marks } = this.#swap, models = 1 - marks
    const edgeColor = (readColor(token('map.casing')) ?? [0, 0, 0]).map((v) => v / 255)
    let discs = 0
    let drawn = 0
    const cornered = amount('map.traffic.corners') > 0, casing = rgbOf('map.casing'), dpr = pixelRatio()
    const rounded = cornered ? amount('map.traffic.rounded') : 1, dot = cornered ? amount('map.traffic.dot') : 0
    // from the middle of a side to where its line begins
    const open = cornered ? 1 - CORNER_ARM : Math.sin((amount('map.traffic.gaps') * Math.PI) / 4)
    const openAside = cornered && amount('map.traffic.brackets') > 0 ? 0 : open
    traffic.forEach((g, i) => {
      const at = MercatorCoordinate.fromLngLat([g.lng, g.lat], g.alt)
      if (earth.behind(at.x, at.y)) return
      const meter = at.meterInMercatorCoordinateUnits(), main = earth.near(at.x, at.y)
      const world = atFarEnd(multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, at.x, at.y, at.z, 1]))
      // itself: as large as its picture on the 2D map from afar, and its own size up close
      // its model, at every tilt (by the maintainer)
      const model = models > 0 && world[15]! > nearZ ? this.#model(g.name) : undefined
      if (model) {
        const perMeter = pixelsPerMeter(this.#map, g), half = drawnHalf(g.scale, perMeter, near3) / perMeter, heads = multiply(rot('z', -g.heading), rot('y', g.bank))
        // all of it over the ground, which would hide the half of a large one below its middle where it is drawn wide from afar
        const lift = Math.max(0, g.ground + ABOVE_GROUND - model.low * half - g.alt), up = lift > 0 ? MercatorCoordinate.fromLngLat([g.lng, g.lat], g.alt + lift) : at
        const lifted = lift > 0 ? atFarEnd(multiply(main, [meter, 0, 0, 0, 0, -meter, 0, 0, 0, 0, meter, 0, up.x, up.y, up.z, 1])) : world
        const place = multiply(lifted, multiply(heads, [half, 0, 0, 0, 0, half, 0, 0, 0, 0, half, 0, 0, 0, 0, 1]))
        const { tint, seen: whole } = shaded(g, perMeter), seen = whole * models
        const body = this.#body(i), b = body.material.uniforms as { place: { value: Matrix4 }; turn: { value: Matrix3 }; base: { value: Vector4 } }
        b.place.value.fromArray(place)
        b.turn.value.set(heads[0]!, heads[4]!, heads[8]!, heads[1]!, heads[5]!, heads[9]!, heads[2]!, heads[6]!, heads[10]!)
        b.base.value.set(tint[0]!, tint[1]!, tint[2]!, seen)
        body.geometry = model.lit
        // the ones on the ground after all that fly, which they would cut a hole in: their depth is there before their color
        body.renderOrder = g.grounded ? 5 : 2
        const edge = this.#edge(i), e = edge.material.uniforms as { place: { value: Matrix4 }; size: { value: Vector2 }; edge: { value: number }; base: { value: Vector4 } }
        e.place.value.fromArray(place)
        e.size.value.set(width, height)
        e.edge.value = AIRCRAFT_EDGE * dpr
        e.base.value.set(edgeColor[0]!, edgeColor[1]!, edgeColor[2]!, seen)
        edge.geometry = model.edge
        // one seen through: its own depth first, which hides its faces behind and inside, and its edge inside its outline
        if (seen < 1) {
          const depth = this.#airDepth(i, body)
          depth.geometry = model.lit
          depth.renderOrder = g.grounded ? 4 : 0
          // three.js draws what is see-through after all that is not, whatever its order
          depth.material.transparent = g.grounded
          sheets.push(depth)
        }
        if (!g.grounded) sheets.push(edge)
        sheets.push(body)
        for (const d of model.discs) {
          const disc = this.#disc(discs++), u = disc.material.uniforms as { place: { value: Matrix4 }; base: { value: Vector4 } }
          u.place.value.fromArray(place)
          // its color made lighter, a quarter seen
          u.base.value.set(0.5 + tint[0]! / 2, 0.5 + tint[1]! / 2, 0.5 + tint[2]! / 2, 0.3 * seen)
          disc.geometry = d
          disc.renderOrder = g.grounded ? 6 : 3
          sheets.push(disc)
        }
      }
      // its mark
      if (marks <= 0) return
      // Not one beside or behind the camera: there a meter is ever more pixels, and its mark would fill the picture from
      // outside it, on and off as the camera turns
      const depth = world[15]!
      if (!(depth > nearZ * 2)) return
      const each = pixels(world, 1, width, height)
      if (!(each > 0)) return
      const mesh = this.#mark(drawn++)
      const { place, size, tint, strength, outline, drawn: reach, casing: edge } = mesh.material.uniforms as { place: { value: Matrix4 }; size: { value: Vector2 }; tint: { value: Vector3 }; strength: { value: number }; outline: { value: Vector4 }; drawn: { value: Vector3 }; casing: { value: Vector3 } }
      // as wide on the screen as its circle is at its distance: no smaller than can be found, and no larger than a part of the picture
      const circle = Math.min(Math.max(g.radius * each, LEAST_MARK * dpr), MOST_MARK * height) * (0.5 + 0.5 * marks)
      // the line reaches out of its outline by half its width, and by the dark edge
      const half = cornered ? circle * CORNERS : circle - 3 * dpr, radius = half + 3 * dpr
      outline.value.set(half, half * rounded, half * open, half * openAside)
      reach.value.set(radius, dpr, dot)
      edge.value.set(casing[0] / 255, casing[1] / 255, casing[2] / 255)
      strength.value = marks * g.seen * (g.grounded ? GROUNDED_SEEN : 1)
      place.value.fromArray(world)
      size.value.set((radius * 2) / width, (radius * 2) / height)
      tint.value.set(g.color[0]!, g.color[1]!, g.color[2]!)
      shown.push(mesh)
    })
    shown.push(...sheets)
    return shown
  }
}

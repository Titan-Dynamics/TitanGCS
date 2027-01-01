/**
 * The vehicles as models at their height, from whatever side the map is looked at, and the aircraft around, as marks in
 * Chase and FPV. TP Map3D.Vehicles.cs, VehicleOverlay.DrawModel and Overlays/AdsbOverlay.cs: a model for each type or the person's
 * own file, the selected vehicle in the chosen two colors, the others half transparent; an aircraft red near the vehicle,
 * then yellow, then green, and gray on the ground. The aircraft are drawn by MapLibre in its own picture, so the ground hides
 * what is behind it. The vehicles are drawn with the same camera in a picture of their own over the map's markers, which
 * are over MapLibre's: a vehicle is never under a waypoint, nor behind a hill. From afar a model is as large as the 2D map's
 * picture of it was, so that it can be found. On a flat map the vehicles are pictures of their models (VehicleSprites.tsx).
 */
import { earthOf } from './globe.ts'
import { useEffect, useMemo, useRef } from 'react'
import type { CustomLayerInterface, CustomRenderMethodInput, Map as GlMap } from 'maplibre-gl'
import { Camera, Scene } from 'three'
import { predict, type Plane } from '@tgcs/core/outputs/adsb/index.ts'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { defaults, modelColors, useMap3D, type ModelColors } from '../map3d/settings.ts'
import { useSceneVehicles } from '../map3d/vehicles.ts'
import { readSetting, useSelectedKey } from '../stores/index.ts'
import { useTraffic } from './airspace/traffic.ts'
import { useMap } from './MapView.tsx'
import { Aircraft } from './models/aircraft.ts'
import { avoidRings, linesFade, vehicleLines } from './models/lines.ts'
import { Vehicles } from './models/vehicles.ts'
import { posesOf } from './poses.ts'
import { isLimited, SEEN_PX, useLimited } from './quality.ts'
import { sameShapes } from './lines3d.ts'
import { rendererOf, sceneOf, type Shapes3 } from './scene3d.ts'
import { frameLoop, mapSight, repaint } from './sight.ts'
import { VehicleSprites } from './VehicleSprites.tsx'

export { LENGTH, LINES } from './models/lines.ts'
export { LEAST, leastNow } from './models/vehicles.ts'

export interface ModelOptions { scale: number; colors: ModelColors; stlPath: string; selected: string | undefined; hide: string | undefined; /** the aircraft around are drawn */ traffic: boolean }

/** the picture of an aircraft that is this far off the map can still reach onto it, in px */
const BESIDE = 100
/** Whether an aircraft that is on a flat map has moved as far as can be seen in so many ms. */
function hasMoved(map: GlMap, p: Plane, ms: number): boolean {
  if ((p.speed * ms) / 1000 < SEEN_PX * metersPerPixel(p.lat, map.getZoom())) return false
  const { x, y } = map.project(predict(p, Date.now())), { clientWidth: w, clientHeight: h } = map.getContainer()
  return x > -BESIDE && y > -BESIDE && x < w + BESIDE && y < h + BESIDE
}

class Models implements CustomLayerInterface {
  readonly id = 'vehicle-models'
  readonly type = 'custom'
  readonly renderingMode = '3d'
  readonly #map: GlMap
  readonly #scene = Object.assign(new Scene(), { matrixWorldAutoUpdate: false })
  readonly #camera = new Camera()
  /** the vehicles, in a picture of their own over the map's markers (models/vehicles.ts); none on a flat map */
  readonly #vehicles: Vehicles | undefined
  /** the aircraft around, in the map's own (models/aircraft.ts) */
  readonly #aircraft: Aircraft
  options: ModelOptions = { scale: defaults.scale, colors: modelColors(), stlPath: '', selected: undefined, hide: undefined, traffic: true }

  /** `over`: a canvas over the map and its markers, as large as the map */
  constructor(map: GlMap, over: HTMLCanvasElement | null) {
    this.#map = map
    this.#vehicles = over ? new Vehicles(map, over) : undefined
    this.#aircraft = new Aircraft(map)
  }
  onRemove(): void {
    this.#vehicles?.dispose()
    this.#aircraft.dispose()
  }
  #warm = false
  render(gl: WebGL2RenderingContext | WebGLRenderingContext, args: CustomRenderMethodInput): void {
    // the programs of an aircraft's mark and of its solid, the first time, before one is seen from the side and waits for them
    if (!this.#warm) {
      this.#warm = true
      rendererOf(this.#map, gl).compile(Object.assign(new Scene(), { children: this.#aircraft.kinds() }), this.#camera)
    }
    const earth = earthOf(args)
    const { drawingBufferWidth: width, drawingBufferHeight: height } = gl
    this.#vehicles?.draw(this.options, earth, width, height, this.#camera)
    const shown = this.#aircraft.draw(this.options, earth, width, height, args.nearZ)
    this.#scene.children = shown
    if (shown.length) rendererOf(this.#map, gl).render(this.#scene, this.#camera)
  }
}

/**
 * `hide`: the vehicle that is looked from: its model fades out as the camera comes to it, and its lines are not drawn.
 * `traffic`: the aircraft around are drawn; not on PLAN's map, which has none in TP (FlightPlanner.cs).
 */
export function ModelLayer({ hide, traffic = true }: { hide?: string | undefined; traffic?: boolean }) {
  const map = useMap()
  const over = useRef<HTMLCanvasElement>(null)
  const scenes = useSceneVehicles()
  const { scale, primary, secondary, stlPath } = useMap3D()
  const selected = useSelectedKey()
  const limited = useLimited()
  const layer = useRef<Models>(undefined)
  useEffect(() => {
    const l = new Models(map, over.current)
    layer.current = l
    map.addLayer(l)
    return () => {
      layer.current = undefined
      // the map may have been removed first, or have lost the layer with its style: asked to remove one it has not, it says so as an error
      try { if (map.getLayer(l.id)) map.removeLayer(l.id) } catch { /* gone */ }
    }
  }, [map])
  useEffect(() => { posesOf(map).scenes = scenes }, [map, scenes])
  // While ADSB is on and has aircraft, the map is drawn every frame where it is seen, so that they fly on smoothly between
  // its words, as they do with a vehicle that moves: with none, nothing else draws it again (by the maintainer). Not while
  // its screen is out of sight (sight.ts), nor while the map is hidden on it. A flat map only with new words, and as one that
  // is on it has moved as far as can be seen
  useEffect(() => {
    if (!traffic) return
    let had: unknown, last = 0
    const loop = frameLoop(mapSight(map), () => {
      const { planes } = useTraffic.getState(), now = performance.now()
      if (isLimited() && planes === had && !planes.some((p) => hasMoved(map, p, now - last))) return
      had = planes
      last = now
      if (map.getContainer().checkVisibility({ visibilityProperty: true })) map.triggerRepaint()
    }, () => {
      const t = useTraffic.getState()
      return t.on && t.planes.length > 0
    })
    const off = useTraffic.subscribe(loop.wake)
    return () => {
      off()
      loop.stop()
    }
  }, [map, traffic])
  const options = useMemo<ModelOptions>(() => ({ scale, colors: { primary, secondary }, stlPath, selected, hide, traffic }), [scale, primary, secondary, stlPath, selected, hide, traffic])
  useEffect(() => {
    if (layer.current) layer.current.options = options
    repaint(map)
  }, [map, options])
  // Their lines, with every frame as they move: the selected one's, and the others' where they are drawn as it is
  // (Map Settings, Other Vehicles: Normal); not of the one looked from, whose view they would cross
  useEffect(() => {
    const poses = posesOf(map), scene = sceneOf(map)
    let was = new Map<string, Shapes3>()
    const give = (now: Map<string, Shapes3>) => {
      for (const id of was.keys()) {
        if (now.has(id)) continue
        scene.set(id, undefined)
        scene.clear(id, undefined)
      }
      // what has not moved is not given again
      for (const [id, shapes] of now) if (!sameShapes(shapes, was.get(id))) scene.set(id, shapes)
      was = now
    }
    const off = poses.use(() => {
      const others = readSetting('GMapMarkerBase_InactiveStyle', 'Transparent'), now = new Map<string, Shapes3>()
      const seen = poses.all().filter((p) => p.key !== hide), rings = seen.flatMap((p) => avoidRings(map, p))
      for (const p of seen) {
        const id = `vehicle-lines ${p.key}`, lines = p.key === selected || others === 'Normal' ? vehicleLines(map, p) : []
        if (!lines.length) continue
        now.set(id, { lines, over: true })
        // each vehicle's apart, as they fade in round it
        if (!was.has(id)) scene.clear(id, () => linesFade(map, p.key))
      }
      if (rings.length) now.set('avoid-rings', { lines: rings, over: true })
      give(now)
    })
    return () => {
      off()
      give(new Map())
    }
  }, [map, selected, hide])
  if (limited) return <VehicleSprites options={options} />
  // over the markers and under their texts, as the vehicles' numbers are (VehicleLayer.tsx); the mouse goes through it
  return <canvas ref={over} className="canvas" style={{ zIndex: 2 }} aria-hidden="true" />
}

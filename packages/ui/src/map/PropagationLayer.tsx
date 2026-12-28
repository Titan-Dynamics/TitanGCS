import './propagation.css'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { ExpressionSpecification, Map as GlMap } from 'maplibre-gl'
import { clearanceColors, heightColors, heightRange, rainbowGradient, type ColorAt } from '@tgcs/core/propagation/index.ts'
import { readField, services, useField, useSelectedKey, useSetting, useUnits } from '../stores/index.ts'
import { nearArea } from './area.ts'
import { circlePoints, collection, GeoLayer, lineFeature } from './layers.tsx'
import { useMap, type LngLat } from './MapView.tsx'
import { COLORS, colorSource, LOWEST } from './terrain.ts'
import { slot } from '../theme/tokens.ts'

interface Home { lat: number; lng: number; alt: number }
const set = (h: Home | undefined): h is Home => h !== undefined && (h.lat !== 0 || h.lng !== 0)
const RETRY_MS = 5000
const failed = (e: unknown) => { if (!(e instanceof Error && e.name === 'AbortError')) console.error('Propagation', e) }

/**
 * The terrain colors, the RF coverage and the range that is left, as the Propagation window sets them. `home` is where the antenna
 * is; the vehicle's own home without it. TP ExtLibs/Maps/Propagation.cs
 */
export function PropagationLayer({ home: given }: { home?: Home | undefined }) {
  const own = useField<Home | undefined>('HomeLocation', undefined)
  const home = given ?? own
  const [clear] = useSetting('Propagation_Elemap', false)
  const [height] = useSetting('Propagation_Termap', false)
  const [rf] = useSetting('Propagation_RFmap', false)
  const [atHome] = useSetting('Propagation_home_kmleft', false)
  const [atDrone] = useSetting('Propagation_drone_kmleft', false)
  const vehicle = useSelectedKey() !== undefined
  return <>
    {((clear && vehicle) || height) && <TerrainColors mode={clear && vehicle ? 'clearance' : 'height'} />}
    {rf && set(home) && <RfCoverage home={home} />}
    {vehicle && (atHome || atDrone) && <RangeLeft home={atHome && set(home) ? home : undefined} drone={atDrone} />}
  </>
}

const ID = 'terrain-colors'
/** The lowest and the highest ground near by in view, which the colors go between, as the map comes to rest or goes on; `far`: from too far out for heights. */
function useHeights(map: GlMap, wanted: boolean): { range: ReturnType<typeof heightRange>; far: boolean } {
  const [range, setRange] = useState<ReturnType<typeof heightRange>>()
  const [far, setFar] = useState(false)
  useEffect(() => {
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined, busy = false, again = false
    const look = async () => {
      // the map's tiles of 256 pixels are a zoom deeper than it is
      const out = map.getZoom() < LOWEST - 1
      setFar(out)
      if (!wanted || out) return
      const g = await services.call('elevation.grid', { area: nearArea(map), columns: 64, rows: 64 }, { signal: abort.signal })
      if (abort.signal.aborted) return
      setRange((was) => {
        const now = heightRange(g.heights) ?? was
        return now && was && now.low === was.low && now.high === was.high ? was : now
      })
      if (g.loading) soon(RETRY_MS)
    }
    // one after the other, and not once the map is still: one that goes with a vehicle never is
    const run = () => {
      timer = undefined
      busy = true
      again = false
      look().catch(failed).finally(() => {
        busy = false
        if (again && !timer) soon()
      })
    }
    const soon = (ms = 300) => { if (!abort.signal.aborted) timer ??= setTimeout(run, ms) }
    const moved = () => {
      if (busy) again = true
      else soon()
    }
    run()
    map.on('move', moved)
    map.on('resize', moved)
    const off = services.on('elevation', moved)
    return () => {
      abort.abort()
      clearTimeout(timer)
      map.off('move', moved)
      map.off('resize', moved)
      off()
    }
  }, [map, wanted])
  return { range, far }
}

/** The ground in colors by its height, from the tiles of heights it is made of: near and far, from above and tilted, and at each altitude at once. */
function TerrainColors({ mode }: { mode: 'clearance' | 'height' }) {
  const map = useMap()
  const unit = useUnits().alt
  const [clearance] = useSetting('Propagation_Clearance', 5)
  const [band] = useSetting('Propagation_Setalt', false)
  const [low] = useSetting('Propagation_Minalt', 100)
  const [high] = useSetting('Propagation_Maxalt', 400)
  const [scale] = useSetting('Propagation_ShowScale', false)
  // a tenth of a meter is finer than the colors
  const altitude = Math.round(useField('altasl', 0) * 10) / 10
  const { range: seen, far } = useHeights(map, mode === 'height' && !band)
  const range = band ? { low, high } : seen
  const colors = useMemo(() => (mode === 'clearance' ? clearanceColors(altitude, clearance) : range && heightColors(range.low, range.high, band)), [mode, altitude, clearance, range?.low, range?.high, band])
  const latest = useRef(colors)

  useEffect(() => {
    const remove = () => {
      if (map.getLayer(ID)) map.removeLayer(ID)
      if (map.getSource(COLORS)) map.removeSource(COLORS)
    }
    const place = () => {
      remove()
      map.addSource(COLORS, colorSource())
      // over the base map and under everything else
      const above = map.getStyle().layers.find((l) => l.id !== 'ground' && !l.id.startsWith('base:'))?.id
      map.addLayer({ id: ID, type: 'color-relief', source: COLORS, paint: { 'color-relief-color': ramp(latest.current) } }, above)
    }
    place()
    // another source of heights has them at other zooms
    const off = services.on('elevation', place)
    return () => {
      off()
      try { remove() } catch { /* the map is gone */ }
    }
  }, [map])
  useEffect(() => {
    latest.current = colors
    if (map.getLayer(ID)) map.setPaintProperty(ID, 'color-relief-color', ramp(colors))
  }, [map, colors])

  const shown = (m: number) => `${Math.round(m * unit.multiplier)} ${unit.name}`
  if (far) return <div className="pill ghost s12 terrain-scale">Zoom in to color the terrain</div>
  if (!scale || (mode === 'height' && !range)) return null
  return (
    <div className="terrain-scale" role="img" aria-label={mode === 'clearance' ? `Clearance, red 0 to pink ${shown(clearance)}` : `Elevation, red ${shown(range!.high)} to pink ${shown(range!.low)}`}
      style={{ background: rainbowGradient }}>
      <span className="n">{mode === 'clearance' ? shown(0) : shown(range!.high)}</span>
      <span>{mode === 'clearance' ? 'Rel to Terrain' : 'Elevation (AMSL)'}</span>
      <span className="n">{mode === 'clearance' ? shown(clearance) : shown(range!.low)}</span>
    </div>
  )
}
/** The colors as MapLibre takes them; none before the heights are known. */
const ramp = (colors: readonly ColorAt[] = [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0)']]): ExpressionSpecification =>
  ['interpolate', ['linear'], ['elevation'], ...colors.flat()] as ExpressionSpecification

const rfLayers = [{ id: 'rf-line', type: 'line' as const, paint: { 'line-color': slot('map.range.edge'), 'line-width': 3, 'line-dasharray': [3, 2] }, layout: { 'line-join': 'round' as const } }]
function RfCoverage({ home }: { home: Home }) {
  const [antenna] = useSetting('Propagation_Height', 2)
  const [km] = useSetting('Propagation_Range', 2)
  const [clearance] = useSetting('Propagation_Clearance', 5)
  const [step] = useSetting('Propagation_Rotational', 1)
  const [outline, setOutline] = useState<LngLat[]>([])
  const { lat, lng, alt } = home
  useEffect(() => {
    const abort = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    let drawn: number | undefined
    let again = false
    // the altitude changes all the time in flight: the next outline starts a third of a second after one is done, as TP's
    const look = async () => {
      const altitude = Math.round((readField('altasl') ?? 0) * 10) / 10
      if (altitude !== drawn || again) {
        const r = await services.call('elevation.sight', {
          home: { lat, lng, alt }, altitude, antenna, range: km * 1000, clearance, step: step > 0 ? step : 1,
        }, { signal: abort.signal })
        if (abort.signal.aborted) return
        setOutline(r.outline)
        drawn = altitude
        again = r.missing
      }
      timer = setTimeout(run, again ? RETRY_MS : 333)
    }
    const run = () => { look().catch(failed) }
    run()
    return () => {
      abort.abort()
      clearTimeout(timer)
    }
  }, [lat, lng, alt, antenna, km, clearance, step])
  const data = useMemo(() => collection(outline.length > 1 ? [lineFeature(outline)] : []), [outline])
  return <GeoLayer id="rf" data={data} layers={rfLayers} />
}

const ringLayers = [{ id: 'range-line', type: 'line' as const, paint: { 'line-color': ['get', 'color'] as ['get', string], 'line-width': 1, 'line-dasharray': [6, 4] } }]
/** TP GMapMarkerDistance: red at the distance the battery has left, orange at a share of it. */
function RangeLeft({ home, drone }: { home: Home | undefined; drone: boolean }) {
  const [share] = useSetting('Propagation_Tolerance', 0.8)
  const meters = useField('battery_kmleft', 0) * 1000
  const lat = useField('lat', 0)
  const lng = useField('lng', 0)
  const data = useMemo(() => {
    if (!(meters > 0) || meters > 5_000_000) return undefined
    const at = [...(home ? [{ lat: home.lat, lng: home.lng }] : []), ...(drone && (lat || lng) ? [{ lat, lng }] : [])]
    return collection(at.flatMap((c) => [[meters, slot('map.range.limit')], ...(share > 0 ? [[meters * share, slot('map.range.warn')]] : [])].map(([r, color]) => {
      const points = circlePoints(c, r as number)
      return lineFeature([...points, points[0]!], { color })
    })))
  }, [home, drone, lat, lng, meters, share])
  return <GeoLayer id="range" data={data} layers={ringLayers} />
}

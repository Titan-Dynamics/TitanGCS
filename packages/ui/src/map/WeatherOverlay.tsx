import { MercatorCoordinate, type Map as GlMap } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSetting } from '../stores/index.ts'
import { useMap } from './MapView.tsx'
import { FORECAST, localArea, nearest, nothing, PICTURE, regionArea, serves, skyReading, weatherGrid, worldArea, type Field, type Grid } from './weather.ts'
import { CloudMap, type Tiers } from './cloud-map.ts'
import { readField, useVehicles } from '../stores/vehicles.ts'
import { coverAt, type Satellite } from './satellite.ts'
import { FORECAST_FRESH, FORECAST_OLD, FRESH, RADAR_FRESH, forecastOf, radarOf, satelliteOf } from './weather-source.ts'
import { weatherLayer } from './weather-layer.ts'
import { OLDEST } from './radar.ts'
import { RainMap, weatherRain, type Rains } from './rain-map.ts'
import { weatherSky } from './clouds.ts'
import { useWind } from './use-wind.ts'
import { useShownSky } from './shown-sky.ts'
import { mapSight, repaint } from './sight.ts'

/** what is on the map, of which area and since when, and what was asked for last */
interface Shown<T> { at: number; grid?: Grid; value?: T; asked?: object | undefined }
/** what is older than this isn't shown for want of a newer one, in ms */
const OLD = 30 * 60_000

let layers = 0
/** the middle of the map in Mercator's plane, and how much of the world it shows */
function viewOf(map: GlMap): [x: number, y: number, span: number] {
  const c = MercatorCoordinate.fromLngLat(map.getCenter().wrap()), { clientWidth: w, clientHeight: h } = map.getContainer()
  return [c.x, c.y, Math.max(w, h) / (512 * 2 ** map.getZoom())]
}

const covers = (s: Satellite, x: number, y: number) => Math.abs(x - s.left - s.span / 2 - Math.round(x - s.left - s.span / 2)) < s.span / 2 && Math.abs(y - s.top - s.span / 2) < s.span / 2

/** `cloudless`: never with clouds, whatever is chosen. */
export function Weather({ cloudless }: { cloudless: boolean }) {
  const [wind] = useSetting('Weather_Wind', false), [rain] = useSetting('Weather_Rain', false), [covered] = useSetting('Weather_Clouds', false)
  const clouds = covered && !cloudless
  return wind || rain || clouds ? <Conditions wind={wind} rain={rain} clouds={clouds} /> : null
}

function Conditions({ wind, rain, clouds }: { wind: boolean; rain: boolean; clouds: boolean }) {
  const map = useMap()
  const [field, setField] = useState<Field | null>()
  // what the satellites see, of each area; null when they were asked and none answered
  const [tiers, setTiers] = useState<Tiers | null>()
  const [cover, setCover] = useState<number>()
  // the forecast around the middle of the map, whatever the zoom: how high the clouds are is by it
  const [near, setNear] = useState<{ base: number; ground: number }>()
  const sky = useMemo(() => (tiers === undefined || (tiers && cover === undefined && !field) ? undefined : skyReading(clouds, field ?? (tiers ? nothing : undefined), cover)), [clouds, field, tiers, cover])
  const cloudMap = useRef<CloudMap>(undefined)
  // the wind has a source of its own
  const active = rain || clouds, blows = useWind(map, wind)
  useEffect(() => {
    if (!active) return
    let over = false
    // What is shown stays until there is something better for the view. Zooming within what it has asks for nothing.
    const forecast: Shown<Field> = { at: 0 }, pictures = { world: { at: 0 }, region: { at: 0 }, local: { at: 0 } } as Record<keyof Tiers, Shown<Satellite>>
    let around: Shown<Field> = { at: 0 }
    const show = <T,>(shown: Shown<T>, grid: Grid, load: Promise<T | undefined>, set: (value: T | null) => void) => {
      const asked = shown.asked = {}
      void load.catch(() => undefined).then((value) => {
        if (over || shown.asked !== asked) return
        shown.asked = undefined
        // one that failed takes nothing away, unless what is there is old or of another place
        if (value === undefined && shown.value && Date.now() - shown.at < FORECAST_OLD && serves(shown.grid!, ...viewOf(map), -2)) return
        if (value !== undefined) Object.assign(shown, { at: Date.now(), grid, value })
        else Object.assign(shown, { at: 0, grid: undefined, value: undefined })
        set(value ?? null)
        cloudAbove()
      })
    }
    const cloudAbove = () => {
      const [x, y] = viewOf(map)
      const { local, region, world } = pictures
      let here: number | undefined
      for (const p of [local, region, world]) if (p.value && here === undefined && covers(p.value, x, y)) here = coverAt(p.value, x, y)
      setCover(here)
      const row = (around.value && nearest(around.value, x, y)) ?? (forecast.value && nearest(forecast.value, x, y))
      if (row) setNear((was) => (was?.base === row.base && was.ground === row.ground ? was : { base: row.base, ground: row.ground }))
    }
    // The clouds are fetched for areas and not for views: first around the middle of the map, then around the vehicle, and
    // behind that the region and the world, so that they are there by the time the map is zoomed out.
    const fetchTier = async (tier: keyof Tiers, grid: Grid) => {
      const p = pictures[tier]
      const value = await satelliteOf(grid).catch(() => undefined)
      if (over) return
      if (value) Object.assign(p, { at: Date.now(), grid, value })
      else if (p.value && Date.now() - p.at > OLD) Object.assign(p, { at: 0, grid: undefined, value: undefined })
      const have = Object.fromEntries(Object.entries(pictures).map(([k, v]) => [k, v.value])) as Tiers
      if (have.local ?? have.region ?? have.world) setTiers((was) => (was && was.local === have.local && was.region === have.region && was.world === have.world ? was : have))
      else if (tier === 'world') setTiers(null)
      cloudAbove()
    }
    let building = false
    const build = async () => {
      if (building) return
      building = true
      try {
        const [x, y, span] = viewOf(map)
        const does = (p: Shown<unknown>, step: number) => p.grid && Date.now() - p.at < FRESH && serves(p.grid, x, y, step, PICTURE)
        const world = () => (pictures.world.grid && Date.now() - pictures.world.at < FRESH ? undefined : fetchTier('world', worldArea()))
        const local = async () => {
          const grid = localArea(x, y)
          if (!does(pictures.local, grid.step)) await fetchTier('local', grid)
        }
        const first = local(), far = span > 1 / 8 ? world() : undefined
        const low = weatherGrid(x, y, 0)
        if (!(around.grid && Date.now() - around.at < FORECAST_FRESH && serves(around.grid, x, y, 0))) {
          const value = await forecastOf(low).catch(() => undefined)
          if (value) around = { at: Date.now(), grid: low, value }
          cloudAbove()
        }
        await first
        if (over) return
        const lat = readField('lat', useVehicles.getState().selected), lng = readField('lng', useVehicles.getState().selected)
        if (lat && lng && Math.abs(lat) < 85) {
          const v = MercatorCoordinate.fromLngLat([lng, lat])
          // kept for when the map goes there
          if (!pictures.local.grid || !serves(pictures.local.grid, v.x, v.y, 0, PICTURE)) await Promise.allSettled([satelliteOf(localArea(v.x, v.y)), forecastOf(weatherGrid(v.x, v.y, 0))])
        }
        const region = regionArea(x, y)
        await Promise.all([does(pictures.region, region.step / 2) ? undefined : fetchTier('region', region), far ?? world(), forecastOf(weatherGrid(x, y, 1)).catch(() => undefined)])
      } finally {
        building = false
      }
    }
    const refresh = () => {
      const { clientWidth: w, clientHeight: h } = map.getContainer()
      if (!w || !h || !mapSight(map).shown()) return
      const view = viewOf(map)
      if (!(forecast.grid && Date.now() - forecast.at < FORECAST_FRESH && serves(forecast.grid, ...view, FORECAST))) {
        const grid = weatherGrid(...view)
        show(forecast, grid, forecastOf(grid), setField)
      }
      if (clouds) void build()
      cloudAbove()
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const resume = () => { repaint(map); refresh() }
    const schedule = () => {
      // A following camera may end a move on every telemetry frame.
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        refresh()
      }, 900)
    }
    map.on('moveend', schedule)
    map.on('resize', schedule)
    // as its screen is back, what had grown old meanwhile
    const off = mapSight(map).onChange((on) => { if (on) resume() })
    const poll = setInterval(() => refresh(), 10_000)
    refresh()
    return () => {
      over = true
      clearTimeout(timer)
      clearInterval(poll)
      map.off('moveend', schedule)
      map.off('resize', schedule)
      off()
    }
  }, [map, active, clouds])

  const shown = useMemo(() => sky && near ? { reading: sky, low: near.base, base: near.ground + near.base } : sky && { reading: sky, low: sky.base, base: sky.ground + sky.base }, [sky, near])
  useEffect(() => {
    if (!clouds) return
    const made = cloudMap.current = new CloudMap()
    return () => {
      weatherSky.delete(map)
      cloudMap.current = undefined
      made.dispose()
      repaint(map)
    }
  }, [map, clouds])
  useEffect(() => {
    const made = cloudMap.current
    if (!made || !shown) return
    made.set(tiers ?? {}, field ?? undefined, tiers === null)
    // the one object stays, as the layers have it
    const has = weatherSky.get(map)
    if (has) Object.assign(has, shown, { rain })
    else weatherSky.set(map, { ...shown, clouds: made, rain, over: 0 })
    useShownSky.setState({ sky: {
      tiers: tiers ?? {}, alone: tiers === null, low: shown.low, base: shown.base,
      forecast: field ? { left: field.grid.left, top: field.grid.top, step: field.grid.step, size: field.grid.size, cloud: Float32Array.from(field.rows, (r) => r.cloud / 100) } : undefined,
    } })
    repaint(map)
  }, [map, clouds, shown, tiers, field, rain])

  const radar = useRadar(map, rain)
  const seen = shown !== undefined
  const layer = useRef<{ map: GlMap; id: string }>(undefined)
  const drop = (old: typeof layer.current) => { if (old?.map.getLayer(old.id)) old.map.removeLayer(old.id) }
  useEffect(() => {
    const drawn = field ?? (tiers || radar ? nothing : undefined), old = layer.current
    if (!active || !drawn) return
    // the new one is there before the old one goes: its programs are kept then
    const id = `weather-${++layers}`
    map.addLayer(weatherLayer(map, drawn, clouds && seen ? weatherSky.get(map) : undefined, { rain, clouds }, id, radar), map.getLayer('clouds') ? 'clouds' : undefined)
    layer.current = { map, id }
    drop(old)
    repaint(map)
  }, [map, active, field, tiers === undefined || tiers === null, clouds, seen, rain, radar])
  useEffect(() => () => { drop(layer.current); layer.current = undefined }, [map, active])

  // Nothing is written on the map, by the maintainer: that corner is ADS-B's. The sources are named in Map Settings.
  const has = [blows && 'wind', active && field && 'forecast', active && clouds && tiers && 'satellites', active && radar && 'radar'].filter(Boolean).join(' ')
  useEffect(() => {
    const { dataset } = map.getContainer()
    dataset['weather'] = has
    return () => { delete dataset['weather'] }
  }, [map, has])
  return null
}

/** The rain radar of the map while it is asked for. */
function useRadar(map: GlMap, on: boolean) {
  const [radar, setRadar] = useState<RainMap>()
  useEffect(() => {
    if (!on) return
    const made = new RainMap(), have: Rains = {}
    let over = false, busy = false, timer: ReturnType<typeof setTimeout> | undefined
    // the area it has does until the map leaves it: between two of them it would go from one to the other and back
    const areas: Partial<Record<keyof Rains, Grid>> = {}
    const kept = (tier: 'local' | 'region', grid: Grid, x: number, y: number) => {
      const had = areas[tier]
      return (areas[tier] = had && serves(had, x, y, grid.step / 2, PICTURE) ? had : grid)
    }
    const put = async (tier: keyof Rains, grid: Grid) => {
      const value = await radarOf(grid).catch(() => undefined)
      if (over) return
      if (value) have[tier] = value
      // rain moves: what is old is taken away and not shown as if it were now
      for (const t of ['world', 'region', 'local'] as const) if (have[t] && Date.now() - have[t].time > OLDEST) delete have[t]
      made.set(have)
      if (have.local ?? have.region ?? have.world) { weatherRain.set(map, made); setRadar(made) } else { weatherRain.delete(map); setRadar(undefined) }
      repaint(map)
    }
    const refresh = async () => {
      if (busy || !mapSight(map).shown() || !map.getContainer().clientWidth) return
      busy = true
      const [x, y] = viewOf(map)
      // around the middle of the map first, and the rest for when it is zoomed out
      await put('local', kept('local', localArea(x, y), x, y))
      await put('region', kept('region', regionArea(x, y), x, y))
      await put('world', worldArea())
      busy = false
    }
    const moved = () => { timer ??= setTimeout(() => { timer = undefined; void refresh() }, 900) }
    map.on('moveend', moved)
    const poll = setInterval(() => void refresh(), RADAR_FRESH / 5), off = mapSight(map).onChange(() => void refresh())
    void refresh()
    return () => {
      over = true
      clearTimeout(timer)
      clearInterval(poll)
      off()
      map.off('moveend', moved)
      weatherRain.delete(map)
      setRadar(undefined)
      made.dispose()
    }
  }, [map, on])
  return radar
}

import type { Map as GlMap } from 'maplibre-gl'
import { useEffect } from 'react'
import { create } from 'zustand'
import { metersPerPixel } from '@tgcs/core/util/mercator.ts'
import { readField, useVehicles } from '../stores/vehicles.ts'
import { useSetting, useUnits } from '../stores/index.ts'
import { mapMode, rigged } from './view-mode.ts'
import { scaleBar } from './scale.ts'
import { mapSight } from './sight.ts'
import { OVER } from './clouds.ts'
import { isLimited } from './quality.ts'
import { heightFor, HEIGHTS, type WindMap } from './wind.ts'
import { windLayer, type WindLines } from './wind-layer.ts'
import { windSheet } from './wind-sheet.ts'
import { windAt } from './wind-source.ts'

/** its setting: Auto, or one of HEIGHTS in meters */
export const WIND_HEIGHT = 'Weather_WindHeight'

/** The wind each map shows now, and which of HEIGHTS it is at, for the ones that show any. */
export interface ShownWind { height: number; wind: WindMap }
export const useShownWind = create<{ of: ReadonlyMap<GlMap, ShownWind> }>(() => ({ of: new Map() }))
function shows(map: GlMap, shown?: ShownWind): void {
  const of = new Map(useShownWind.getState().of)
  if (shown) of.set(map, shown)
  else of.delete(map)
  useShownWind.setState({ of })
}

/** The lines as a layer of the map: over the clouds, or they would hide it (clouds.ts OVER), and under the vehicles. */
function windOn(map: GlMap): WindLines {
  const layer = windLayer(map, 'wind')
  map.addLayer(layer, map.getLayersOrder().find((id) => OVER.includes(id)))
  return { show: (wind, height) => { layer.show(wind, height) }, remove: () => { if (map.getLayer(layer.id)) map.removeLayer(layer.id) } }
}

/** The wind on a map while it is asked for; whether there is any. */
export function useWind(map: GlMap, on: boolean): boolean {
  const [setting] = useSetting(WIND_HEIGHT, 'Auto'), shown = useShownWind((s) => s.of.has(map)), feet = useUnits().dist.name === 'ft'
  useEffect(() => {
    if (!on) return
    const lines = isLimited() ? windSheet(map) : windOn(map)
    let over = false, height: number | undefined, has: unknown
    const refresh = () => {
      if (!mapSight(map).shown() || !map.getContainer().clientWidth) return
      const vehicle = Number(readField('alt', useVehicles.getState().selected)) || 0
      // in the views from the vehicle there is no scale bar: it is the wind where the vehicle is
      const wanted = height = heightFor(setting, rigged(mapMode(map)) ? Math.max(1, vehicle) : scaleBar(metersPerPixel(map.getCenter().lat, map.getZoom()), feet).meters, vehicle, height)
      // what is shown stays until the other is there
      void windAt(wanted).then((wind) => {
        if (over || height !== wanted || !wind || has === wind) return
        has = wind
        lines.show(wind, wanted)
        shows(map, { height: wanted, wind })
        // the next one up is there by the time the map is zoomed out
        if (setting === 'Auto' && wanted + 1 < HEIGHTS.length) void windAt(wanted + 1)
      })
    }
    map.on('zoom', refresh)
    const poll = setInterval(refresh, 3000), off = mapSight(map).onChange(refresh)
    refresh()
    return () => {
      over = true
      clearInterval(poll)
      off()
      map.off('zoom', refresh)
      lines.remove()
      shows(map)
    }
  }, [map, on, setting, feet])
  return shown
}

import type { Map as GlMap } from 'maplibre-gl'
import { useEffect } from 'react'
import { create } from 'zustand'
import { readField, useVehicles } from '../stores/vehicles.ts'
import { useSetting, useUnits } from '../stores/index.ts'
import { metersPerPixel } from './MapView.tsx'
import { scaleBar } from './scale.ts'
import { OVER } from './clouds.ts'
import { heightFor, HEIGHTS } from './wind.ts'
import { windLayer } from './wind-layer.ts'
import { windAt } from './wind-source.ts'

/** its setting: Auto, or one of HEIGHTS in meters */
export const WIND_HEIGHT = 'Weather_WindHeight'

/** Which of HEIGHTS each map shows now, for the ones that show any. */
export const useShownWind = create<{ of: ReadonlyMap<GlMap, number> }>(() => ({ of: new Map() }))
function shows(map: GlMap, height?: number): void {
  const of = new Map(useShownWind.getState().of)
  if (height === undefined) of.delete(map)
  else of.set(map, height)
  useShownWind.setState({ of })
}

/** The wind on a map while it is asked for; whether there is any. */
export function useWind(map: GlMap, on: boolean): boolean {
  const [setting] = useSetting(WIND_HEIGHT, 'Auto'), shown = useShownWind((s) => s.of.has(map)), feet = useUnits().dist.name === 'ft'
  useEffect(() => {
    if (!on) return
    const layer = windLayer(map, 'wind')
    let over = false, height: number | undefined, has: unknown
    // over the clouds, or they would hide it (clouds.ts OVER), and under the vehicles
    map.addLayer(layer, map.getLayersOrder().find((id) => OVER.includes(id)))
    const refresh = () => {
      if (document.hidden || !map.getContainer().clientWidth) return
      const vehicle = Number(readField('alt', useVehicles.getState().selected)) || 0
      const wanted = height = heightFor(setting, scaleBar(metersPerPixel(map), feet).meters, vehicle, height)
      // what is shown stays until the other is there
      void windAt(wanted).then((wind) => {
        if (over || height !== wanted || !wind || has === wind) return
        has = wind
        layer.show(wind, wanted)
        shows(map, wanted)
        // the next one up is there by the time the map is zoomed out
        if (setting === 'Auto' && wanted + 1 < HEIGHTS.length) void windAt(wanted + 1)
      })
    }
    map.on('zoom', refresh)
    const poll = setInterval(refresh, 3000)
    refresh()
    return () => {
      over = true
      clearInterval(poll)
      map.off('zoom', refresh)
      if (map.getLayer(layer.id)) map.removeLayer(layer.id)
      shows(map)
    }
  }, [map, on, setting, feet])
  return shown
}

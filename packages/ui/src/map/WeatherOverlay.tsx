import { MercatorCoordinate } from 'maplibre-gl'
import { useEffect, useState } from 'react'
import { useSetting } from '../stores/index.ts'
import { useMap } from './MapView.tsx'
import { parseField, skyReading, weatherGrid, weatherUrl, type Field } from './weather.ts'
import { weatherLayer } from './weather-layer.ts'
import { ramps } from './weather-shaders.ts'
import { weatherSky } from './clouds.ts'

export function Weather() {
  const [enabled] = useSetting('Map_Weather', false)
  return enabled ? <Conditions /> : null
}

function Conditions() {
  const map = useMap()
  const [wind] = useSetting('Weather_Wind', true)
  const [rain] = useSetting('Weather_Rain', true)
  const [clouds] = useSetting('Weather_Clouds', true)
  const [temperature] = useSetting('Weather_Temperature', false)
  const [field, set] = useState<Field | null>()
  const sky = skyReading(clouds, field)
  const active = wind || rain || clouds || temperature
  useEffect(() => {
    if (!active) { set(undefined); return }
    let request: AbortController | undefined
    let last = '', next = 0
    const refresh = async () => {
      const { clientWidth: w, clientHeight: h } = map.getContainer()
      if (!w || !h || document.hidden) return
      const c = MercatorCoordinate.fromLngLat(map.getCenter().wrap())
      const grid = weatherGrid(c.x, c.y, Math.max(w, h) / (512 * 2 ** map.getZoom()))
      const url = weatherUrl(grid.points)
      if (url === last && Date.now() < next) return
      if (url !== last) set(undefined)
      last = url
      next = Date.now() + 300_000
      request?.abort()
      const controller = new AbortController()
      request = controller
      const timeout = setTimeout(() => controller.abort(), 12_000)
      try {
        const response = await fetch(url, { signal: controller.signal, credentials: 'omit' })
        if (!response.ok) throw new Error(String(response.status))
        const result = parseField(grid, await response.json())
        if (!result) throw new RangeError()
        if (request === controller) set(result)
      } catch {
        if (request === controller) {
          set(null)
          next = Date.now() + 60_000
        }
      } finally {
        clearTimeout(timeout)
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    const resume = () => { map.triggerRepaint(); void refresh() }
    const schedule = () => {
      // A following camera may end a move on every telemetry frame.
      if (timer) return
      timer = setTimeout(() => {
        timer = undefined
        void refresh()
      }, 900)
    }
    map.on('moveend', schedule)
    map.on('resize', schedule)
    document.addEventListener('visibilitychange', resume)
    const poll = setInterval(() => void refresh(), 30_000)
    void refresh()
    return () => {
      request?.abort()
      request = undefined
      clearTimeout(timer)
      clearInterval(poll)
      map.off('moveend', schedule)
      map.off('resize', schedule)
      document.removeEventListener('visibilitychange', resume)
    }
  }, [map, active])

  useEffect(() => {
    if (!sky) return
    weatherSky.set(map, sky)
    map.triggerRepaint()
    return () => {
      weatherSky.delete(map)
      map.triggerRepaint()
    }
  }, [map, sky])

  useEffect(() => {
    if (!active || !field) return
    const layer = weatherLayer(map, field, { wind, rain, clouds, temperature })
    map.addLayer(layer, map.getLayer('clouds') ? 'clouds' : undefined)
    map.triggerRepaint()
    return () => {
      if (map.getLayer('weather')) map.removeLayer('weather')
    }
  }, [map, active, field, clouds, wind, rain, temperature])

  if (!active) return null
  return <span className="weather n s12 col" role="status">
    {field ? <>
      {sky && <span><span>Cloud cover</span> {sky.cloud}%</span>}
      {temperature && <Scale kind="temperature" unit="°C" />}
      {wind && <Scale kind="wind" unit="m/s" />}
      {rain && field.rows.some(r => r.rain > 0) && <Scale kind="rain" unit="mm/h" />}
      <span>Open-Meteo · <span>Model</span> {field.rows[0]!.utc} UTC</span>
    </> :
      field === null ? <span>Weather unavailable</span> : <span>Loading weather…</span>}
  </span>
}


function Scale({ kind, unit }: { kind: keyof typeof ramps; unit: string }) {
  const ramp = ramps[kind], min = ramp[0][0], max = ramp[3][0]
  const stops = ramp.map(([at, r, g, b]) => `rgb(${r * 255} ${g * 255} ${b * 255}) ${100 * (at - min) / (max - min)}%`)
  return <span className="fx g4">{min}<i style={{ background: `linear-gradient(to right, ${stops.join(',')})` }} />{max} {unit}</span>
}

const fields = ['wind_speed_10m', 'wind_direction_10m', 'cloud_cover', 'rain', 'temperature_2m'] as const

// https://open-meteo.com/en/docs - current values, UTC Unix seconds, rain over the preceding interval.
export function weatherUrl(points: { lat: number; lng: number }[]): string {
  const query = new URLSearchParams({
    latitude: points.map(p => p.lat.toFixed(2)).join(','),
    longitude: points.map(p => p.lng.toFixed(2)).join(','),
    current: fields.join(','), wind_speed_unit: 'ms', timeformat: 'unixtime',
  })
  return 'https://api.open-meteo.com/v1/forecast?' + query
}

export function reading(data: unknown, now = Date.now()) {
  if (!data || typeof data !== 'object' || !('current' in data)) return
  const c = data.current as Record<string, unknown> | null
  if (!c) return
  const value = (key: string) => {
    const n = c[key]
    return typeof n === 'number' && Number.isFinite(n) ? n : NaN
  }
  const time = value('time') * 1000
  const minutes = value('interval') / 60
  const wind = value('wind_speed_10m'), from = value('wind_direction_10m')
  const cloud = value('cloud_cover'), rain = value('rain'), temp = value('temperature_2m')
  if (!(time <= now + 60_000 && now - time < 30 * 60_000 && minutes > 0 &&
    wind >= 0 && from >= 0 && from <= 360 && cloud >= 0 && cloud <= 100 && rain >= 0 && Number.isFinite(temp))) return
  return { time, wind, from, cloud, rain, temp, minutes, utc: new Date(time).toISOString().slice(11, 16) }
}

export type Reading = NonNullable<ReturnType<typeof reading>>
export type Grid = ReturnType<typeof weatherGrid>
export type Field = { grid: Grid; rows: Reading[] }
export type Layers = { wind: boolean; clouds: boolean; rain: boolean; temperature: boolean }

// MapLibre's normalized Mercator plane. Snap to half cells so following a vehicle
// reuses the same forecast. Below model resolution use a small neighbourhood.
export function weatherGrid(x: number, y: number, span: number) {
  const step = 2 ** Math.min(-2, Math.max(-14, Math.ceil(Math.log2(span / 2))))
  const size = span < step ? 3 : 5
  const radius = (size - 1) / 2
  const left = (Math.round(x * 2 / step) / 2 - radius) * step
  const top = (Math.round(y * 2 / step) / 2 - radius) * step
  const points = Array.from({ length: size * size }, (_, i) => {
    const u = left + (i % size) * step, v = Math.max(0, Math.min(1, top + Math.floor(i / size) * step))
    return { lng: (u - Math.floor(u)) * 360 - 180, lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * v))) * 180 / Math.PI }
  })
  return { left, top, step, size, points }
}

// Meteorological bearings are FROM true north. Mercator y increases south.
// Interpolate vectors, so winds either side of 360 degrees remain northerly.
export function vector(r: Reading) {
  const angle = r.from * Math.PI / 180
  return { x: -Math.sin(angle) * r.wind, y: Math.cos(angle) * r.wind }
}

export function parseField(grid: Grid, raw: unknown, now = Date.now()): Field | undefined {
  if (!Array.isArray(raw) || raw.length !== grid.points.length) return
  const rows: Reading[] = []
  for (const row of raw) {
    const sample = reading(row, now)
    if (!sample || (rows.length && sample.time !== rows[0]!.time)) return
    rows.push(sample)
  }
  return { grid, rows }
}

// Only the cloud control can hand the sky over to a forecast. Missing data
// leaves the manual Cloud Density in charge. A measured zero is clear sky.
export function skyReading(clouds: boolean, field: Field | null | undefined): Reading | undefined {
  return clouds && field ? field.rows[Math.floor(field.rows.length / 2)] : undefined
}

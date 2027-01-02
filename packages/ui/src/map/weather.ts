const fields = ['wind_speed_10m', 'wind_direction_10m', 'cloud_cover', 'rain', 'temperature_2m'] as const
// How high the clouds are, and how far one sees near the ground: these may be missing.
const more = ['dew_point_2m', 'cloud_cover_low', 'cloud_cover_mid', 'cloud_cover_high', 'visibility'] as const

// https://open-meteo.com/en/docs - current values, UTC Unix seconds, rain over the preceding interval.
export function weatherUrl(points: { lat: number; lng: number }[]): string {
  const query = new URLSearchParams({
    latitude: points.map(p => p.lat.toFixed(2)).join(','),
    longitude: points.map(p => p.lng.toFixed(2)).join(','),
    current: [...fields, ...more].join(','), wind_speed_unit: 'ms', timeformat: 'unixtime',
  })
  return 'https://api.open-meteo.com/v1/forecast?' + query
}

export const DEFAULT_BASE = 500
/**
 * How high over the ground the lowest cloud that matters is, in meters. Open-Meteo has no cloud base, but the cover of low
 * cloud (under 3 km), middle (from 3 km) and high (from 8 km). Low cloud forms where rising air has cooled to its dew
 * point, 125 m up for each degree between them. Where a layer isn't known, or there is no cloud, it is DEFAULT_BASE.
 */
export function cloudBaseOf(temp: number, dew: number, low: number, mid: number, high: number): number {
  if (![low, mid, high].every(Number.isFinite)) return DEFAULT_BASE
  const most = Math.max(low, mid, high)
  if (most <= 0) return DEFAULT_BASE
  const matters = (cover: number) => cover >= Math.min(25, most)
  if (matters(low)) return Number.isFinite(dew) ? Math.min(2500, Math.max(100, 125 * (temp - dew))) : DEFAULT_BASE
  return matters(mid) ? 3000 : 8000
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
  const base = cloudBaseOf(temp, value('dew_point_2m'), value('cloud_cover_low'), value('cloud_cover_mid'), value('cloud_cover_high'))
  // the ground there, above sea level
  const ground = 'elevation' in data && typeof data.elevation === 'number' && Number.isFinite(data.elevation) ? data.elevation : 0
  const sees = value('visibility'), visibility = sees >= 0 ? sees : undefined
  return { time, wind, from, cloud, rain, temp, base, ground, visibility, minutes, utc: new Date(time).toISOString().slice(11, 16) }
}

export type Reading = NonNullable<ReturnType<typeof reading>>
export type Grid = ReturnType<typeof weatherGrid>
export type Field = { grid: Grid; rows: Reading[] }

// MapLibre's normalized Mercator plane. Snap to half cells so following a vehicle
// reuses the same forecast. Below model resolution use a small neighbourhood.
// `finest` is the least cell that says more, as a power of two of the world: 40 km for
// the forecast, and for a satellite's picture where its deepest tiles begin.
export const FORECAST = -10, PICTURE = -6
export function weatherGrid(x: number, y: number, span: number, finest = FORECAST) {
  const step = 2 ** Math.min(-2, Math.max(finest, Math.ceil(Math.log2(Math.max(span, 1e-9) / 2))))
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

// For the satellites' clouds alone, when there is no forecast.
export const nothing: Field = (() => {
  const grid = weatherGrid(.5, .5, 1)
  return { grid, rows: grid.points.map(() => ({ time: 0, wind: 0, from: 0, cloud: 0, rain: 0, temp: 0, base: DEFAULT_BASE, ground: 0, visibility: undefined, minutes: 15, utc: '' })) }
})()

// The forecast of the grid's point nearest to a place, if the place is in the grid.
export function nearest({ grid, rows }: Field, x: number, y: number): Reading | undefined {
  const { left, top, step, size } = grid, middle = left + (size - 1) / 2 * step
  const i = Math.round((x - Math.round(x - middle) - left) / step), j = Math.round((y - top) / step)
  return i >= 0 && j >= 0 && i < size && j < size ? rows[j * size + i] : undefined
}

// The areas whose clouds are fetched: 1900 km around a place at the satellites' finest, 7500 km around it, and the world.
export const localArea = (x: number, y: number) => weatherGrid(x, y, 0, PICTURE)
export const regionArea = (x: number, y: number) => weatherGrid(x, y, 2 ** -3, PICTURE)
export const worldArea = () => weatherGrid(.5, .5, 1, PICTURE)

// The clouds of the forecast are for Realtime clouds alone. Missing data and
// a measured zero are clear sky.
export function skyReading(clouds: boolean, field: Field | null | undefined, cover?: number): Reading | undefined {
  const row = clouds && field ? field.rows[Math.floor(field.rows.length / 2)] : undefined
  return row && { ...row, cloud: cover ?? row.cloud }
}

// Whether what is shown does for a view too: it is all of it and no more than a
// zoom level coarser than it would be fetched, or as fine as it gets.
export function serves({ left, top, step, size }: Grid, x: number, y: number, span: number, finest = FORECAST): boolean {
  const middle = (size - 1) / 2 * step, reach = (step < 1 / 4 ? 1.5 : size / 2) * step
  const across = x - left - middle, dx = Math.abs(across - Math.round(across)), dy = Math.abs(y - top - middle)
  return Math.max(dx, dy) + Math.min(span, 1) / 2 <= reach && (step <= 2 * span || step <= 2 ** finest)
}

import { localEpochDay } from '../core/dates'
import type { Forecast } from '../core/weather'
import { coarse, safeFetch } from '../security/net'

export interface GeoResult { name: string; region?: string; country?: string; lat: number; lon: number }
export const geoLabel = (g: GeoResult) => [g.name, g.region, g.country].filter((x, i, a) => x && a.indexOf(x) === i).join(', ')

const num = (v: unknown, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

/** Maps and validates the Open-Meteo response. Anything malformed becomes a safe default. */
export function mapForecast(json: unknown, locationName: string | undefined, fetchedAt: number): Forecast {
  const j = (json ?? {}) as Record<string, Record<string, unknown> | unknown>
  const offset = num(j.utc_offset_seconds)
  const c = (j.current ?? {}) as Record<string, unknown>
  const h = (j.hourly ?? {}) as Record<string, unknown>
  const d = (j.daily ?? {}) as Record<string, unknown>
  const times = arr(h.time).slice(0, 24 * 8)
  const hourly = times.flatMap((t, i) => {
    const temp = arr(h.temperature_2m)[i]
    if (typeof t !== 'number' || typeof temp !== 'number') return []
    return [{
      time: t, tempC: temp, apparentC: num(arr(h.apparent_temperature)[i], temp),
      precipProb: Math.round(num(arr(h.precipitation_probability)[i])), precipMm: num(arr(h.precipitation)[i]),
      windKph: num(arr(h.wind_speed_10m)[i]), windDir: Math.round(num(arr(h.wind_direction_10m)[i])),
      humidity: Math.round(num(arr(h.relative_humidity_2m)[i])), uv: num(arr(h.uv_index)[i]), code: Math.round(num(arr(h.weather_code)[i])),
    }]
  })
  const daily = arr(d.time).slice(0, 16).flatMap((t, i) => {
    const mn = arr(d.temperature_2m_min)[i], mx = arr(d.temperature_2m_max)[i]
    if (typeof t !== 'number' || typeof mn !== 'number' || typeof mx !== 'number') return []
    return [{
      day: localEpochDay(t, offset), minC: mn, maxC: mx, precipProbMax: Math.round(num(arr(d.precipitation_probability_max)[i])),
      precipSumMm: num(arr(d.precipitation_sum)[i]), windMaxKph: num(arr(d.wind_speed_10m_max)[i]), uvMax: num(arr(d.uv_index_max)[i]),
      code: Math.round(num(arr(d.weather_code)[i])),
    }]
  })
  return {
    locationName, lat: num(j.latitude), lon: num(j.longitude), offsetSec: offset, fetchedAt, hourly, daily,
    current: {
      time: num(c.time, fetchedAt), tempC: num(c.temperature_2m), apparentC: num(c.apparent_temperature, num(c.temperature_2m)),
      humidity: Math.round(num(c.relative_humidity_2m)), precipMm: num(c.precipitation), windKph: num(c.wind_speed_10m),
      windDir: Math.round(num(c.wind_direction_10m)), code: Math.round(num(c.weather_code)),
      uv: typeof c.uv_index === 'number' ? c.uv_index : undefined, isDay: c.is_day !== 0,
    },
  }
}

export async function fetchForecast(lat: number, lon: number, name?: string): Promise<Forecast> {
  const q = new URLSearchParams({
    latitude: String(coarse(lat)), longitude: String(coarse(lon)),
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,wind_speed_10m,wind_direction_10m,weather_code,uv_index,is_day',
    hourly: 'temperature_2m,apparent_temperature,precipitation_probability,precipitation,wind_speed_10m,wind_direction_10m,relative_humidity_2m,uv_index,weather_code',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,uv_index_max',
    forecast_days: '7', timezone: 'auto', timeformat: 'unixtime', wind_speed_unit: 'kmh',
  })
  const text = await safeFetch(`https://api.open-meteo.com/v1/forecast?${q}`, 'Weather forecast')
  return mapForecast(JSON.parse(text), name, Math.floor(Date.now() / 1000))
}

export async function searchCity(query: string): Promise<GeoResult[]> {
  const q = new URLSearchParams({ name: query.trim().slice(0, 80), count: '8', language: 'en', format: 'json' })
  const j = JSON.parse(await safeFetch(`https://geocoding-api.open-meteo.com/v1/search?${q}`, 'City search')) as { results?: unknown[] }
  return arr(j.results).flatMap((r) => {
    const o = r as Record<string, unknown>
    if (typeof o.name !== 'string' || typeof o.latitude !== 'number' || typeof o.longitude !== 'number') return []
    return [{ name: o.name.slice(0, 80), region: typeof o.admin1 === 'string' ? o.admin1.slice(0, 80) : undefined, country: typeof o.country === 'string' ? o.country.slice(0, 80) : undefined, lat: o.latitude, lon: o.longitude }]
  })
}

/** Development-only sample forecast so the UI can be previewed without network. Stripped from production builds. */
export function sampleForecast(now: number, offsetSec: number): Forecast {
  const start = (localEpochDay(now, offsetSec) * 86400) - offsetSec
  const probAt = (h: number) => (h >= 15 && h <= 18 ? 70 + (h - 15) * 5 : h >= 12 && h < 15 ? 35 : 8)
  const tempAt = (h: number) => 16 + 8 * Math.sin(((h - 9) / 24) * Math.PI * 2)
  return {
    locationName: 'Jaipur, Rajasthan', lat: 26.91, lon: 75.79, offsetSec, fetchedAt: now - 600,
    current: { time: now, tempC: 21, apparentC: 20, humidity: 58, precipMm: 0, windKph: 14, windDir: 300, code: 2, uv: 4.6, isDay: true },
    hourly: Array.from({ length: 72 }, (_, i) => ({ time: start + i * 3600, tempC: tempAt(i % 24), apparentC: tempAt(i % 24) - 1, precipProb: probAt(i % 24), precipMm: probAt(i % 24) > 60 ? 2.2 : 0, windKph: 12 + (i % 5), windDir: 290, humidity: 55 + (i % 10), uv: Math.max(0, 6 * Math.sin(((i % 24) - 6) / 12 * Math.PI)), code: probAt(i % 24) > 60 ? 63 : 2 })),
    daily: Array.from({ length: 7 }, (_, d) => ({ day: localEpochDay(now, offsetSec) + d, minC: 9 + d % 3, maxC: 24 - (d % 4), precipProbMax: [80, 20, 10, 45, 65, 5, 15][d]!, precipSumMm: [4.4, 0, 0, 1.2, 3.1, 0, 0][d]!, windMaxKph: 18, uvMax: 6, code: [63, 2, 1, 61, 80, 0, 3][d]! })),
  }
}

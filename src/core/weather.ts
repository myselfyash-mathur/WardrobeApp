import { hourLabel, localEpochDay, localHour } from './dates'
import type { WeatherTag } from './types'

export interface CurrentWeather {
  time: number; tempC: number; apparentC: number; humidity: number; precipMm: number
  windKph: number; windDir: number; code: number; uv?: number; isDay: boolean
}
export interface HourlyPoint {
  time: number; tempC: number; apparentC: number; precipProb: number; precipMm: number
  windKph: number; windDir: number; humidity: number; uv: number; code: number
}
export interface DailyPoint {
  day: number; minC: number; maxC: number; precipProbMax: number; precipSumMm: number
  windMaxKph: number; uvMax: number; code: number
}
export interface WeatherAlert {
  event: string; start: number; end: number; description: string; severity: 'advisory' | 'warning'
}
export interface Forecast {
  locationName?: string; lat: number; lon: number; offsetSec: number
  current: CurrentWeather; hourly: HourlyPoint[]; daily: DailyPoint[]; fetchedAt: number
}

export interface RainWindow { start: number; endExclusive: number; maxProb: number }
export const rainWindowLabel = (w: RainWindow) =>
  w.endExclusive - w.start <= 1 ? `around ${hourLabel(w.start)}` : `${hourLabel(w.start)}–${hourLabel(w.endExclusive % 24)}`

export interface DayWeather {
  day: number; minApparentC: number; maxApparentC: number; meanApparentC: number
  minTempC: number; maxTempC: number; maxRainProb: number; totalPrecipMm: number
  maxWindKph: number; maxUv: number; meanHumidity: number; rainWindows: RainWindow[]
  snow: boolean; thunder: boolean
}

export const RAIN_WINDOW_PROB = 40
export const RAIN_LIKELY_PROB = 50
export const rainLikely = (d: DayWeather) => d.maxRainProb >= RAIN_LIKELY_PROB

export const isSnow = (c: number) => (c >= 71 && c <= 77) || c === 85 || c === 86
export const isThunder = (c: number) => c >= 95 && c <= 99
export const isRain = (c: number) => (c >= 51 && c <= 67) || (c >= 80 && c <= 82)

export function rainWindows(hourProbs: [number, number][], threshold = RAIN_WINDOW_PROB): RainWindow[] {
  const out: RainWindow[] = []
  let start = -1, last = -1, peak = 0
  for (const [h, p] of [...hourProbs].sort((a, b) => a[0] - b[0])) {
    if (p >= threshold) {
      if (start >= 0 && h === last + 1) peak = Math.max(peak, p)
      else { if (start >= 0) out.push({ start, endExclusive: last + 1, maxProb: peak }); start = h; peak = p }
      last = h
    } else if (start >= 0) { out.push({ start, endExclusive: last + 1, maxProb: peak }); start = -1 }
  }
  if (start >= 0) out.push({ start, endExclusive: last + 1, maxProb: peak })
  return out
}

const avg = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

export function summarizeDay(f: Forecast, day: number, activeStart = 8, activeEnd = 20): DayWeather | undefined {
  const hours = f.hourly.filter((h) => localEpochDay(h.time, f.offsetSec) === day && localHour(h.time, f.offsetSec) >= activeStart && localHour(h.time, f.offsetSec) < activeEnd)
  if (hours.length === 0) {
    const d = f.daily.find((x) => x.day === day)
    if (!d) return undefined
    return {
      day, minApparentC: d.minC, maxApparentC: d.maxC, meanApparentC: (d.minC + d.maxC) / 2, minTempC: d.minC, maxTempC: d.maxC,
      maxRainProb: d.precipProbMax, totalPrecipMm: d.precipSumMm, maxWindKph: d.windMaxKph, maxUv: d.uvMax, meanHumidity: 0,
      rainWindows: [], snow: isSnow(d.code), thunder: isThunder(d.code),
    }
  }
  return {
    day,
    minApparentC: Math.min(...hours.map((h) => h.apparentC)),
    maxApparentC: Math.max(...hours.map((h) => h.apparentC)),
    meanApparentC: avg(hours.map((h) => h.apparentC)),
    minTempC: Math.min(...hours.map((h) => h.tempC)),
    maxTempC: Math.max(...hours.map((h) => h.tempC)),
    maxRainProb: Math.max(...hours.map((h) => h.precipProb)),
    totalPrecipMm: hours.reduce((a, h) => a + h.precipMm, 0),
    maxWindKph: Math.max(...hours.map((h) => h.windKph)),
    maxUv: Math.max(...hours.map((h) => h.uv)),
    meanHumidity: Math.round(avg(hours.map((h) => h.humidity))),
    rainWindows: rainWindows(hours.map((h) => [localHour(h.time, f.offsetSec), h.precipProb])),
    snow: hours.some((h) => isSnow(h.code)),
    thunder: hours.some((h) => isThunder(h.code)),
  }
}

export function weatherTags(d: DayWeather): WeatherTag[] {
  const t = d.meanApparentC
  const tags: WeatherTag[] = [t >= 30 ? 'HOT' : t >= 22 ? 'WARM' : t >= 12 ? 'MILD' : 'COLD']
  if (rainLikely(d)) tags.push('RAINY')
  if (d.maxWindKph >= 30) tags.push('WINDY')
  if (d.snow) tags.push('SNOWY')
  return tags
}

/** Computed on-device from the forecast: no extra provider needed. */
export function localAlerts(f: Forecast, day: number, activeStart = 6, activeEnd = 23): WeatherAlert[] {
  const hours = f.hourly.filter((h) => localEpochDay(h.time, f.offsetSec) === day && localHour(h.time, f.offsetSec) >= activeStart && localHour(h.time, f.offsetSec) < activeEnd)
  const out: WeatherAlert[] = []
  const span = (pred: (h: HourlyPoint) => boolean) => {
    const hit = hours.filter(pred)
    return hit.length ? [hit[0]!.time, hit[hit.length - 1]!.time + 3600] as const : undefined
  }
  const add = (s: readonly [number, number] | undefined, event: string, description: string, severity: WeatherAlert['severity']) => {
    if (s) out.push({ event, start: s[0], end: s[1], description, severity })
  }
  add(span((h) => h.precipMm >= 7.5 || (h.precipProb >= 80 && h.precipMm >= 2.5)), 'Heavy rain likely', 'Waterproof outerwear and shoes recommended.', 'warning')
  add(span((h) => isThunder(h.code)), 'Thunderstorms possible', 'Thunderstorms are in the forecast.', 'warning')
  add(span((h) => h.windKph >= 50), 'Strong wind', 'Gusty conditions; avoid loose layers.', 'advisory')
  add(span((h) => h.apparentC >= 40), 'Extreme heat', 'Feels like 40 °C or more. Light, breathable clothing.', 'warning')
  add(span((h) => h.uv >= 8), 'Very high UV', 'UV index 8+. Cover up, hat and sunglasses.', 'advisory')
  return out
}

export function describeCode(code: number): string {
  if (code === 0) return 'Clear'
  if (code === 1) return 'Mostly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code === 45 || code === 48) return 'Fog'
  if (code >= 51 && code <= 55) return 'Drizzle'
  if (code === 56 || code === 57) return 'Freezing drizzle'
  if (code === 61) return 'Light rain'
  if (code === 63) return 'Rain'
  if (code === 65) return 'Heavy rain'
  if (code === 66 || code === 67) return 'Freezing rain'
  if (code >= 71 && code <= 77) return 'Snow'
  if (code === 80 || code === 81) return 'Rain showers'
  if (code === 82) return 'Violent showers'
  if (code === 85 || code === 86) return 'Snow showers'
  if (code === 95) return 'Thunderstorm'
  if (code === 96 || code === 99) return 'Thunderstorm with hail'
  return '—'
}

export const compass = (deg: number) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.floor((((deg % 360) + 360) % 360 + 22) / 45) % 8]!
export const uvLabel = (uv: number) => (uv < 3 ? 'Low' : uv < 6 ? 'Moderate' : uv < 8 ? 'High' : uv < 11 ? 'Very high' : 'Extreme')
export const toF = (c: number) => (c * 9) / 5 + 32
export const fmtTemp = (c: number, unit: 'C' | 'F') => `${Math.round(unit === 'C' ? c : toF(c))}°`

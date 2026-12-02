import { epochDayFromYmd } from './dates'
import { COLOR_FAMILIES, type Category, type ClothingItem, type ColorFamily, type Pattern } from './types'

export const swatchRgb = (f: ColorFamily) => parseInt(COLOR_FAMILIES[f].swatch.slice(1), 16)
import type { DayWeather, Forecast } from './weather'

export const DAY = epochDayFromYmd(2026, 12, 1)
export const IST = 19800

export function item(id: string, category: Category, o: Partial<{ color: ColorFamily; warmth: number; formality: number; waterproof: boolean; favorite: boolean; pattern: Pattern; archived: boolean; subtype: string }> = {}): ClothingItem {
  return {
    id, category, subtype: o.subtype, colors: [{ rgb: swatchRgb(o.color ?? 'BLACK'), family: o.color ?? 'BLACK', share: 1 }], pattern: o.pattern ?? 'SOLID',
    formality: o.formality ?? 2, warmth: o.warmth ?? 2, waterproof: o.waterproof ?? false, occasions: [], seasons: [], weather: [],
    favorite: o.favorite ?? false, archived: o.archived ?? false, imageId: '', thumbId: '', sha256: 'sha-' + id,
    dhash: (id.charCodeAt(0) * 2654435761 >>> 0).toString(16).padStart(8, '0') + '00000000', createdAt: 0, updatedAt: 0,
  }
}

export const wardrobe = () => [
  item('t1', 'TOP', { color: 'WHITE', warmth: 1, formality: 3 }),
  item('t2', 'TOP', { color: 'BLUE', warmth: 1, formality: 1 }),
  item('t3', 'TOP', { color: 'GREY', warmth: 3, formality: 2 }),
  item('b1', 'BOTTOM', { color: 'NAVY', warmth: 2, formality: 3 }),
  item('b2', 'BOTTOM', { color: 'BLUE', warmth: 2, formality: 1 }),
  item('s1', 'SHOES', { color: 'BLACK', warmth: 1, formality: 3 }),
  item('s2', 'SHOES', { color: 'WHITE', warmth: 1, formality: 1 }),
  item('s3', 'SHOES', { color: 'BLACK', warmth: 1, formality: 2, waterproof: true }),
  item('o1', 'OUTERWEAR', { color: 'BEIGE', warmth: 3, formality: 3, waterproof: true }),
  item('o2', 'OUTERWEAR', { color: 'BLACK', warmth: 4, formality: 2 }),
]

export const day = (mean: number, rain = 0, wind = 10): DayWeather => ({
  day: DAY, minApparentC: mean - 3, maxApparentC: mean + 3, meanApparentC: mean, minTempC: mean - 3, maxTempC: mean + 3,
  maxRainProb: rain, totalPrecipMm: rain > 50 ? 5 : 0, maxWindKph: wind, maxUv: 5, meanHumidity: 60, rainWindows: [], snow: false, thunder: false,
})

export function forecast(prob: (h: number) => number = () => 0, temp: (h: number) => number = () => 24, mm: (h: number) => number = () => 0): Forecast {
  const start = DAY * 86400 - IST
  return {
    locationName: 'Jaipur', lat: 26.9, lon: 75.8, offsetSec: IST, fetchedAt: start,
    current: { time: start + 9 * 3600, tempC: 24, apparentC: 24, humidity: 60, precipMm: 0, windKph: 10, windDir: 180, code: 1, uv: 4, isDay: true },
    hourly: Array.from({ length: 48 }, (_, h) => ({ time: start + h * 3600, tempC: temp(h % 24), apparentC: temp(h % 24), precipProb: prob(h % 24), precipMm: mm(h % 24), windKph: 10, windDir: 180, humidity: 60, uv: 4, code: prob(h % 24) > 50 ? 63 : 1 })),
    daily: Array.from({ length: 7 }, (_, d) => ({ day: DAY + d, minC: 18, maxC: 28, precipProbMax: 20, precipSumMm: 0, windMaxKph: 15, uvMax: 6, code: 2 })),
  }
}

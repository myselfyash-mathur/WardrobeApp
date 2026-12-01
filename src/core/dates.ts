import type { Season } from './types'

const mod = (a: number, n: number) => ((a % n) + n) % n
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DAYS_LONG = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export interface Ymd { year: number; month: number; day: number }

/** Civil-from-days (H. Hinnant), proleptic Gregorian. */
export function ymdFromEpochDay(epochDay: number): Ymd {
  const z = epochDay + 719468
  const era = Math.floor(z / 146097)
  const doe = z - era * 146097
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365)
  const y = yoe + era * 400
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100))
  const mp = Math.floor((5 * doy + 2) / 153)
  const d = doy - Math.floor((153 * mp + 2) / 5) + 1
  const m = mp < 10 ? mp + 3 : mp - 9
  return { year: m <= 2 ? y + 1 : y, month: m, day: d }
}

export function epochDayFromYmd(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year
  const era = Math.floor(y / 400)
  const yoe = y - era * 400
  const mp = (month + 9) % 12
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy
  return era * 146097 + doe - 719468
}

/** 1 = Monday … 7 = Sunday */
export const isoDayOfWeek = (epochDay: number) => mod(epochDay + 3, 7) + 1
export const localEpochDay = (epochSec: number, offsetSec: number) => Math.floor((epochSec + offsetSec) / 86400)
export const localHour = (epochSec: number, offsetSec: number) => Math.floor(mod(epochSec + offsetSec, 86400) / 3600)
export const localMinuteOfDay = (epochSec: number, offsetSec: number) => Math.floor(mod(epochSec + offsetSec, 86400) / 60)

const pad = (n: number) => String(n).padStart(2, '0')
export const isoDate = (d: number) => { const { year, month, day } = ymdFromEpochDay(d); return `${year}-${pad(month)}-${pad(day)}` }
export const hourLabel = (h: number) => `${pad(h)}:00`
export const shortDate = (d: number) => { const { month, day } = ymdFromEpochDay(d); return `${DAYS[isoDayOfWeek(d) - 1]}, ${day} ${MONTHS[month - 1]}` }
export const longDate = (d: number) => { const { month, day } = ymdFromEpochDay(d); return `${DAYS_LONG[isoDayOfWeek(d) - 1]}, ${day} ${MONTHS_LONG[month - 1]}` }
export const weekdayShort = (d: number) => DAYS[isoDayOfWeek(d) - 1]!
export const monthName = (m: number) => MONTHS_LONG[m - 1]!
export const daysInMonth = (y: number, m: number) => epochDayFromYmd(m === 12 ? y + 1 : y, m === 12 ? 1 : m + 1, 1) - epochDayFromYmd(y, m, 1)

export function season(epochDay: number, latitude = 20): Season {
  const m = ymdFromEpochDay(epochDay).month
  const north: Season = m === 12 || m <= 2 ? 'WINTER' : m <= 5 ? 'SPRING' : m <= 8 ? 'SUMMER' : 'AUTUMN'
  if (latitude >= 0) return north
  return ({ WINTER: 'SUMMER', SUMMER: 'WINTER', SPRING: 'AUTUMN', AUTUMN: 'SPRING' } as const)[north]
}

export interface Clock { now(): number; offsetSec(): number }
export const systemClock: Clock = {
  now: () => Math.floor(Date.now() / 1000),
  offsetSec: () => -new Date().getTimezoneOffset() * 60,
}
export const localToday = (c: Clock) => localEpochDay(c.now(), c.offsetSec())

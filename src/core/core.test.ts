import { describe, expect, it } from 'vitest'
import { epochDayFromYmd, isoDate, isoDayOfWeek, localEpochDay, localHour, season, ymdFromEpochDay, daysInMonth } from './dates'
import { DAY, IST, day, forecast, item, wardrobe } from './fixtures.test-helpers'
import { affinity, learnWeights, profile, warmthOffset } from './learner'
import { DEFAULT_WEIGHTS, maxPositive, recommend, Warmth, type RecommendationRequest } from './recommender'
import type { FeedbackEntry, FeedbackKind } from './types'
import { compass, describeCode, localAlerts, rainWindowLabel, rainWindows, summarizeDay, weatherTags } from './weather'

const req = (o: Partial<RecommendationRequest> & { mean?: number | null; rain?: number } = {}): RecommendationRequest => ({
  items: o.items ?? wardrobe(),
  day: o.mean === null ? undefined : day(o.mean ?? 24, o.rain ?? 0),
  occasion: o.occasion ?? 'CASUAL',
  prefs: o.prefs ?? { favoriteColors: [], avoidColors: [], styles: [], unit: 'C' },
  ...o,
})

describe('recommender', () => {
  it('only recommends owned, non-archived items', () => {
    const items = [...wardrobe(), item('x', 'TOP', { archived: true })]
    const res = recommend(req({ items }))
    expect(res.outfits.length).toBeGreaterThan(0)
    for (const o of res.outfits) for (const i of o.items) expect(i.id).not.toBe('x')
  })
  it('every outfit is complete', () => {
    for (const o of recommend(req()).outfits) {
      const cats = o.items.map((i) => i.category)
      expect(cats.includes('DRESS') || (cats.includes('TOP') && cats.includes('BOTTOM'))).toBe(true)
      expect(cats).toContain('SHOES')
    }
  })
  it('reports missing slots and accepts a dress alone', () => {
    expect(recommend(req({ items: [item('t', 'TOP'), item('s', 'SHOES')] })).missing).toEqual(['BOTTOM'])
    expect(recommend(req({ items: [item('d', 'DRESS'), item('s', 'SHOES')] })).outfits).toHaveLength(1)
  })
  it('rain prefers waterproof outer and shoes, and says why', () => {
    const res = recommend(req({ mean: 20, rain: 85 }))
    expect(res.rainMode).toBe(true)
    const ids = res.outfits[0]!.items.map((i) => i.id)
    expect(ids).toContain('o1'); expect(ids).toContain('s3')
    expect(res.outfits[0]!.reasons[0]!.toLowerCase()).toContain('rain')
  })
  it('rain-ready toggle forces rain mode on a dry day', () => {
    const res = recommend(req({ mean: 26, rainReady: true }))
    expect(res.rainMode).toBe(true)
    expect(res.outfits[0]!.items.some((i) => i.waterproof)).toBe(true)
  })
  it('cold day requires an outer layer; hot day skips it', () => {
    const cold = recommend(req({ mean: 8 }))
    expect(cold.needsOuter).toBe(true)
    for (const o of cold.outfits) expect(o.items.some((i) => i.category === 'OUTERWEAR')).toBe(true)
    expect(recommend(req({ mean: 33 })).outfits[0]!.items.some((i) => i.category === 'OUTERWEAR')).toBe(false)
  })
  it('outfits are diverse and deterministic per seed', () => {
    const o = recommend(req()).outfits
    for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) {
      const a = new Set(o[i]!.items.map((x) => x.id))
      expect(o[j]!.items.filter((x) => a.has(x.id)).length).toBeLessThanOrEqual(2)
    }
    expect(recommend(req({ seed: 7 })).outfits.map((x) => x.key)).toEqual(recommend(req({ seed: 7 })).outfits.map((x) => x.key))
  })
  it('penalises recently worn items', () => {
    const top = recommend(req()).outfits[0]!.items.find((i) => i.category === 'TOP')!.id
    const res = recommend(req({ daysSinceWorn: { [top]: 1 } }))
    expect(res.outfits[0]!.items.find((i) => i.category === 'TOP')!.id).not.toBe(top)
  })
  it('respects exclude, mustInclude and disliked combos', () => {
    const first = recommend(req()).outfits[0]!
    expect(recommend(req({ exclude: [first.key] })).outfits.some((o) => o.key === first.key)).toBe(false)
    for (const o of recommend(req({ mustInclude: ['t3'] })).outfits) expect(o.items.map((i) => i.id)).toContain('t3')
    const combo = first.items.map((i) => i.id)
    for (const o of recommend(req({ dislikedCombos: [combo] })).outfits) expect(combo.every((id) => o.items.some((i) => i.id === id))).toBe(false)
  })
  it('demotes avoided colours and prefers formal pieces for formal occasions', () => {
    const best = recommend(req({ prefs: { favoriteColors: [], avoidColors: ['BLUE'], styles: [], unit: 'C' } })).outfits[0]!
    expect(best.items.some((i) => i.colors[0]!.family === 'BLUE')).toBe(false)
    const formal = recommend(req({ occasion: 'FORMAL' })).outfits[0]!
    expect(formal.items.filter((i) => i.category !== 'SHOES').every((i) => i.formality >= 2)).toBe(true)
  })
  it('works without a forecast and exposes confidence + features', () => {
    const res = recommend(req({ mean: null }))
    expect(res.outfits[0]!.reasons.some((r) => r.includes('No forecast'))).toBe(true)
    for (const o of recommend(req()).outfits) { expect(o.confidence).toBeGreaterThanOrEqual(5); expect(o.features).toHaveLength(7) }
  })
  it('a style board steers the ranking', () => {
    const likesBeige = { name: 'Earthy', weight: 0.5, match: (items: { colors: { family: string }[] }[]) => ({ score: items.some((i) => i.colors[0]!.family === 'BEIGE') ? 1 : 0, reason: 'earthy' }) }
    const res = recommend(req({ mean: 15, styleBoard: likesBeige }))
    expect(res.outfits[0]!.items.map((i) => i.id)).toContain('o1')
    expect(res.outfits[0]!.reasons[0]).toBe('earthy')
  })
  it('warmth bands', () => {
    expect(Warmth.target(31)).toEqual([2, 3]); expect(Warmth.target(2)).toEqual([11, 16])
    expect(Warmth.fit(6, [5, 8])).toBe(1); expect(Warmth.fit(2, [5, 8])).toBeLessThan(0.5)
  })
})

describe('dates and weather', () => {
  it('calendar maths round-trips', () => {
    for (const d of [-1000, 0, 10957, 20788, 30000]) { const { year, month, day } = ymdFromEpochDay(d); expect(epochDayFromYmd(year, month, day)).toBe(d) }
    expect(isoDate(DAY)).toBe('2026-12-01')
    expect(isoDayOfWeek(DAY)).toBe(2)
    expect(localHour(DAY * 86400, IST)).toBe(5)
    expect(localEpochDay(DAY * 86400 - 1, 0)).toBe(DAY - 1)
    expect(daysInMonth(2026, 2)).toBe(28)
    expect(season(DAY, 26.9)).toBe('WINTER'); expect(season(DAY, -33)).toBe('SUMMER')
  })
  it('groups rain windows', () => {
    const w = rainWindows([[8, 10], [9, 45], [10, 70], [11, 60], [12, 20], [15, 55], [16, 30]])
    expect(w).toEqual([{ start: 9, endExclusive: 12, maxProb: 70 }, { start: 15, endExclusive: 16, maxProb: 55 }])
    expect(rainWindowLabel(w[0]!)).toBe('09:00–12:00'); expect(rainWindowLabel(w[1]!)).toBe('around 15:00')
  })
  it('summarises active hours only, falls back to daily', () => {
    const f = forecast((h) => (h >= 15 && h <= 17 ? 80 : h === 22 ? 95 : 5), (h) => (h < 8 ? 10 : 25))
    const d = summarizeDay(f, DAY, 8, 20)!
    expect(d.maxRainProb).toBe(80); expect(d.minApparentC).toBe(25)
    expect(weatherTags(d)).toContain('RAINY')
    expect(summarizeDay(forecast(), DAY + 4)!.maxTempC).toBe(28)
  })
  it('derives on-device alerts', () => {
    const f = forecast((h) => (h === 14 ? 90 : 0), (h) => (h === 13 ? 41 : 30), (h) => (h === 14 ? 9 : 0))
    const a = localAlerts(f, DAY).map((x) => x.event)
    expect(a).toContain('Heavy rain likely'); expect(a).toContain('Extreme heat')
    expect(compass(0)).toBe('N'); expect(compass(-30)).toBe('NW'); expect(describeCode(65)).toBe('Heavy rain')
  })
})

describe('learner', () => {
  const now = 2_000_000_000
  let n = 0
  const fb = (kind: FeedbackKind, itemIds: string[], features?: number[], ageDays = 0): FeedbackEntry => ({ id: `f${n++}`, itemIds, kind, features, createdAt: now - ageDays * 86400 })
  it('affinity rises with likes, falls with dislikes, decays with age', () => {
    const a = affinity([fb('LIKE', ['a']), fb('NOT_MY_STYLE', ['b'])], now)
    expect(a.a!).toBeGreaterThan(0); expect(a.b!).toBeLessThan(0)
    expect(affinity([fb('LIKE', ['a'], undefined, 180)], now).a!).toBeLessThan(a.a! / 4)
  })
  it('warmth offset follows comfort feedback', () => {
    expect(warmthOffset([], 2, now)).toBe(4)
    expect(warmthOffset([fb('TOO_COLD', ['a']), fb('TOO_COLD', ['a']), fb('TOO_COLD', ['a'])], 0, now)).toBeCloseTo(4.5)
    expect(warmthOffset(Array.from({ length: 10 }, () => fb('TOO_HOT', ['a'])), 0, now)).toBe(-6)
  })
  it('learns weights only with enough samples', () => {
    expect(learnWeights(Array.from({ length: 5 }, () => fb('LIKE', ['a'], new Array(7).fill(0.5))))).toEqual(DEFAULT_WEIGHTS)
    const data = Array.from({ length: 40 }, (_, i) => fb(i % 2 ? 'DISLIKE' : 'LIKE', [`x${i}`], [0.5, 0.5, i % 2 ? 0.1 : 0.95, 0.5, 0.5, 0, 0]))
    const w = learnWeights(data)
    expect(w.color).toBeGreaterThan(DEFAULT_WEIGHTS.color)
    expect(w.recency).toBeGreaterThan(0)
    expect(maxPositive(w)).toBeCloseTo(maxPositive(DEFAULT_WEIGHTS), 6)
    expect(profile([fb('DISLIKE', ['a', 'b', 'c'])], 0, now).dislikedCombos).toEqual([['a', 'b', 'c']])
  })
})

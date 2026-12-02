import { season as seasonOf } from './dates'
import {
  type ClothingItem, type ColorFamily, COLOR_FAMILIES, OCCASIONS, type Occasion, type Preferences, type Slot,
  CATEGORIES, displayName, primaryColor, slotOf, type WeatherTag,
} from './types'
import { type DayWeather, fmtTemp, rainLikely, rainWindowLabel, weatherTags } from './weather'

// ---------------------------------------------------------------- scoring pieces

/** Feature order is part of the learning contract: append only. */
export const FEATURES = ['weather', 'occasion', 'color', 'style', 'affinity', 'favorite', 'recency'] as const

export interface ScoreWeights { weather: number; occasion: number; color: number; style: number; affinity: number; favorite: number; recency: number }
export const DEFAULT_WEIGHTS: ScoreWeights = { weather: 0.3, occasion: 0.2, color: 0.15, style: 0.15, affinity: 0.1, favorite: 0.1, recency: 0.25 }
export const signedWeights = (w: ScoreWeights) => [w.weather, w.occasion, w.color, w.style, w.affinity, w.favorite, -w.recency]
export const maxPositive = (w: ScoreWeights) => w.weather + w.occasion + w.color + w.style + w.affinity + w.favorite
export const fromSigned = (s: number[]): ScoreWeights => ({
  weather: s[0]!, occasion: s[1]!, color: s[2]!, style: s[3]!, affinity: s[4]!, favorite: s[5]!, recency: -s[6]!,
})

export const Warmth = {
  target(apparentC: number): [number, number] {
    if (apparentC >= 30) return [2, 3]
    if (apparentC >= 22) return [3, 5]
    if (apparentC >= 14) return [5, 8]
    if (apparentC >= 6) return [8, 11]
    return [11, 16]
  },
  fit(total: number, [lo, hi]: [number, number]) {
    const dist = total < lo ? lo - total : total > hi ? total - hi : 0
    return Math.max(0, 1 - 0.18 * dist)
  },
  OUTER_BELOW_C: 17,
}

const hueDistance = (a: number, b: number) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d) }

export function colorPairScore(a: ColorFamily, b: ColorFamily): number {
  const ha = COLOR_FAMILIES[a].hue, hb = COLOR_FAMILIES[b].hue
  if (ha === null || hb === null) return 0.9
  const d = hueDistance(ha, hb)
  if (d <= 40) return 0.85
  if (d >= 150) return 0.8
  if (d >= 100) return 0.6
  return 0.45
}

export function colorHarmony(items: ClothingItem[], prefs: Pick<Preferences, 'favoriteColors' | 'avoidColors'>): number {
  const core = items.filter((i) => slotOf(i) !== 'ACCESSORY')
  const primaries = core.map(primaryColor).filter((c): c is ColorFamily => !!c)
  if (primaries.length === 0) return 0.6
  const accents = [...new Set(primaries.filter((c) => !COLOR_FAMILIES[c].neutral))]
  let s = accents.length === 0 ? 0.9 : accents.length === 1 ? 1 : accents.length === 2 ? colorPairScore(accents[0]!, accents[1]!) : 0.3
  if (items.filter((i) => i.pattern !== 'SOLID' && slotOf(i) !== 'SHOES').length >= 2) s *= 0.65
  const topC = items.find((i) => slotOf(i) === 'TOP'), botC = items.find((i) => slotOf(i) === 'BOTTOM')
  const tc = topC && primaryColor(topC), bc = botC && primaryColor(botC)
  if (tc && bc && tc === bc && !COLOR_FAMILIES[tc].neutral) s *= 0.8
  const all = new Set(items.map(primaryColor))
  if (prefs.favoriteColors.some((c) => all.has(c))) s += 0.1
  if (prefs.avoidColors.some((c) => all.has(c))) s -= 0.35
  return Math.min(1, Math.max(0, s))
}

const ETHNIC = ['kurta', 'saree', 'sari', 'lehenga', 'sherwani', 'dhoti', 'salwar', 'dupatta', 'nehru', 'bandhgala', 'kurti', 'churidar', 'jutti', 'mojari']
const closeness = (v: number, t: number) => Math.max(0, 1 - Math.abs(v - t) / 3)

/** Rules for the styles picked in onboarding (the AI style boards are scored separately). */
export function styleFit(items: ClothingItem[], prefs: Pick<Preferences, 'styles'>): number {
  if (prefs.styles.length === 0 || items.length === 0) return 0.5
  const core = items.filter((i) => slotOf(i) !== 'ACCESSORY')
  const base = core.length ? core : items
  const meanF = base.reduce((a, i) => a + i.formality, 0) / base.length
  const neutral = base.filter((i) => { const p = primaryColor(i); return p ? COLOR_FAMILIES[p].neutral : false }).length / base.length
  const solid = base.filter((i) => i.pattern === 'SOLID').length / base.length
  const text = items.map((i) => [i.name, i.notes, i.material].filter(Boolean).join(' ')).join(' ').toLowerCase()
  const rules = prefs.styles.map((s) => {
    switch (s) {
      case 'MINIMAL': return 0.5 * neutral + 0.5 * solid
      case 'CLASSIC': return 0.5 * neutral + 0.5 * closeness(meanF, 3.5)
      case 'SMART_CASUAL': return closeness(meanF, 2.5)
      case 'CASUAL': return closeness(meanF, 1)
      case 'STREETWEAR': return 0.6 * closeness(meanF, 1) + 0.4 * (1 - neutral * 0.5)
      case 'SPORTY': return closeness(meanF, 0.5)
      case 'BOHEMIAN': return 0.6 * (1 - solid) + 0.4 * (1 - neutral)
      case 'ETHNIC': return ETHNIC.some((w) => text.includes(w)) ? 1 : 0.3
    }
  })
  return Math.min(1, Math.max(0, rules.reduce((a, b) => a + b, 0) / rules.length))
}

export function occasionFitItem(i: ClothingItem, o: Occasion): number {
  const f = Math.max(0, 1 - Math.abs(i.formality - OCCASIONS[o].formality) / 4)
  const tagged = i.occasions.length === 0 ? 0 : i.occasions.includes(o) ? 0.25 : -0.2
  return Math.min(1, Math.max(0, f + tagged))
}
export function occasionFit(items: ClothingItem[], o: Occasion): number {
  const core = items.filter((i) => slotOf(i) !== 'ACCESSORY')
  const base = core.length ? core : items
  return Math.min(1, (base.reduce((a, i) => a + occasionFitItem(i, o), 0) / base.length) * formalityCoherence(base) * pairingFit(base))
}

/**
 * Combinations people avoid even when colours and dressiness work out, by garment kind (when known).
 * Returns a multiplier: 1 = fine, below 1 = an odd pairing, slightly above 1 = a classic set.
 */
const PAIRING_RULES: [string[], string[], number][] = [
  [['joggers', 'leggings'], ['blazer', 'nehru-jacket', 'formal-shoes', 'heels', 'shirt-formal', 'loafers'], 0.6],
  [['shorts'], ['formal-shoes', 'blazer', 'shirt-formal', 'heels', 'nehru-jacket'], 0.65],
  [['saree', 'lehenga', 'anarkali'], ['sneakers', 'sports-shoes', 'flip-flops', 'hoodie', 'denim-jacket'], 0.6],
  [['evening-dress'], ['sneakers', 'sports-shoes', 'flip-flops', 'hoodie'], 0.6],
  [['trousers', 'shirt-formal'], ['flip-flops', 'sports-shoes'], 0.65],
  [['sports-shoes'], ['skirt', 'dress', 'blouse', 'kurta', 'chinos', 'trousers', 'wide-leg'], 0.75],
  [['tank'], ['blazer', 'formal-shoes', 'trousers'], 0.75],
]
const PAIRING_BONUS: [string[], string[], number][] = [
  [['kurta', 'kurti'], ['salwar', 'juttis'], 1.06],
  [['shirt-formal'], ['trousers', 'formal-shoes'], 1.04],
]
export function pairingFit(items: ClothingItem[]): number {
  const kinds = new Set(items.map((i) => i.subtype).filter((x): x is string => !!x))
  let m = 1
  for (const [a, b, f] of PAIRING_RULES) if (a.some((k) => kinds.has(k)) && b.some((k) => kinds.has(k))) m = Math.min(m, f)
  if (m === 1) for (const [a, b, f] of PAIRING_BONUS) if (a.some((k) => kinds.has(k)) && b.some((k) => kinds.has(k))) m = Math.max(m, f)
  return m
}

/** Pieces should sit at a similar dressiness: gym trainers under a blazer read as a mistake. 1 = coherent. */
export function formalityCoherence(items: ClothingItem[]): number {
  if (items.length < 2) return 1
  const f = items.map((i) => i.formality)
  const spread = Math.max(...f) - Math.min(...f)
  return Math.max(0.4, 1 - 0.18 * Math.max(0, spread - 1.5))
}

/**
 * Hard rules every suggested outfit must pass. Returned as human-readable problems so tests and the
 * UI can show exactly what's wrong (an empty list means the outfit is complete).
 */
export function outfitProblems(items: ClothingItem[], ctx: { ownsShoes: boolean; needsOuter: boolean; ownsOuter: boolean }): string[] {
  const n = (s: Slot) => items.filter((i) => slotOf(i) === s).length
  const p: string[] = []
  const full = n('FULL_BODY'), tops = n('TOP'), bottoms = n('BOTTOM')
  if (full > 1) p.push('two dresses')
  if (full === 1 && (tops > 0 || bottoms > 0)) p.push('a dress plus separates')
  if (full === 0 && tops !== 1) p.push(tops === 0 ? 'no top' : 'more than one top')
  if (full === 0 && bottoms !== 1) p.push(bottoms === 0 ? 'no bottom' : 'more than one bottom')
  if (n('SHOES') > 1) p.push('two pairs of shoes')
  if (ctx.ownsShoes && n('SHOES') === 0) p.push('no shoes')
  if (n('OUTER') > 1) p.push('two coats')
  if (ctx.needsOuter && ctx.ownsOuter && n('OUTER') === 0) p.push('no layer for the weather')
  if (n('ACCESSORY') > 2) p.push('too many accessories')
  if (new Set(items.map((i) => i.id)).size !== items.length) p.push('the same piece twice')
  return p
}

/** 0..1 penalty: 1 if worn yesterday, decaying; 0 after a week. */
export const recencyPenalty = (daysSince?: number) =>
  daysSince === undefined || daysSince > 7 ? 0 : Math.exp(-(Math.max(daysSince, 1) - 1) / 2.5)

// ---------------------------------------------------------------- recommender

export interface StyleMatch { score: number; reason?: string }

export interface RecommendationRequest {
  items: ClothingItem[]
  day?: DayWeather
  occasion: Occasion
  prefs: Pick<Preferences, 'favoriteColors' | 'avoidColors' | 'styles' | 'unit'>
  daysSinceWorn?: Record<string, number>
  affinity?: Record<string, number>
  /** Learned from feedback: how much you like two specific pieces together (-1..1), keyed by outfitKey([a, b]). */
  pairAffinity?: Record<string, number>
  dislikedCombos?: string[][]
  weights?: ScoreWeights
  warmthOffsetC?: number
  rainReady?: boolean
  count?: number
  seed?: number
  exclude?: string[]
  mustInclude?: string[]
  latitude?: number
  /** Optional AI style board: when set, it drives the "style" term and adds its own weight. */
  styleBoard?: { name: string; match: (items: ClothingItem[]) => StyleMatch; weight: number }
  /** Ready-made outfits to consider too (e.g. pinned looks recreated from the wardrobe), with a bonus. */
  extraCandidates?: { items: ClothingItem[]; boost: number; lookId?: string }[]
}

export interface Recommendation { items: ClothingItem[]; score: number; confidence: number; reasons: string[]; features: number[]; styleScore?: number; key: string; lookId?: string }
export interface RecommendationResult { outfits: Recommendation[]; missing: Slot[]; needsOuter: boolean; rainMode: boolean; tips: string[] }

export const outfitKey = (ids: string[]) => [...ids].sort().join('|')

/** Seeded PRNG (mulberry32) so a reshuffle is reproducible. */
function rng(seed: number) {
  let a = seed >>> 0
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

const AVOIDED_ITEM_PENALTY = 0.8
const REPEAT_COST: Record<Slot, number> = { TOP: 0.5, BOTTOM: 0.4, FULL_BODY: 0.6, OUTER: 0.2, SHOES: 0.12, ACCESSORY: 0.05 }

export function recommend(req: RecommendationRequest): RecommendationResult {
  const w = req.weights ?? DEFAULT_WEIGHTS
  const count = req.count ?? 4
  const daysSince = req.daysSinceWorn ?? {}
  const affinity = req.affinity ?? {}
  const exclude = new Set(req.exclude ?? [])
  const must = req.mustInclude ?? []
  const pool = req.items.filter((i) => !i.archived)
  const day = req.day
  const offset = req.warmthOffsetC ?? 0
  const adjMean = day ? day.meanApparentC - offset : undefined
  const adjMin = day ? day.minApparentC - offset : undefined
  const rainMode = !!req.rainReady || (day ? rainLikely(day) || day.snow : false)
  const needsOuter = rainMode || (adjMin !== undefined && adjMin < Warmth.OUTER_BELOW_C) || (!!day && day.maxWindKph >= 35 && (adjMean ?? 30) < 22)
  const dayTags: WeatherTag[] = day ? weatherTags(day) : []
  const season = day ? seasonOf(day.day, req.latitude ?? 20) : undefined

  const by = (s: Slot) => pool.filter((i) => slotOf(i) === s)
  const tops = by('TOP'), bottoms = by('BOTTOM'), dresses = by('FULL_BODY'), shoes = by('SHOES'), outers = by('OUTER'), accessories = by('ACCESSORY')
  const missing: Slot[] = []
  if (dresses.length === 0 && (tops.length === 0 || bottoms.length === 0)) {
    if (tops.length === 0) missing.push('TOP')
    if (bottoms.length === 0) missing.push('BOTTOM')
  }
  if (missing.length) return { outfits: [], missing, needsOuter, rainMode, tips: [] }

  const pre = (i: ClothingItem) => {
    let s = occasionFitItem(i, req.occasion)
    s += (affinity[i.id] ?? 0) * 0.5
    if (i.favorite) s += 0.2
    s -= recencyPenalty(daysSince[i.id]) * 0.6
    if (i.weather.length && dayTags.length && !i.weather.some((t) => dayTags.includes(t))) s -= 0.3
    if (season && i.seasons.length && !i.seasons.includes(season)) s -= 0.2
    if (rainMode && i.waterproof && (slotOf(i) === 'OUTER' || slotOf(i) === 'SHOES')) s += 0.4
    const p = primaryColor(i)
    if (p && req.prefs.avoidColors.includes(p)) s -= AVOIDED_ITEM_PENALTY
    if (req.styleBoard) s += req.styleBoard.match([i]).score * 0.4
    if (must.includes(i.id)) s += 10
    return s
  }
  const top = (list: ClothingItem[], k: number) => [...list].sort((a, b) => pre(b) - pre(a)).slice(0, k)

  const bases: ClothingItem[][] = []
  for (const t of top(tops, 8)) for (const b of top(bottoms, 8)) bases.push([t, b])
  for (const d of top(dresses, 6)) bases.push([d])
  const shoeOpts: (ClothingItem | null)[] = shoes.length ? top(shoes, 4) : [null]
  const hot = adjMean !== undefined && adjMean >= 26
  const outerOpts: (ClothingItem | null)[] = outers.length === 0 ? [null] : needsOuter ? top(outers, 4) : hot ? [null] : [null, ...top(outers, 2)]
  const ctx = { ownsShoes: shoes.length > 0, needsOuter, ownsOuter: outers.length > 0 }

  const candidates: Recommendation[] = []
  for (const base of bases) for (const shoe of shoeOpts) for (const outer of outerOpts) {
    const items = [...base, ...(outer ? [outer] : []), ...(shoe ? [shoe] : [])]
    const ids = items.map((i) => i.id)
    const key = outfitKey(ids)
    if (exclude.has(key)) continue
    if (must.length && !must.every((m) => ids.includes(m))) continue
    if ((req.dislikedCombos ?? []).some((c) => c.every((id) => ids.includes(id)))) continue
    if (outfitProblems(items, ctx).length) continue
    candidates.push(score(items, req, w, day, adjMean, rainMode, needsOuter, dayTags))
  }

  // Recreated looks: same rules and scoring, plus their bonus. A layer is added when the weather needs one.
  const live = new Set(pool.map((i) => i.id))
  for (const extra of req.extraCandidates ?? []) {
    let items = extra.items.filter((i) => live.has(i.id))
    if (needsOuter && outers.length && !items.some((i) => slotOf(i) === 'OUTER')) {
      const o = top(outers, 1)[0]
      if (o) items = [...items, o]
    }
    const ids = items.map((i) => i.id)
    const key = outfitKey(ids)
    if (exclude.has(key) || outfitProblems(items, ctx).length) continue
    if (must.length && !must.every((m) => ids.includes(m))) continue
    if ((req.dislikedCombos ?? []).some((c) => c.every((id) => ids.includes(id)))) continue
    const rec = score(items, req, w, day, adjMean, rainMode, needsOuter, dayTags)
    const boosted = { ...rec, score: rec.score + extra.boost, lookId: extra.lookId }
    const at = candidates.findIndex((c) => c.key === key)
    if (at >= 0) { if (candidates[at]!.score < boosted.score) candidates[at] = boosted } else candidates.push(boosted)
  }

  const r = rng(req.seed ?? 0)
  const sorted = candidates.map((c) => [c, c.score + (req.seed ? r() * 0.06 : 0)] as const).sort((a, b) => b[1] - a[1]).map((x) => x[0])

  // Maximal marginal relevance: each next pick trades its own score against how much it repeats
  // pieces already picked, so you see genuinely different outfits instead of one shirt four times.
  const chosen: Recommendation[] = []
  const used = new Map<string, number>()
  const pool2 = [...sorted]
  const hi = sorted[0]?.score ?? 0, lo = sorted[sorted.length - 1]?.score ?? 0
  const scoreOf = new Map(sorted.map((c) => [c, hi > lo ? (c.score - lo) / (hi - lo) : 1]))
  while (chosen.length < count && pool2.length) {
    let best = 0, bestVal = -Infinity
    for (let k = 0; k < Math.min(pool2.length, 400); k++) {
      const c = pool2[k]!
      // Repeating a top or bottom is far more noticeable than repeating shoes or a coat.
      let overlap = 0
      for (const i of c.items) overlap += (used.get(i.id) ?? 0) * REPEAT_COST[slotOf(i)]
      const val = 0.6 * scoreOf.get(c)! - 0.4 * Math.min(1.5, overlap)
      if (val > bestVal) { bestVal = val; best = k }
    }
    const pick = pool2.splice(best, 1)[0]!
    chosen.push(pick)
    for (const i of pick.items) used.set(i.id, (used.get(i.id) ?? 0) + 1)
  }

  const dressy = ['WORK', 'FORMAL', 'PARTY', 'DATE'].includes(req.occasion)
  const final = dressy && accessories.length ? chosen.map((rec) => {
    const best = [...accessories].sort((a, b) =>
      colorHarmony([...rec.items, b], req.prefs) + (affinity[b.id] ?? 0) * 0.3 + (b.favorite ? 0.1 : 0) -
      (colorHarmony([...rec.items, a], req.prefs) + (affinity[a.id] ?? 0) * 0.3 + (a.favorite ? 0.1 : 0)))[0]
    return best ? { ...rec, items: [...rec.items, best] } : rec
  }) : chosen

  const tips: string[] = []
  if (!shoes.length) tips.push('Add a pair of shoes to get complete outfits.')
  if (needsOuter && !outers.length) tips.push(rainMode ? 'Rain is likely and you have no jacket or coat saved yet.' : 'It’s cool today and you have no jacket or coat saved yet.')
  if (final.length && final.length < count) tips.push('Only a few complete outfits fit this occasion. Add more pieces or tag occasions on your clothes.')
  return { outfits: final, missing: [], needsOuter, rainMode, tips }
}

function score(
  items: ClothingItem[], req: RecommendationRequest, w: ScoreWeights, day: DayWeather | undefined,
  adjMean: number | undefined, rainMode: boolean, needsOuter: boolean, dayTags: WeatherTag[],
): Recommendation {
  const warmthTotal = items.filter((i) => slotOf(i) !== 'ACCESSORY').reduce((a, i) => a + i.warmth, 0)
  const target = adjMean !== undefined ? Warmth.target(adjMean) : undefined
  const warmthFit = target ? Warmth.fit(warmthTotal, target) : 0.5
  const outer = items.find((i) => slotOf(i) === 'OUTER')
  const shoes = items.find((i) => slotOf(i) === 'SHOES')
  const rainFit = rainMode ? (outer?.waterproof ? 0.6 : outer ? 0.25 : 0) + (shoes?.waterproof ? 0.4 : 0) : 1
  let weather = rainMode ? 0.55 * warmthFit + 0.45 * rainFit : warmthFit
  if (needsOuter && !outer) weather *= 0.6
  if (dayTags.length) weather -= 0.1 * items.filter((i) => i.weather.length && !i.weather.some((t) => dayTags.includes(t))).length
  weather = Math.min(1, Math.max(0, weather))

  const occasion = occasionFit(items, req.occasion)
  const color = colorHarmony(items, req.prefs)
  const board = req.styleBoard?.match(items)
  const style = board ? board.score : styleFit(items, req.prefs)
  const single = items.reduce((a, i) => a + (req.affinity?.[i.id] ?? 0), 0) / items.length
  let pairSum = 0, pairs = 0
  for (let x = 0; x < items.length; x++) for (let y = x + 1; y < items.length; y++) {
    const v = req.pairAffinity?.[outfitKey([items[x]!.id, items[y]!.id])]
    if (v !== undefined) { pairSum += v; pairs++ }
  }
  const affinity = ((pairs ? 0.6 * single + 0.4 * (pairSum / pairs) : single) + 1) / 2
  const favorite = items.filter((i) => i.favorite).length / items.length
  const recency = Math.max(...items.map((i) => recencyPenalty(req.daysSinceWorn?.[i.id])))
  const features = [weather, occasion, color, style, affinity, favorite, recency]
  const sw = signedWeights(w)
  const avoided = items.filter((i) => { const p = primaryColor(i); return p ? req.prefs.avoidColors.includes(p) : false }).length
  let total = features.reduce((a, f, k) => a + f * sw[k]!, 0) - 0.25 * avoided
  if (req.styleBoard && board) total += req.styleBoard.weight * board.score
  const maxP = maxPositive(w) + (req.styleBoard?.weight ?? 0)
  const confidence = Math.min(99, Math.max(5, Math.round(100 * (0.5 + 0.5 * Math.tanh(3 * (total / maxP - 0.45))))))

  const reasons = explain({ items, day, adjMean, rainMode, outer, shoes, warmthFit, occasion: req.occasion, occasionFit: occasion, color, unit: req.prefs.unit, recency, board, boardName: req.styleBoard?.name })
  return { items, score: total, confidence, reasons, features, styleScore: board?.score, key: outfitKey(items.map((i) => i.id)) }
}

// ---------------------------------------------------------------- explanations

function explain(a: {
  items: ClothingItem[]; day?: DayWeather; adjMean?: number; rainMode: boolean; outer?: ClothingItem; shoes?: ClothingItem
  warmthFit: number; occasion: Occasion; occasionFit: number; color: number; unit: 'C' | 'F'; recency: number
  board?: StyleMatch; boardName?: string
}): string[] {
  const out: [number, string][] = []
  const t = (c: number) => fmtTemp(c, a.unit)
  const lower = (s: string) => s.toLowerCase()
  if (a.board && a.boardName && a.board.score >= 0.45) {
    out.push([0.9 + a.board.score * 0.2, a.board.reason ?? `Close to your “${a.boardName}” board`])
  }
  if (!a.day) {
    out.push([0.2, `No forecast yet, so picked for ${lower(OCCASIONS[a.occasion].label)} and your taste`])
  } else {
    const d = a.day
    if (a.rainMode) {
      const when = d.rainWindows[0] ? ` ${rainWindowLabel(d.rainWindows[0])}` : ''
      const wo = a.outer?.waterproof ? a.outer : undefined
      const ws = a.shoes?.waterproof ? a.shoes : undefined
      out.push([1, wo && ws ? `${displayName(wo)} and ${lower(displayName(ws))}: ${d.maxRainProb}% chance of rain${when}`
        : wo ? `${displayName(wo)} because rain is likely (${d.maxRainProb}%)${when}`
        : ws ? `Waterproof ${lower(displayName(ws))} for a ${d.maxRainProb}% rain chance${when}`
        : `Rain likely (${d.maxRainProb}%)${when}. Take an umbrella; nothing waterproof in your wardrobe yet`])
    }
    const m = a.adjMean ?? d.meanApparentC
    const text = m >= 30 ? `Light, breathable pieces. Feels like up to ${t(d.maxApparentC)}`
      : m >= 22 ? `Warm day (${t(d.minTempC)} to ${t(d.maxTempC)}), so no heavy layers`
      : m >= 14 ? (a.outer ? `${displayName(a.outer)} for a ${t(d.minApparentC)} start, easy to take off later` : `Mild ${t(d.minTempC)} to ${t(d.maxTempC)}, balanced layers`)
      : a.outer ? `${displayName(a.outer)} for a cold day that feels like ${t(d.minApparentC)}` : `Cold (${t(d.minApparentC)}). Add a warm layer if you have one`
    out.push([0.4 + a.warmthFit * 0.5, text])
    if (d.maxWindKph >= 35) out.push([0.5, `Windy (${Math.round(d.maxWindKph)} km/h), so fitted layers`])
    if (d.maxUv >= 8) out.push([0.45, `UV ${Math.round(d.maxUv)}: cover up and bring sunglasses`])
  }
  if (a.occasionFit >= 0.75) out.push([0.3 + a.occasionFit * 0.3, `Right level of dressiness for ${lower(OCCASIONS[a.occasion].label)}`])
  if (a.color >= 0.85) {
    const accents = [...new Set(a.items.map(primaryColor).filter((c): c is ColorFamily => !!c && !COLOR_FAMILIES[c].neutral))]
    out.push([0.3 + a.color * 0.2, accents.length === 0 ? 'An easy neutral palette'
      : accents.length === 1 ? `${COLOR_FAMILIES[accents[0]!].label} against neutrals`
      : `${COLOR_FAMILIES[accents[0]!].label} and ${lower(COLOR_FAMILIES[accents[1]!].label)} work together`])
  }
  const fav = a.items.find((i) => i.favorite)
  if (fav) out.push([0.35, `Includes a favourite: ${lower(displayName(fav))}`])
  if (a.recency === 0) out.push([0.15, 'Nothing here worn in the past week'])
  return [...new Set(out.sort((x, y) => y[0] - x[0]).map((x) => x[1]))].slice(0, 3)
}

export const orderForDisplay = (items: ClothingItem[]) => {
  const rank: Record<Slot, number> = { OUTER: 0, TOP: 1, FULL_BODY: 1, BOTTOM: 2, SHOES: 3, ACCESSORY: 4 }
  return [...items].sort((a, b) => rank[slotOf(a)] - rank[slotOf(b)])
}
export const categoryLabel = (i: ClothingItem) => CATEGORIES[i.category].label

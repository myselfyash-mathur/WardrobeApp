import { paletteSimilarity } from '../core/analyze'
import { colorHarmony, formalityCoherence, occasionFitItem, outfitProblems } from '../core/recommender'
import { COLOR_FAMILIES, slotOf, type ClothingItem, type Inspiration, type Occasion, type StoredRegion } from '../core/types'
import { cosine } from './engine'
import { SUBTYPES, subtypeSimilarity } from './labels'

/**
 * Turns a pinned outfit photo into the closest outfit you can wear from your own wardrobe.
 * Each part of the look (top, bottom or dress, shoes) is matched separately by:
 *   colour of that part of the photo vs. the garment's colours,
 *   garment type (jeans ↔ jeans, jeans ↔ chinos is close, jeans ↔ skirt isn't),
 *   and, with the vision model, how similar the two images look.
 */

export type Part = 'top' | 'bottom' | 'dress' | 'shoes' | 'layer'
export interface PieceMatch { part: Part; item: ClothingItem; match: number }
export interface Recreation {
  lookId: string
  items: ClothingItem[]
  pieces: PieceMatch[]
  /** 0..1: how close the whole outfit is to the photo. */
  score: number
  /** Parts of the look nothing in the wardrobe matches well, described in words ("beige wide-leg trousers"). */
  missing: { part: Part; want: string }[]
}

const GOOD = 0.5
const NEUTRAL_PREFS = { favoriteColors: [], avoidColors: [], styles: [] } as unknown as Parameters<typeof colorHarmony>[1]

function describe(r: StoredRegion, fallback: string): string {
  const c = r.colors[0]
  const colour = c ? COLOR_FAMILIES[c.family].label.toLowerCase() : ''
  const kind = r.subtype ? SUBTYPES[r.subtype]!.label.toLowerCase() : fallback
  return `${colour} ${kind}`.trim()
}

/** How well one garment fills one part of a look, 0..1. */
export function pieceMatch(item: ClothingItem, region: StoredRegion, model: string | undefined, embRange?: [number, number]): number {
  const colour = paletteSimilarity(region.colors, item.colors)
  const sub = subtypeSimilarity(region.subtype, item.subtype)
  const canCompare = region.embedding && item.embedding && model && item.embeddingModel === model
  if (canCompare) {
    const raw = cosine(region.embedding!, item.embedding!)
    // Photo-of-a-person vs. product-photo similarities are small and bunched together; rescale within the candidates.
    const emb = embRange && embRange[1] > embRange[0] ? Math.max(0, Math.min(1, (raw - embRange[0]) / (embRange[1] - embRange[0]))) : 0.5
    return sub === undefined ? 0.5 * emb + 0.5 * colour : 0.4 * emb + 0.4 * colour + 0.2 * sub
  }
  return sub === undefined ? colour : 0.75 * colour + 0.25 * sub
}

function ranked(items: ClothingItem[], region: StoredRegion, model: string | undefined, occasion?: Occasion) {
  const sims = region.embedding ? items.filter((i) => i.embedding && i.embeddingModel === model).map((i) => cosine(region.embedding!, i.embedding!)) : []
  const range: [number, number] | undefined = sims.length > 1 ? [Math.min(...sims), Math.max(...sims)] : undefined
  return items
    .map((item) => {
      let m = pieceMatch(item, region, model, range)
      if (occasion) m *= 0.65 + 0.35 * occasionFitItem(item, occasion)
      return { item, m }
    })
    .sort((a, b) => b.m - a.m)
}

export interface RecreateContext { occasion?: Occasion; needsOuter?: boolean; model?: string; exclude?: Set<string> }

export function recreateLook(insp: Inspiration, wardrobe: ClothingItem[], ctx: RecreateContext = {}): Recreation | undefined {
  const look = insp.look
  if (!look) return undefined
  const pool = wardrobe.filter((i) => !i.archived)
  const by = (s: ReturnType<typeof slotOf>) => pool.filter((i) => slotOf(i) === s)
  const tops = by('TOP'), bottoms = by('BOTTOM'), dresses = by('FULL_BODY'), shoes = by('SHOES'), outers = by('OUTER')
  const model = look.model

  // When the look's upper part is a jacket or blazer, recreate it as a layer over a top.
  const upperIsLayer = !!look.upper.subtype && SUBTYPES[look.upper.subtype]?.category === 'OUTERWEAR'
  // (With a layered look the top underneath is mostly hidden; matching it to the visible colours still keeps the palette.)
  const T = ranked(tops, look.upper, model, ctx.occasion).slice(0, 3)
  const B = ranked(bottoms, look.lower, model, ctx.occasion).slice(0, 3)
  const dressRegion: StoredRegion = { ...look.upper, colors: [...look.upper.colors, ...look.lower.colors].map((c) => ({ ...c, share: c.share / 2 })) }
  const D = look.onePiece ? ranked(dresses, dressRegion, model, ctx.occasion).slice(0, 3) : []
  const S = ranked(shoes, look.feet, model, ctx.occasion).slice(0, 3)
  const L = upperIsLayer ? ranked(outers, look.upper, model, ctx.occasion).slice(0, 2)
    : ctx.needsOuter && outers.length ? ranked(outers, look.upper, model, ctx.occasion).slice(0, 2) : []

  const bases: { parts: PieceMatch[] }[] = []
  for (const t of T) for (const b of B) bases.push({ parts: [{ part: 'top', item: t.item, match: t.m }, { part: 'bottom', item: b.item, match: b.m }] })
  // A dress only stands in for separates when the look is a one-piece (and vice versa, with a penalty).
  for (const d of D) bases.push({ parts: [{ part: 'dress', item: d.item, match: d.m }] })
  if (!bases.length) return undefined
  const shoeOpts: (PieceMatch | null)[] = S.length ? S.map((s) => ({ part: 'shoes' as const, item: s.item, match: s.m })) : [null]
  const layerOpts: (PieceMatch | null)[] = L.length ? L.map((l) => ({ part: 'layer' as const, item: l.item, match: l.m })) : [null]

  let best: Recreation | undefined
  for (const base of bases) for (const sh of shoeOpts) for (const ly of layerOpts) {
    const pieces = [...base.parts, ...(ly ? [ly] : []), ...(sh ? [sh] : [])]
    const items = pieces.map((p) => p.item)
    if (ctx.exclude?.has(items.map((i) => i.id).sort().join('|'))) continue
    const problems = outfitProblems(items, { ownsShoes: shoes.length > 0, needsOuter: !!ctx.needsOuter || upperIsLayer, ownsOuter: outers.length > 0 })
    if (problems.length) continue
    // Weighted by how much of the look each part is: top and bottom matter most, shoes least.
    const weight: Record<Part, number> = { top: 0.38, bottom: 0.34, dress: 0.72, shoes: 0.18, layer: 0.25 }
    const wsum = pieces.reduce((a, p) => a + weight[p.part], 0)
    const match = pieces.reduce((a, p) => a + weight[p.part] * p.match, 0) / wsum
    const separatesForDress = look.onePiece && base.parts.length === 2 ? 0.9 : 1
    const score = match * separatesForDress * (0.8 + 0.2 * formalityCoherence(items)) * (0.85 + 0.15 * colorHarmony(items, NEUTRAL_PREFS))
    if (!best || score > best.score) {
      const missing: Recreation['missing'] = []
      for (const p of pieces) if (p.match < GOOD) {
        const region = p.part === 'shoes' ? look.feet : p.part === 'bottom' ? look.lower : look.upper
        missing.push({ part: p.part, want: describe(region, { top: 'top', bottom: 'bottoms', dress: 'dress', shoes: 'shoes', layer: 'jacket' }[p.part]) })
      }
      best = { lookId: insp.id, items, pieces, score, missing }
    }
  }
  return best
}

/** Every look on a board, recreated, best first, without repeating the same outfit. */
export function recreateBoard(looks: Inspiration[], wardrobe: ClothingItem[], ctx: RecreateContext = {}): Recreation[] {
  const seen = new Set<string>(ctx.exclude ?? [])
  const out: Recreation[] = []
  for (const l of looks) {
    const r = recreateLook(l, wardrobe, { ...ctx, exclude: seen })
    if (!r) continue
    seen.add(r.items.map((i) => i.id).sort().join('|'))
    out.push(r)
  }
  return out.sort((a, b) => b.score - a.score)
}

/** How close an arbitrary outfit is to the nearest look on a board, 0..1, with the look it's closest to. */
export function outfitVsBoard(items: ClothingItem[], looks: Inspiration[]): { score: number; lookId?: string } {
  let best = 0, lookId: string | undefined
  for (const l of looks) {
    if (!l.look) continue
    const model = l.look.model
    const parts: [number, number][] = []
    for (const i of items) {
      const s = slotOf(i)
      if (s === 'TOP') parts.push([0.38, pieceMatch(i, l.look.upper, model)])
      else if (s === 'BOTTOM') parts.push([0.34, pieceMatch(i, l.look.lower, model)])
      else if (s === 'FULL_BODY') parts.push([0.72, pieceMatch(i, { ...l.look.upper, colors: [...l.look.upper.colors, ...l.look.lower.colors] }, model) * (l.look.onePiece ? 1 : 0.85)])
      else if (s === 'SHOES') parts.push([0.18, pieceMatch(i, l.look.feet, model)])
    }
    const w = parts.reduce((a, p) => a + p[0], 0)
    const sc = w ? parts.reduce((a, p) => a + p[0] * p[1], 0) / w : 0
    if (sc > best) { best = sc; lookId = l.id }
  }
  return { score: best, lookId }
}

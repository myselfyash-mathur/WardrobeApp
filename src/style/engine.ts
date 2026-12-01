import { colorFamily, hsv, type Raster, resize } from '../core/imageMath'
import { COLOR_FAMILIES, type ClothingItem, type ColorFamily, type ColorSwatch, type Inspiration } from '../core/types'
import type { StyleMatch } from '../core/recommender'

/**
 * Style engine: everything runs on the device.
 *
 * An "embedding" is a list of numbers describing how an image looks. Two backends produce them:
 *  - "features-v1": built-in, no download. Colour distribution (HSV histogram) + texture
 *    (edge orientation) + pattern statistics. Good at palette/texture style.
 *  - "clip-*": an optional vision model (e.g. MobileCLIP) placed in /public/models, which also
 *    understands silhouettes and garment types. See tools/prepare_model.py.
 * Embeddings from different backends are never compared with each other.
 */

export const FEATURE_MODEL = 'features-v1'
const H_BINS = 12, S_BINS = 3, V_BINS = 3, ORIENT_BINS = 8

export function l2normalize(v: number[]): number[] {
  const n = Math.hypot(...v)
  return n > 0 ? v.map((x) => x / n) : v
}
export const cosine = (a: number[], b: number[]) => {
  let s = 0
  for (let i = 0; i < Math.min(a.length, b.length); i++) s += a[i]! * b[i]!
  return s
}

/** Built-in descriptor. 108 colour bins + 8 orientation bins + 4 texture stats, blocks weighted then normalised. */
export function featureEmbedding(src: Raster): number[] {
  const s = resize(src, 96, 96)
  const colour = new Array(H_BINS * S_BINS * V_BINS).fill(0) as number[]
  const lum = new Float32Array(96 * 96)
  // Centre-weighted so a plain background matters less than the garment.
  for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
    const o = (y * 96 + x) * 4
    const r = s.data[o]!, g = s.data[o + 1]!, b = s.data[o + 2]!
    lum[y * 96 + x] = 0.299 * r + 0.587 * g + 0.114 * b
    const [h, sa, v] = hsv(r, g, b)
    const dx = (x - 47.5) / 48, dy = (y - 47.5) / 48
    const w = Math.max(0.15, 1 - (dx * dx + dy * dy))
    const hb = Math.min(H_BINS - 1, Math.floor((h / 360) * H_BINS))
    const sb = Math.min(S_BINS - 1, Math.floor(sa * S_BINS))
    const vb = Math.min(V_BINS - 1, Math.floor(v * V_BINS))
    // Achromatic pixels: hue is meaningless, so park them in hue bin 0 by value only.
    colour[(sa < 0.12 ? 0 : hb) * S_BINS * V_BINS + (sa < 0.12 ? 0 : sb) * V_BINS + vb]! += w
  }
  const orient = new Array(ORIENT_BINS).fill(0) as number[]
  let edgeSum = 0, strong = 0, n = 0, lumSum = 0, lumSq = 0
  for (let y = 1; y < 95; y++) for (let x = 1; x < 95; x++) {
    const gx = lum[y * 96 + x + 1]! - lum[y * 96 + x - 1]!
    const gy = lum[(y + 1) * 96 + x]! - lum[(y - 1) * 96 + x]!
    const mag = Math.hypot(gx, gy)
    edgeSum += mag; n++
    lumSum += lum[y * 96 + x]!; lumSq += lum[y * 96 + x]! ** 2
    if (mag > 30) {
      strong++
      const ang = (Math.atan2(gy, gx) + Math.PI) % Math.PI
      orient[Math.min(ORIENT_BINS - 1, Math.floor((ang / Math.PI) * ORIENT_BINS))]! += mag
    }
  }
  const meanL = lumSum / n
  const stats = [edgeSum / n / 60, strong / n, meanL / 255, Math.sqrt(Math.max(0, lumSq / n - meanL * meanL)) / 128]
  const c = l2normalize(colour.map(Math.sqrt)).map((x) => x * 0.8)
  const o = l2normalize(orient).map((x) => x * 0.45)
  const t = l2normalize(stats).map((x) => x * 0.4)
  return l2normalize([...c, ...o, ...t])
}

/** Spherical k-means (cosine), deterministic farthest-point seeding. */
export function clusterEmbeddings(vectors: number[][], k: number, iterations = 15): number[][] {
  if (vectors.length === 0) return []
  const kk = Math.max(1, Math.min(k, vectors.length))
  const centers: number[][] = [l2normalize(mean(vectors))]
  while (centers.length < kk) {
    let best = 0, bestSim = Infinity
    vectors.forEach((v, i) => { const s = Math.max(...centers.map((c) => cosine(v, c))); if (s < bestSim) { bestSim = s; best = i } })
    centers.push([...vectors[best]!])
  }
  for (let it = 0; it < iterations; it++) {
    const groups: number[][][] = centers.map(() => [])
    for (const v of vectors) {
      let bi = 0, bs = -Infinity
      centers.forEach((c, ci) => { const s = cosine(v, c); if (s > bs) { bs = s; bi = ci } })
      groups[bi]!.push(v)
    }
    groups.forEach((g, i) => { if (g.length) centers[i] = l2normalize(mean(g)) })
  }
  return centers
}
function mean(vs: number[][]): number[] {
  const out = new Array(vs[0]!.length).fill(0) as number[]
  for (const v of vs) for (let i = 0; i < out.length; i++) out[i]! += v[i]!
  return out.map((x) => x / vs.length)
}

export interface BoardProfile {
  model: string
  centroids: number[][]
  /** Colour family → share (sums to 1). */
  palette: Partial<Record<ColorFamily, number>>
  /** Zero-shot style words, only with a CLIP model + tag file. */
  tags: { label: string; score: number }[]
  size: number
}

export function paletteOf(swatchSets: ColorSwatch[][]): Partial<Record<ColorFamily, number>> {
  const acc: Partial<Record<ColorFamily, number>> = {}
  for (const set of swatchSets) for (const s of set) acc[s.family] = (acc[s.family] ?? 0) + s.share
  const total = Object.values(acc).reduce((a, b) => a + (b ?? 0), 0)
  if (!total) return {}
  return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, (v ?? 0) / total]).sort((a, b) => (b[1] as number) - (a[1] as number))) as Partial<Record<ColorFamily, number>>
}

export function buildBoardProfile(
  inspirations: Inspiration[], model: string,
  tagScorer?: (centroid: number[]) => { label: string; score: number }[],
): BoardProfile | undefined {
  const usable = inspirations.filter((i) => i.embeddingModel === model)
  if (usable.length === 0) return undefined
  const k = usable.length >= 12 ? 3 : usable.length >= 5 ? 2 : 1
  const centroids = clusterEmbeddings(usable.map((i) => i.embedding), k)
  const tags = tagScorer ? mergeTags(centroids.flatMap(tagScorer)) : []
  return { model, centroids, palette: paletteOf(usable.map((i) => i.colors)), tags, size: usable.length }
}
function mergeTags(list: { label: string; score: number }[]) {
  const m = new Map<string, number>()
  for (const t of list) m.set(t.label, Math.max(m.get(t.label) ?? 0, t.score))
  return [...m.entries()].map(([label, score]) => ({ label, score })).sort((a, b) => b.score - a.score).slice(0, 5)
}

/** Similarity → 0..1, calibrated per backend. */
const RANGE: Record<string, [number, number]> = { [FEATURE_MODEL]: [0.35, 0.92], clip: [0.45, 0.85] }
const calibrate = (model: string, sim: number) => {
  const [lo, hi] = RANGE[model.startsWith('clip') ? 'clip' : model] ?? [0.3, 0.9]
  return Math.min(1, Math.max(0, (sim - lo) / (hi - lo)))
}

/** Histogram intersection between an outfit's colours and the board palette. */
export function paletteOverlap(items: ClothingItem[], palette: Partial<Record<ColorFamily, number>>): number {
  const own = paletteOf(items.map((i) => i.colors))
  return Object.entries(own).reduce((a, [f, v]) => a + Math.min(v ?? 0, palette[f as ColorFamily] ?? 0), 0)
}

export function styleMatch(board: BoardProfile, boardName: string, items: ClothingItem[]): StyleMatch {
  const withEmb = items.filter((i) => i.embedding && i.embeddingModel === board.model)
  const pal = paletteOverlap(items, board.palette)
  let shape = 0.5
  if (withEmb.length) {
    const outfitVec = l2normalize(mean(withEmb.map((i) => i.embedding!)))
    // Items are compared one by one as well: a single strongly on-style piece should count.
    const whole = Math.max(...board.centroids.map((c) => cosine(outfitVec, c)))
    const best = Math.max(...withEmb.map((i) => Math.max(...board.centroids.map((c) => cosine(i.embedding!, c)))))
    shape = calibrate(board.model, 0.7 * whole + 0.3 * best)
  }
  const score = Math.min(1, Math.max(0, 0.55 * shape + 0.45 * Math.min(1, pal * 1.4)))
  const shared = Object.entries(board.palette)
    .filter(([f]) => items.some((i) => i.colors.some((c) => c.family === f && c.share >= 0.2)))
    .slice(0, 2).map(([f]) => COLOR_FAMILIES[f as ColorFamily].label.toLowerCase())
  const tag = board.tags[0]?.label
  const reason = `Matches “${boardName}”` + (shared.length ? `: ${shared.join(' and ')} palette` : '') + (tag ? `, ${tag} feel` : '')
  return { score, reason }
}

export interface PaletteGap { family: ColorFamily; share: number }

/** Colours the board leans on that nothing in the wardrobe provides. Advice only, no shopping. */
export function paletteGaps(board: BoardProfile, items: ClothingItem[]): PaletteGap[] {
  const owned = new Set(items.filter((i) => !i.archived).flatMap((i) => i.colors.filter((c) => c.share >= 0.25).map((c) => c.family)))
  return Object.entries(board.palette)
    .filter(([f, s]) => (s ?? 0) >= 0.12 && !owned.has(f as ColorFamily))
    .map(([f, s]) => ({ family: f as ColorFamily, share: s ?? 0 }))
}

/** For tests and previews: colour family of a raw rgb int. */
export const familyOf = colorFamily

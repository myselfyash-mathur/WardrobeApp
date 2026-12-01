import type { Category } from './types'
import { borderColor, bOf, fitWithin, gOf, type Raster, rOf } from './imageMath'

/**
 * Guesses what kind of garment a product-style photo shows (one piece on a plain backdrop) from its
 * silhouette alone. It's a heuristic, not a classifier: when the evidence is weak it says so
 * (`confident: false`) and the editor asks the user instead of guessing silently. With the optional
 * vision model, the editor prefers the model's zero-shot answer.
 *
 *   wide and low ............................ shoes
 *   two legs with a gap at the bottom ....... trousers / jeans / shorts  -> bottom
 *   widens downwards, no sleeves, short ..... skirt                      -> bottom
 *   widens downwards, tall .................. dress / one-piece
 *   widest at the top (sleeves), tall ....... coat / outerwear
 *   widest at the top, roughly square ....... top
 */
export interface ShapeGuess { category: Category; confident: boolean; why: string }

export function silhouette(src: Raster) {
  const s = fitWithin(src, 96)
  const bg = borderColor(src)
  const W = s.width, H = s.height
  const mask = new Uint8Array(W * H)
  for (let i = 0; i < W * H; i++) {
    const d = Math.hypot(s.data[i * 4]! - rOf(bg), s.data[i * 4 + 1]! - gOf(bg), s.data[i * 4 + 2]! - bOf(bg))
    mask[i] = d > 38 ? 1 : 0
  }
  let x0 = W, x1 = -1, y0 = H, y1 = -1, area = 0
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) {
    area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y
  }
  return { mask, W, H, x0, x1, y0, y1, area }
}

export function guessCategory(src: Raster): ShapeGuess {
  const { mask, W, H, x0, x1, y0, y1, area } = silhouette(src)
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1
  // Nothing stands out from the backdrop (or the garment fills the frame): no reliable shape.
  if (x1 < 0 || area < W * H * 0.04 || (bw >= W - 2 && bh >= H - 2)) return { category: 'TOP', confident: false, why: 'no clear outline' }

  const aspect = bh / bw
  const rowWidth = (fy: number) => {
    const y = Math.min(y1, Math.max(y0, Math.round(y0 + fy * (bh - 1))))
    let l = -1, r = -1
    for (let x = x0; x <= x1; x++) if (mask[y * W + x]) { if (l < 0) l = x; r = x }
    return l < 0 ? 0 : (r - l + 1) / bw
  }
  const runsAt = (fy: number) => {
    const y = Math.min(y1, Math.max(y0, Math.round(y0 + fy * (bh - 1))))
    let runs = 0, inRun = false
    for (let x = x0; x <= x1; x++) { const m = mask[y * W + x] === 1; if (m && !inRun) runs++; inRun = m }
    return runs
  }
  const upper = (rowWidth(0.12) + rowWidth(0.22)) / 2
  const lower = (rowWidth(0.8) + rowWidth(0.92)) / 2
  const fill = area / (bw * bh)
  // Legs: the lower third splits into two runs on most rows, the waist doesn't.
  const legRows = [0.7, 0.78, 0.86, 0.94].filter((f) => runsAt(f) === 2).length
  const waistSolid = runsAt(0.08) === 1

  if (aspect < 0.72 && fill > 0.3) return { category: 'SHOES', confident: aspect < 0.62, why: 'wide and low' }
  if (legRows >= 3 && waistSolid && aspect > 1.05) return { category: 'BOTTOM', confident: true, why: 'two legs' }
  if (lower > upper * 1.25) {
    if (aspect > 1.45) return { category: 'DRESS', confident: aspect > 1.7, why: 'long, widening downwards' }
    return { category: 'BOTTOM', confident: false, why: 'widening downwards (skirt?)' }
  }
  if (upper >= lower * 0.95) {
    if (aspect > 1.45) return { category: 'OUTERWEAR', confident: false, why: 'long with sleeves' }
    return { category: 'TOP', confident: aspect < 1.25 && upper > lower * 1.1, why: 'shoulders and sleeves' }
  }
  return { category: 'TOP', confident: false, why: 'unclear outline' }
}

/** Categories that a silhouette can't tell apart (a shirt and a jacket have the same outline). */
const SHAPE_GROUP: Record<Category, string | undefined> = {
  TOP: 'upper', OUTERWEAR: 'upper', BOTTOM: 'bottom', DRESS: 'dress', SHOES: 'shoes', ACCESSORY: undefined, BAG: undefined, OTHER: undefined,
}

/** The photo confidently shows a different kind of garment than the item is saved as (one that changes outfits). */
export function categoryMismatch(i: { category: Category; detected?: { category: Category; confident: boolean } }): Category | undefined {
  const d = i.detected
  if (!d?.confident || d.category === i.category) return undefined
  const a = SHAPE_GROUP[d.category], b = SHAPE_GROUP[i.category]
  return a && b && a !== b ? d.category : undefined
}

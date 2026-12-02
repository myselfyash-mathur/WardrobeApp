import { analyzeGarment, analyzeLook, type LookAnalysis, type PhotoCheck } from '../core/analyze'
import type { Raster } from '../core/imageMath'
import { guessCategory } from '../core/shape'
import { CATEGORY_DEFAULTS, type Category, type ColorSwatch, type Occasion, type Pattern } from '../core/types'
import type { Embedder } from './embedder'
import { SUBTYPES, subtypesIn } from './labels'

/**
 * Everything the app can tell from one garment photo. The colour/pattern analysis always runs;
 * the vision model (when present) names the garment type, material and anything it's confident
 * about on top of that.
 */
export interface GarmentDetection {
  category: Category
  categoryConfident: boolean
  subtype?: string
  subtypeLabel?: string
  colors: ColorSwatch[]
  pattern: Pattern
  material?: string
  formality: number
  warmth: number
  waterproof: boolean
  occasions?: Occasion[]
  embedding: number[]
  embeddingModel: string
  checks: PhotoCheck[]
  /** The photo looks like a person in an outfit (better as a style-board look) or not clothing at all. */
  photoKind: 'single' | 'outfit' | 'other' | 'unknown'
  why: string[]
}

export const ANALYSIS_VERSION = 2

export async function detectGarment(r: Raster, embedder: Embedder): Promise<GarmentDetection> {
  const a = analyzeGarment(r)
  const embedding = await embedder.embed(r)
  const why: string[] = []
  let category: Category, categoryConfident: boolean, subtype: string | undefined
  let pattern = a.pattern
  let material: string | undefined
  let photoKind: GarmentDetection['photoKind'] = 'unknown'

  const zs = embedder.zeroShot
  if (zs) {
    const kind = zs(embedding, 'photo')[0]!
    photoKind = kind.p > 0.55 ? (kind.id as GarmentDetection['photoKind']) : 'single'
    const types = zs(embedding, 'subtypes')
    const top = types[0]!
    // Sum probability per category: "jeans 30% + chinos 25%" is a confident bottom even if the exact type isn't.
    const perCat = new Map<Category, number>()
    for (const t of types) { const c = SUBTYPES[t.id]!.category; perCat.set(c, (perCat.get(c) ?? 0) + t.p) }
    const [bestCat, catP] = [...perCat.entries()].sort((x, y) => y[1] - x[1])[0]!
    category = bestCat
    categoryConfident = catP > 0.6
    // Best type within the chosen category.
    const inCat = types.filter((t) => SUBTYPES[t.id]!.category === bestCat)
    subtype = inCat[0] && inCat[0].p / catP > 0.35 ? inCat[0].id : undefined
    why.push(`type: ${SUBTYPES[top.id]!.label} ${(top.p * 100).toFixed(0)}%, ${bestCat.toLowerCase()} ${(catP * 100).toFixed(0)}%`)
    // Pattern: trust the model for named prints (floral, checks) and agree with pixels on solid/stripes.
    const pt = zs(embedding, 'patterns')[0]!
    if (pt.p > 0.6 && (pt.id !== 'SOLID' || !a.patternConfident || a.pattern === 'PRINTED')) pattern = pt.id as Pattern
    if (!a.patternConfident && pt.p > 0.4) pattern = pt.id as Pattern
    const mt = zs(embedding, 'materials')[0]!
    if (mt.p > 0.5) material = mt.id
    // If the shape is very clear and the model is unsure, prefer the shape.
    if (!categoryConfident) {
      const g = guessCategory(r, a.mask)
      if (g.confident) { category = g.category; categoryConfident = true; subtype = undefined; why.push(`shape: ${g.why}`) }
    }
  } else {
    const g = guessCategory(r, a.mask)
    category = g.category
    categoryConfident = g.confident
    why.push(`shape: ${g.why}`)
  }
  const st = subtype ? SUBTYPES[subtype] : undefined
  const base = st ?? { ...CATEGORY_DEFAULTS[category], occasions: undefined, waterproof: false }
  const checks = [...a.checks]
  if (photoKind === 'outfit') checks.push({ kind: 'busy', message: 'This looks like a photo of a whole outfit. Add single pieces here, and outfit photos to a style board.' })
  if (photoKind === 'other') checks.push({ kind: 'busy', message: 'This doesn’t look like clothing.' })
  return {
    category, categoryConfident, subtype, subtypeLabel: st?.label, colors: a.colors, pattern, material,
    formality: base.formality, warmth: base.warmth, waterproof: !!base.waterproof || material === 'Leather' && category === 'SHOES',
    occasions: st?.occasions, embedding, embeddingModel: embedder.model, checks, photoKind, why,
  }
}

// ---------------------------------------------------------------------------------------------------

/** An outfit photo, read region by region so it can be recreated from single pieces. */
export interface LookDetection extends LookAnalysis {
  model: string
  embedding: number[]
  regions?: { upper: RegionModel; lower: RegionModel; feet: RegionModel }
  styles?: { id: string; p: number }[]
}
export interface RegionModel { embedding: number[]; subtype?: string; p?: number }

function crop(r: Raster, box: [number, number, number, number]): Raster {
  const x0 = Math.floor(box[0] * r.width), y0 = Math.floor(box[1] * r.height)
  const w = Math.max(8, Math.ceil(box[2] * r.width) - x0), h = Math.max(8, Math.ceil(box[3] * r.height) - y0)
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const sx = Math.min(r.width - 1, x0 + x), sy = Math.min(r.height - 1, y0 + y)
    const si = (sy * r.width + sx) * 4, di = (y * w + x) * 4
    out[di] = r.data[si]!; out[di + 1] = r.data[si + 1]!; out[di + 2] = r.data[si + 2]!; out[di + 3] = 255
  }
  return { width: w, height: h, data: out }
}
const pad = (b: [number, number, number, number], k: number): [number, number, number, number] => {
  const w = b[2] - b[0], h = b[3] - b[1]
  return [Math.max(0, b[0] - w * k), Math.max(0, b[1] - h * k * 0.5), Math.min(1, b[2] + w * k), Math.min(1, b[3] + h * k * 0.5)]
}

export async function detectLook(r: Raster, embedder: Embedder): Promise<LookDetection> {
  const look = analyzeLook(r)
  const embedding = await embedder.embed(r)
  const zs = embedder.zeroShot
  if (!zs) return { ...look, model: embedder.model, embedding }
  const region = async (box: [number, number, number, number], cats: Category[]): Promise<RegionModel> => {
    const e = await embedder.embed(crop(r, pad(box, 0.35)))
    const best = zs(e, 'subtypes', subtypesIn(cats))[0]
    return { embedding: e, subtype: best && best.p > 0.3 ? best.id : undefined, p: best?.p }
  }
  const upper = await region(look.upper.box, ['TOP', 'OUTERWEAR', 'DRESS'])
  const lower = await region(look.lower.box, ['BOTTOM', 'DRESS'])
  const feet = await region(look.feet.box, ['SHOES'])
  // The model's view on dress vs separates beats the colour heuristic.
  const full = zs(embedding, 'subtypes', subtypesIn(['TOP', 'BOTTOM', 'DRESS']))
  const dressP = full.filter((t) => SUBTYPES[t.id]!.category === 'DRESS').reduce((a, t) => a + t.p, 0)
  const onePiece = dressP > 0.55 ? true : dressP < 0.25 ? false : look.onePiece
  return { ...look, onePiece, model: embedder.model, embedding, regions: { upper, lower, feet }, styles: zs(embedding, 'styles').slice(0, 3) }
}
